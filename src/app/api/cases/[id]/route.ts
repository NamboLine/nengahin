import { asc, desc, eq, inArray, or } from "drizzle-orm";
import { unstable_rethrow } from "next/navigation";
import { NextResponse } from "next/server";
import { db } from "@/db";
import {
  agentRuns,
  agentTraces,
  auditLogs,
  caseDecisions,
  caseFacts,
  caseFiles,
  caseItems,
  casePolicyRefs,
  cases,
  evidenceFiles,
  evidenceRequests,
  factResponses,
  orderItems,
  orderMessages,
  policyChunks,
  sandboxActions,
  shipmentCheckpoints,
  shipments,
} from "@/db/schema";
import {
  isAuthError,
  requireUser,
  type SessionUser,
  toAuthErrorResponse,
  type UserRole,
} from "@/lib/auth";
import {
  assertOrderAccess,
  findCaseWithOrderByIdOrCode,
  loadUsersByIds,
} from "@/lib/case-access";

const SENSITIVE_AUDIT_KEYS = new Set([
  "ip",
  "clientIp",
  "forwardedFor",
  "userAgent",
]);

function sanitizeAuditDetails(
  details: Record<string, unknown>,
  viewerRole: UserRole
): Record<string, unknown> {
  if (viewerRole === "MODERATOR") {
    return details;
  }

  const cleaned: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(details)) {
    if (!SENSITIVE_AUDIT_KEYS.has(key)) {
      cleaned[key] = value;
    }
  }
  return cleaned;
}

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  let user: SessionUser;
  let id: string;
  try {
    user = await requireUser();
    ({ id } = await params);
  } catch (error) {
    unstable_rethrow(error);
    if (isAuthError(error)) {
      return toAuthErrorResponse(error);
    }
    throw error;
  }

  try {
    const found = await findCaseWithOrderByIdOrCode(id);
    if (!found) {
      return NextResponse.json(
        { error: "Kasus sengketa tidak ditemukan.", code: "CASE_NOT_FOUND" },
        { status: 404 }
      );
    }

    let { caseRecord } = found;
    const { orderRecord } = found;
    assertOrderAccess(user, orderRecord);

    // Otomatis majukan Gate 1 ke Gate 2 apabila tenggat Gate 1 sudah berakhir
    if (
      caseRecord.status === "GATE_1_REVIEW" &&
      caseRecord.gate1DueAt !== null &&
      Date.now() >= caseRecord.gate1DueAt.getTime()
    ) {
      const [promoted] = await db
        .update(cases)
        .set({ status: "GATE_2_MODERATOR" })
        .where(eq(cases.id, caseRecord.id))
        .returning();

      if (promoted) {
        caseRecord = promoted;
        await db.insert(auditLogs).values({
          caseId: caseRecord.id,
          actorType: "SYSTEM",
          actorId: null,
          action: "GATE1_EXPIRED_AUTO_ADVANCE",
          detailsJson: {
            gate1DueAt: promoted.gate1DueAt?.toISOString() ?? null,
          },
        });
      }
    }

    // Jalankan query dalam batch kecil (<= 4 paralel) agar tidak memicu pipelining
    // pada satu socket Supavisor Transaction Pooler (port 6543) dengan prepare: false.
    const [orderItemRows, caseItemRows, messageRows, shipmentRows] =
      await Promise.all([
        db
          .select()
          .from(orderItems)
          .where(eq(orderItems.orderId, orderRecord.id)),
        db
          .select()
          .from(caseItems)
          .where(eq(caseItems.caseId, caseRecord.id)),
        db
          .select()
          .from(orderMessages)
          .where(eq(orderMessages.orderId, orderRecord.id))
          .orderBy(asc(orderMessages.sentAt)),
        db
          .select()
          .from(shipments)
          .where(eq(shipments.orderId, orderRecord.id)),
      ]);

    const [requestRows, evidenceRows, runRows, factRows] = await Promise.all([
      db
        .select()
        .from(evidenceRequests)
        .where(eq(evidenceRequests.caseId, caseRecord.id))
        .orderBy(desc(evidenceRequests.createdAt)),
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
        .select()
        .from(agentRuns)
        .where(eq(agentRuns.caseId, caseRecord.id))
        .orderBy(desc(agentRuns.startedAt)),
      db
        .select()
        .from(caseFacts)
        .where(eq(caseFacts.caseId, caseRecord.id))
        .orderBy(asc(caseFacts.createdAt)),
    ]);

    const [fileRows, decisionRows, auditRows] = await Promise.all([
      db
        .select()
        .from(caseFiles)
        .where(eq(caseFiles.caseId, caseRecord.id))
        .orderBy(desc(caseFiles.version)),
      db
        .select()
        .from(caseDecisions)
        .where(eq(caseDecisions.caseId, caseRecord.id))
        .orderBy(desc(caseDecisions.decidedAt)),
      db
        .select()
        .from(auditLogs)
        .where(eq(auditLogs.caseId, caseRecord.id))
        .orderBy(asc(auditLogs.createdAt)),
    ]);

    const shipmentIds = shipmentRows.map((s) => s.id);
    const runIds = runRows.map((r) => r.id);
    const factIds = factRows.map((f) => f.id);
    const fileIds = fileRows.map((f) => f.id);
    const decisionIds = decisionRows.map((d) => d.id);

    const allUserIds = [
      orderRecord.buyerId,
      orderRecord.sellerId,
      caseRecord.openedById,
      ...messageRows.map((m) => m.senderId),
      ...requestRows.map((r) => r.requestedFromId),
      ...evidenceRows.map((e) => e.uploadedById),
      ...decisionRows.map((d) => d.moderatorId),
      ...auditRows.map((a) => a.actorId).filter((v): v is string => Boolean(v)),
    ];

    const [
      checkpointRows,
      traceRows,
      responseRows,
      policyRefRows,
      sandboxRows,
    ] = await Promise.all([
      shipmentIds.length > 0
        ? db
            .select()
            .from(shipmentCheckpoints)
            .where(inArray(shipmentCheckpoints.shipmentId, shipmentIds))
            .orderBy(asc(shipmentCheckpoints.recordedAt))
        : Promise.resolve([]),
      runIds.length > 0
        ? db
            .select()
            .from(agentTraces)
            .where(inArray(agentTraces.runId, runIds))
            .orderBy(asc(agentTraces.stepNumber))
        : Promise.resolve([]),
      factIds.length > 0
        ? db
            .select()
            .from(factResponses)
            .where(inArray(factResponses.factId, factIds))
            .orderBy(asc(factResponses.respondedAt))
        : Promise.resolve([]),
      fileIds.length > 0
        ? db
            .select({
              caseFileId: casePolicyRefs.caseFileId,
              relevanceNote: casePolicyRefs.relevanceNote,
              policyId: policyChunks.id,
              clauseCode: policyChunks.clauseCode,
              title: policyChunks.title,
              content: policyChunks.content,
              category: policyChunks.category,
              policyVersion: policyChunks.policyVersion,
            })
            .from(casePolicyRefs)
            .innerJoin(
              policyChunks,
              eq(casePolicyRefs.policyChunkId, policyChunks.id)
            )
            .where(inArray(casePolicyRefs.caseFileId, fileIds))
        : Promise.resolve([]),
      decisionIds.length > 0
        ? db
            .select()
            .from(sandboxActions)
            .where(inArray(sandboxActions.decisionId, decisionIds))
        : Promise.resolve([]),
    ]);

    for (const r of responseRows) {
      allUserIds.push(r.userId);
    }
    const userMap = await loadUsersByIds(allUserIds);

    const orderItemMap = new Map(orderItemRows.map((oi) => [oi.id, oi]));

    return NextResponse.json(
      {
        case: {
          ...caseRecord,
          openedBy: userMap.get(caseRecord.openedById) ?? null,
          items: caseItemRows.map((ci) => ({
            ...ci,
            orderItem: orderItemMap.get(ci.orderItemId) ?? null,
          })),
          order: {
            ...orderRecord,
            buyer: userMap.get(orderRecord.buyerId) ?? null,
            seller: userMap.get(orderRecord.sellerId) ?? null,
            items: orderItemRows,
            messages: messageRows.map((m) => ({
              ...m,
              sender: userMap.get(m.senderId) ?? null,
            })),
            shipments: shipmentRows.map((s) => ({
              ...s,
              checkpoints: checkpointRows.filter(
                (cp) => cp.shipmentId === s.id
              ),
            })),
          },
          evidenceRequests: requestRows.map((req) => ({
            ...req,
            requestedFrom: userMap.get(req.requestedFromId) ?? null,
          })),
          evidenceFiles: evidenceRows.map((ev) => ({
            ...ev,
            uploadedBy: userMap.get(ev.uploadedById) ?? null,
          })),
          agentRuns: runRows.map((run) => ({
            ...run,
            traces: traceRows.filter((tr) => tr.runId === run.id),
          })),
          facts: factRows.map((fact) => ({
            ...fact,
            responses: responseRows
              .filter((res) => res.factId === fact.id)
              .map((res) => ({
                ...res,
                user: userMap.get(res.userId) ?? null,
              })),
          })),
          caseFiles: fileRows.map((file) => ({
            ...file,
            policyRefs: policyRefRows.filter(
              (pr) => pr.caseFileId === file.id
            ),
          })),
          decisions: decisionRows.map((dec) => ({
            ...dec,
            moderator: userMap.get(dec.moderatorId) ?? null,
            sandboxActions: sandboxRows.filter(
              (sa) => sa.decisionId === dec.id
            ),
          })),
          auditLogs: auditRows.map((log) => ({
            ...log,
            detailsJson: sanitizeAuditDetails(log.detailsJson, user.role),
            actor: log.actorId ? (userMap.get(log.actorId) ?? null) : null,
          })),
        },
      },
      { status: 200 }
    );
  } catch (error) {
    unstable_rethrow(error);
    if (isAuthError(error)) {
      return toAuthErrorResponse(error);
    }
    console.error("[GET /api/cases/[id]] Error:", error);
    return NextResponse.json(
      { error: "Gagal memuat berkas kasus sengketa.", code: "INTERNAL_ERROR" },
      { status: 500 }
    );
  }
}
