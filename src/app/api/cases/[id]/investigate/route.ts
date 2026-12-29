import { and, asc, desc, eq, or } from "drizzle-orm";
import { NextResponse } from "next/server";
import { db } from "@/db";
import {
  agentRuns,
  auditLogs,
  caseFacts,
  caseFiles,
  caseItems,
  casePolicyRefs,
  cases,
  evidenceFiles,
  evidenceRequests,
  notifications,
  orderItems,
  users,
} from "@/db/schema";
import {
  AgentGuardrailError,
  DisputeCategorySchema,
  DrizzleAgentDataProvider,
  type EvidenceAttachment,
  type EvidenceStage,
  investigateCase,
  type PartyRole,
} from "@/lib/agent";
import { isAuthError, requireUser, toAuthErrorResponse } from "@/lib/auth";
import {
  assertOrderAccess,
  findCaseWithOrderByIdOrCode,
  loadUsersByIds,
} from "@/lib/case-access";
import {
  checkRateLimit,
  getClientIp,
  toRateLimitErrorResponse,
} from "@/lib/rate-limit";

const INVESTIGATE_WINDOW_MS = 60 * 60 * 1000; // 1 jam
const DEFAULT_RATE_LIMIT_PER_HOUR = 20;
const STALE_RUN_TIMEOUT_MS = 2 * 60 * 1000; // 2 menit

function getInvestigateHourlyLimit(): number {
  const parsed = Number.parseInt(process.env.RATE_LIMIT_PER_HOUR ?? "", 10);
  if (!Number.isFinite(parsed)) {
    return DEFAULT_RATE_LIMIT_PER_HOUR;
  }
  return Math.min(Math.max(parsed, 1), 500);
}

export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const user = await requireUser();
    const { id } = await params;

    const found = await findCaseWithOrderByIdOrCode(id);
    if (!found) {
      return NextResponse.json(
        { error: "Kasus sengketa tidak ditemukan.", code: "CASE_NOT_FOUND" },
        { status: 404 }
      );
    }

    const { caseRecord, orderRecord } = found;
    assertOrderAccess(user, orderRecord);

    if (
      caseRecord.status === "RESOLVED" ||
      caseRecord.status === "REJECTED"
    ) {
      return NextResponse.json(
        {
          error: "Kasus ini sudah ditutup final sehingga tidak dapat diselidiki ulang.",
          code: "CASE_ALREADY_FINALIZED",
        },
        { status: 409 }
      );
    }

    if (!process.env.LLM_API_KEY?.trim()) {
      return NextResponse.json(
        {
          error:
            "LLM_API_KEY belum dikonfigurasi di server. Atur API key Gemini terlebih dahulu.",
          code: "LLM_NOT_CONFIGURED",
        },
        { status: 503 }
      );
    }

    // 1. Rate Limit per IP sesuai RATE_LIMIT_PER_HOUR
    const ip = getClientIp(request);
    const rate = await checkRateLimit({
      key: `agent:investigate:${ip}`,
      limit: getInvestigateHourlyLimit(),
      windowMs: INVESTIGATE_WINDOW_MS,
    });

    if (!rate.allowed) {
      return toRateLimitErrorResponse(
        rate,
        `Batas permintaan investigasi AI per jam telah tercapai. Coba lagi dalam ${rate.retryAfterSeconds} detik.`
      );
    }

    // 2. Cegah eksekusi ganda bersamaan pada kasus yang sama
    const [runningRow] = await db
      .select()
      .from(agentRuns)
      .where(
        and(
          eq(agentRuns.caseId, caseRecord.id),
          eq(agentRuns.status, "RUNNING")
        )
      )
      .orderBy(desc(agentRuns.startedAt))
      .limit(1);

    if (runningRow) {
      const ageMs = Date.now() - runningRow.startedAt.getTime();
      if (ageMs < STALE_RUN_TIMEOUT_MS) {
        return NextResponse.json(
          {
            error: "Investigasi agen sedang berjalan pada kasus ini.",
            code: "INVESTIGATION_ALREADY_RUNNING",
            runId: runningRow.id,
          },
          { status: 409 }
        );
      }

      // Bersihkan run lama yang menggantung dari instance yang terhenti
      await db
        .update(agentRuns)
        .set({
          status: "TIMED_OUT",
          stopReason: "STALE_RUN_RECOVERED",
          endedAt: new Date(),
        })
        .where(eq(agentRuns.id, runningRow.id));
    }

    // 3. Kumpulkan data komplain, item terdampak, dan seluruh bukti dari PostgreSQL
    const [caseItemRows, allEvidenceRows, moderators, latestCaseFileRows] =
      await Promise.all([
        db
          .select({
            qtyAffected: caseItems.qtyAffected,
            issueType: caseItems.issueType,
            unitPrice: orderItems.unitPrice,
          })
          .from(caseItems)
          .innerJoin(orderItems, eq(caseItems.orderItemId, orderItems.id))
          .where(eq(caseItems.caseId, caseRecord.id)),
        db
          .select()
          .from(evidenceFiles)
          .where(
            or(
              eq(evidenceFiles.caseId, caseRecord.id),
              eq(evidenceFiles.orderId, orderRecord.id)
            )
          )
          .orderBy(asc(evidenceFiles.uploadedAt)),
        db
          .select({ id: users.id })
          .from(users)
          .where(eq(users.role, "MODERATOR")),
        db
          .select({ version: caseFiles.version })
          .from(caseFiles)
          .where(eq(caseFiles.caseId, caseRecord.id))
          .orderBy(desc(caseFiles.version))
          .limit(1),
      ]);

    const uploaderMap = await loadUsersByIds(
      allEvidenceRows.map((e) => e.uploadedById)
    );

    // Petakan ID bukti (mendukung UUID asli maupun externalRefId dari data seed)
    const evidenceIdLookup = new Map<string, { id: string; stage: EvidenceStage }>();
    for (const ev of allEvidenceRows) {
      evidenceIdLookup.set(ev.id, { id: ev.id, stage: ev.stage });
      const meta = (ev.aiExtractedJson ?? {}) as Record<string, unknown>;
      if (typeof meta.externalRefId === "string" && meta.externalRefId) {
        evidenceIdLookup.set(meta.externalRefId, { id: ev.id, stage: ev.stage });
      }
    }

    // Bukti non-PACKING menjadi initialEvidence komplain (bukti PACKING diambil lewat tool get_packing_evidence)
    const nonPackingEvidence = allEvidenceRows.filter(
      (ev) => ev.stage !== "PACKING"
    );

    const initialEvidence: EvidenceAttachment[] = nonPackingEvidence
      .slice(0, 20)
      .map((ev) => {
        const meta = (ev.aiExtractedJson ?? {}) as Record<string, unknown>;
        const role: PartyRole =
          uploaderMap.get(ev.uploadedById)?.role ?? "BUYER";

        return {
          id: ev.id,
          stage: ev.stage,
          mediaType: ev.evidenceType,
          storagePath: ev.storagePath,
          mimeType: ev.mimeType,
          fileSizeBytes: ev.sizeBytes,
          caption:
            typeof meta.caption === "string"
              ? meta.caption.slice(0, 500)
              : undefined,
          uploadedBy: role,
          uploadedAt: ev.uploadedAt.toISOString(),
        };
      });

    const firstIssue = caseItemRows[0]?.issueType;
    const parsedHint = DisputeCategorySchema.safeParse(firstIssue);
    const categoryHint = parsedHint.success ? parsedHint.data : undefined;

    const previousCaseStatus = caseRecord.status;

    // 4. Buat baris `agent_runs` berstatus RUNNING & set status kasus ke INVESTIGATING
    const [activeRun] = await db
      .insert(agentRuns)
      .values({
        caseId: caseRecord.id,
        status: "RUNNING",
        stepCount: 0,
      })
      .returning();

    await db
      .update(cases)
      .set({ status: "INVESTIGATING" })
      .where(eq(cases.id, caseRecord.id));

    await db.insert(auditLogs).values({
      caseId: caseRecord.id,
      actorType: user.role,
      actorId: user.id,
      action: "CASE_INVESTIGATION_TRIGGERED",
      detailsJson: {
        runId: activeRun.id,
        triggeredByRole: user.role,
        ip,
      },
    });

    const provider = new DrizzleAgentDataProvider({
      caseUuid: caseRecord.id,
      runId: activeRun.id,
    });

    // 5. Jalankan Custom Agent Loop
    let result;
    try {
      result = await investigateCase(
        {
          caseId: caseRecord.id,
          orderId: orderRecord.orderCode,
          buyerId: orderRecord.buyerId,
          sellerId: orderRecord.sellerId,
          complaintText: caseRecord.complaintSummary,
          categoryHint,
          initialEvidence,
          createdAt: caseRecord.createdAt.toISOString(),
        },
        provider
      );
    } catch (agentError) {
      const isTimeout =
        agentError instanceof AgentGuardrailError &&
        (agentError.code === "STEP_TIMEOUT" ||
          agentError.code === "TOTAL_TIMEOUT");

      await db
        .update(agentRuns)
        .set({
          status: isTimeout ? "TIMED_OUT" : "FAILED",
          stopReason:
            agentError instanceof Error
              ? agentError.message.slice(0, 500)
              : "UNKNOWN_AGENT_ERROR",
          endedAt: new Date(),
        })
        .where(eq(agentRuns.id, activeRun.id));

      await db
        .update(cases)
        .set({
          status:
            previousCaseStatus === "INVESTIGATING"
              ? "OPEN"
              : previousCaseStatus,
        })
        .where(eq(cases.id, caseRecord.id));

      console.error("[POST /api/cases/[id]/investigate] Agent failed:", agentError);
      return NextResponse.json(
        {
          error:
            agentError instanceof Error
              ? agentError.message
              : "Investigasi agen gagal dijalankan.",
          code:
            agentError instanceof AgentGuardrailError
              ? agentError.code
              : "AGENT_EXECUTION_FAILED",
          runId: activeRun.id,
        },
        { status: isTimeout ? 504 : 502 }
      );
    }

    // 6. Simpan Berkas Kasus, Fakta Gate 1, Referensi Kebijakan, dan Permintaan Bukti secara atomik
    const { caseFile } = result;
    const nextVersion = (latestCaseFileRows[0]?.version ?? 0) + 1;
    const affectedItemsTotal = caseItemRows.reduce(
      (sum, row) => sum + row.qtyAffected * row.unitPrice,
      0
    );

    let recommendedAmount: number | null = null;
    if (
      caseFile.recommendedAction === "REFUND_BUYER" ||
      caseFile.recommendedAction === "RETURN_AND_REFUND"
    ) {
      recommendedAmount = orderRecord.totalAmount;
    } else if (
      caseFile.recommendedAction === "COURIER_CLAIM_AND_REFUND" ||
      caseFile.recommendedAction === "PARTIAL_REFUND"
    ) {
      recommendedAmount =
        affectedItemsTotal > 0 && affectedItemsTotal <= orderRecord.totalAmount
          ? affectedItemsTotal
          : orderRecord.totalAmount;
    }

    const retrievedPolicies = provider.getRetrievedPolicies();

    // Bangun daftar fakta bersama (Gate 1) dari perbandingan bukti & kronologi
    const candidateFacts: Array<{
      stage: EvidenceStage;
      statement: string;
      evidenceId: string | null;
      sourceRef: string;
    }> = [];

    for (const comp of caseFile.evidenceComparisons) {
      const matchedEv = comp.evidenceIds
        .map((eid) => evidenceIdLookup.get(eid))
        .find(Boolean);
      const stage: EvidenceStage = matchedEv?.stage ?? "RECEIVING";
      const matchLabel = comp.match ? "Sesuai" : "Tidak Sesuai";
      const statement = `[${comp.aspect}] Ekspektasi: ${comp.expected} | Temuan: ${comp.observed} (${matchLabel})${
        comp.notes ? ` — ${comp.notes}` : ""
      }`;

      candidateFacts.push({
        stage,
        statement,
        evidenceId: matchedEv?.id ?? null,
        sourceRef:
          comp.evidenceIds.length > 0
            ? `comparison:${comp.evidenceIds.join(",")}`
            : `comparison:${comp.aspect.slice(0, 50)}`,
      });
    }

    for (const event of caseFile.chronology) {
      const matchedEv = (event.evidenceIds ?? [])
        .map((eid) => evidenceIdLookup.get(eid))
        .find(Boolean);

      candidateFacts.push({
        stage: event.stage,
        statement: event.summary,
        evidenceId: matchedEv?.id ?? null,
        sourceRef:
          event.evidenceIds && event.evidenceIds.length > 0
            ? `timeline:${event.evidenceIds.join(",")}`
            : `timeline:${event.stage.toLowerCase()}`,
      });
    }

    const seenStatements = new Set<string>();
    const deduplicatedFacts = candidateFacts
      .filter((f) => {
        const key = f.statement.trim().toLowerCase();
        if (!key || seenStatements.has(key)) {
          return false;
        }
        seenStatements.add(key);
        return true;
      })
      .slice(0, 12);

    const isInsufficient = caseFile.status === "BELUM_BISA_DIPASTIKAN";
    const nextCaseStatus = isInsufficient
      ? ("AWAITING_EVIDENCE" as const)
      : ("GATE_1_REVIEW" as const);
    const nextRunStatus = isInsufficient
      ? ("AWAITING_EVIDENCE" as const)
      : ("COMPLETED" as const);

    const now = new Date();
    const gate1DueAt = isInsufficient
      ? null
      : new Date(now.getTime() + 24 * 60 * 60 * 1000);

    const persisted = await db.transaction(async (tx) => {
      // Tandai evidence_requests PENDING lama dari AGENT sebagai CANCELLED sebelum membuat yang baru
      if (isInsufficient && caseFile.requestedEvidence.length > 0) {
        await tx
          .update(evidenceRequests)
          .set({ status: "CANCELLED" })
          .where(
            and(
              eq(evidenceRequests.caseId, caseRecord.id),
              eq(evidenceRequests.requestedBy, "AGENT"),
              eq(evidenceRequests.status, "PENDING")
            )
          );
      }

      const [insertedCaseFile] = await tx
        .insert(caseFiles)
        .values({
          caseId: caseRecord.id,
          runId: activeRun.id,
          version: nextVersion,
          recommendation: caseFile.recommendedAction,
          recommendedAmount,
          confidence: caseFile.confidenceScore.toFixed(2),
          contentJson: caseFile as unknown as Record<string, unknown>,
        })
        .returning();

      if (retrievedPolicies.length > 0) {
        await tx
          .insert(casePolicyRefs)
          .values(
            retrievedPolicies.map((pol) => ({
              caseFileId: insertedCaseFile.id,
              policyChunkId: pol.id,
              relevanceNote: `Skor relevansi: ${pol.relevanceScore ?? 0} (${pol.category})`,
            }))
          )
          .onConflictDoNothing();
      }

      const insertedFacts =
        deduplicatedFacts.length > 0
          ? await tx
              .insert(caseFacts)
              .values(
                deduplicatedFacts.map((fact) => ({
                  caseId: caseRecord.id,
                  runId: activeRun.id,
                  evidenceId: fact.evidenceId,
                  stage: fact.stage,
                  statement: fact.statement,
                  sourceRef: fact.sourceRef,
                }))
              )
              .returning()
          : [];

      const createdRequests = [];
      if (isInsufficient && caseFile.requestedEvidence.length > 0) {
        const dueAt = new Date(now.getTime() + 48 * 60 * 60 * 1000);
        for (const req of caseFile.requestedEvidence) {
          const targetUserId =
            req.targetParty === "BUYER"
              ? orderRecord.buyerId
              : orderRecord.sellerId;
          const instructionText =
            req.targetParty === "COURIER"
              ? `[Dokumen Kurir] ${req.instruction}`
              : req.instruction;

          const [insertedReq] = await tx
            .insert(evidenceRequests)
            .values({
              caseId: caseRecord.id,
              requestedFromId: targetUserId,
              requestedBy: "AGENT",
              instruction: instructionText,
              status: "PENDING",
              dueAt,
            })
            .returning();

          createdRequests.push(insertedReq);
        }
      }

      await tx
        .update(agentRuns)
        .set({
          status: nextRunStatus,
          stopReason: caseFile.status,
          stepCount: result.stepsExecuted,
          endedAt: now,
        })
        .where(eq(agentRuns.id, activeRun.id));

      await tx
        .update(cases)
        .set({
          status: nextCaseStatus,
          gate1DueAt,
        })
        .where(eq(cases.id, caseRecord.id));

      // Kirim notifikasi ke pihak terkait
      if (isInsufficient) {
        const notifiedIds = new Set<string>(
          createdRequests.map((r) => r.requestedFromId)
        );
        if (notifiedIds.size > 0) {
          await tx.insert(notifications).values(
            [...notifiedIds].map((uid) => ({
              userId: uid,
              caseId: caseRecord.id,
              title: `Agen Meminta Bukti Tambahan (${caseRecord.caseCode})`,
              message: `Bukti pada kasus ${caseRecord.caseCode} belum memadai (Belum Bisa Dipastikan). Silakan unggah bukti tambahan sesuai instruksi.`,
            }))
          );
        }
      } else {
        const recipients = [
          orderRecord.buyerId,
          orderRecord.sellerId,
          ...moderators.map((m) => m.id),
        ];
        const uniqueRecipients = [...new Set(recipients)];

        await tx.insert(notifications).values(
          uniqueRecipients.map((uid) => ({
            userId: uid,
            caseId: caseRecord.id,
            title: `Berkas Kasus Siap Ditinjau (${caseRecord.caseCode})`,
            message: `Agen selesai menyusun berkas kasus v${nextVersion} untuk ${caseRecord.caseCode}. Pembeli dan penjual dapat mengonfirmasi fakta di Gate 1.`,
          }))
        );
      }

      return {
        caseFileRow: insertedCaseFile,
        factsCount: insertedFacts.length,
        evidenceRequests: createdRequests,
      };
    });

    return NextResponse.json(
      {
        runId: activeRun.id,
        caseStatus: nextCaseStatus,
        caseFile: persisted.caseFileRow,
        agentOutput: result.caseFile,
        factsCreated: persisted.factsCount,
        evidenceRequestsCreated: persisted.evidenceRequests.length,
        stepsExecuted: result.stepsExecuted,
        replanned: result.replanned,
        totalDurationMs: result.totalDurationMs,
      },
      { status: 200 }
    );
  } catch (error) {
    if (isAuthError(error)) {
      return toAuthErrorResponse(error);
    }
    console.error("[POST /api/cases/[id]/investigate] Error:", error);
    return NextResponse.json(
      {
        error: "Terjadi kesalahan internal saat menjalankan investigasi kasus.",
        code: "INTERNAL_ERROR",
      },
      { status: 500 }
    );
  }
}
