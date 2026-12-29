import { randomBytes } from "node:crypto";
import { and, desc, eq, gt, lte } from "drizzle-orm";
import { NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@/db";
import {
  auditLogs,
  caseDecisions,
  caseFiles,
  cases,
  decisionTypeEnum,
  evidenceRequests,
  notifications,
  orders,
  sandboxActions,
  shipments,
} from "@/db/schema";
import { isAuthError, requireRole, toAuthErrorResponse } from "@/lib/auth";
import { findCaseWithOrderByIdOrCode } from "@/lib/case-access";

type DecisionType = (typeof decisionTypeEnum.enumValues)[number];

const CreateDecisionSchema = z.object({
  idempotencyKey: z
    .string()
    .trim()
    .min(8, "idempotencyKey minimal 8 karakter.")
    .max(128, "idempotencyKey maksimal 128 karakter."),
  caseFileId: z.uuid("caseFileId harus berupa UUID yang valid."),
  decision: z.enum(decisionTypeEnum.enumValues),
  refundAmount: z.number().int().positive().nullable().optional(),
  fileCourierClaim: z.boolean().default(false),
  overrideReason: z.string().trim().max(2000).nullable().optional(),
  evidenceInstruction: z.string().trim().max(1000).optional(),
  requestedFromRole: z.enum(["BUYER", "SELLER"]).optional(),
});

export interface AlignmentEvaluationParams {
  recommendation: string;
  recommendedAmount: number | null;
  decision: DecisionType;
  resolvedRefundAmount: number | null;
  fileCourierClaim: boolean;
}

/**
 * Mengevaluasi secara deterministik apakah keputusan Moderator selaras
 * dengan rekomendasi tindakan, status klaim kurir, DAN nominal `recommendedAmount`
 * pada berkas kasus terbaru agen.
 */
export function evaluateRecommendationAlignment(
  params: AlignmentEvaluationParams
): boolean {
  const rec = params.recommendation.trim().toUpperCase();

  let actionMatches = false;
  switch (rec) {
    case "COURIER_CLAIM_AND_REFUND":
      actionMatches =
        (params.decision === "FULL_REFUND" ||
          params.decision === "PARTIAL_REFUND") &&
        params.fileCourierClaim === true;
      break;
    case "REFUND_BUYER":
    case "FULL_REFUND":
      actionMatches =
        params.decision === "FULL_REFUND" && !params.fileCourierClaim;
      break;
    case "PARTIAL_REFUND":
      actionMatches =
        params.decision === "PARTIAL_REFUND" && !params.fileCourierClaim;
      break;
    case "RETURN_AND_REFUND":
      actionMatches =
        (params.decision === "FULL_REFUND" || params.decision === "RESEND") &&
        !params.fileCourierClaim;
      break;
    case "RESEND":
      actionMatches =
        params.decision === "RESEND" && !params.fileCourierClaim;
      break;
    case "RELEASE_TO_SELLER":
    case "REJECT":
      actionMatches =
        params.decision === "REJECT" && !params.fileCourierClaim;
      break;
    case "REQUEST_MORE_EVIDENCE":
      actionMatches = params.decision === "REQUEST_MORE_EVIDENCE";
      break;
    default:
      actionMatches = rec === params.decision;
      break;
  }

  if (!actionMatches) {
    return false;
  }

  // Jika keputusan mencairkan dana (FULL_REFUND / PARTIAL_REFUND) dan berkas kasus
  // mencantumkan nominal rekomendasi, nominal keputusan wajib sama persis.
  if (
    (params.decision === "FULL_REFUND" ||
      params.decision === "PARTIAL_REFUND") &&
    params.recommendedAmount !== null
  ) {
    if (params.resolvedRefundAmount !== params.recommendedAmount) {
      return false;
    }
  }

  return true;
}

export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    // Gate 2 HANYA boleh dieksekusi oleh MODERATOR manusia (RBAC ketat)
    const moderator = await requireRole(["MODERATOR"]);
    const { id } = await params;

    const found = await findCaseWithOrderByIdOrCode(id);
    if (!found) {
      return NextResponse.json(
        { error: "Kasus sengketa tidak ditemukan.", code: "CASE_NOT_FOUND" },
        { status: 404 }
      );
    }

    const { caseRecord, orderRecord } = found;

    let rawBody: unknown;
    try {
      rawBody = await request.json();
    } catch {
      return NextResponse.json(
        { error: "Body request harus berupa JSON yang valid.", code: "INVALID_JSON" },
        { status: 400 }
      );
    }

    const parsed = CreateDecisionSchema.safeParse(rawBody);
    if (!parsed.success) {
      return NextResponse.json(
        {
          error: "Data keputusan moderator tidak valid.",
          code: "VALIDATION_ERROR",
          details: z.treeifyError(parsed.error),
        },
        { status: 400 }
      );
    }

    const payload = parsed.data;

    // 1. Cek Idempotency Replay terlebih dahulu (mencegah double-refund / double-claim)
    const [existingByKey] = await db
      .select()
      .from(caseDecisions)
      .where(eq(caseDecisions.idempotencyKey, payload.idempotencyKey))
      .limit(1);

    if (existingByKey) {
      if (existingByKey.caseId !== caseRecord.id) {
        return NextResponse.json(
          {
            error: "idempotencyKey sudah pernah dipakai untuk kasus lain.",
            code: "IDEMPOTENCY_KEY_CONFLICT",
          },
          { status: 409 }
        );
      }

      const existingActions = await db
        .select()
        .from(sandboxActions)
        .where(eq(sandboxActions.decisionId, existingByKey.id));

      return NextResponse.json(
        {
          decision: existingByKey,
          sandboxActions: existingActions,
          idempotentReplay: true,
        },
        { status: 200 }
      );
    }

    // 2. Pastikan kasus belum ditutup final
    if (
      caseRecord.status === "RESOLVED" ||
      caseRecord.status === "REJECTED"
    ) {
      return NextResponse.json(
        {
          error: "Kasus ini sudah memiliki keputusan final dan telah ditutup.",
          code: "CASE_ALREADY_FINALIZED",
        },
        { status: 409 }
      );
    }

    // 3. Pastikan Gate 2 tidak melompati investigasi maupun Gate 1 (kecuali tenggat Gate 1 sudah lewat)
    const now = new Date();
    let gate1ExpiredAutoAdvanced = false;
    let evidenceDeadlineExpired = false;

    if (
      caseRecord.status === "OPEN" ||
      caseRecord.status === "INVESTIGATING"
    ) {
      return NextResponse.json(
        {
          error:
            "Kasus belum selesai diselidiki agen dan belum melewati tahap konfirmasi fakta (Gate 1).",
          code: "CASE_NOT_READY_FOR_DECISION",
          currentStatus: caseRecord.status,
        },
        { status: 409 }
      );
    }

    if (caseRecord.status === "GATE_1_REVIEW") {
      const isGate1Expired =
        caseRecord.gate1DueAt !== null &&
        now.getTime() >= caseRecord.gate1DueAt.getTime();

      if (!isGate1Expired) {
        return NextResponse.json(
          {
            error:
              "Gate 2 belum terbuka: kasus masih berada di tahap konfirmasi fakta (Gate 1) dan tenggat waktu belum berakhir.",
            code: "GATE_1_STILL_ACTIVE",
            gate1DueAt: caseRecord.gate1DueAt?.toISOString() ?? null,
          },
          { status: 409 }
        );
      }

      gate1ExpiredAutoAdvanced = true;
    }

    if (
      caseRecord.status === "AWAITING_EVIDENCE" &&
      payload.decision !== "REQUEST_MORE_EVIDENCE"
    ) {
      const activeRequests = await db
        .select({ id: evidenceRequests.id, dueAt: evidenceRequests.dueAt })
        .from(evidenceRequests)
        .where(
          and(
            eq(evidenceRequests.caseId, caseRecord.id),
            eq(evidenceRequests.status, "PENDING"),
            gt(evidenceRequests.dueAt, now)
          )
        )
        .limit(1);

      if (activeRequests.length > 0) {
        return NextResponse.json(
          {
            error:
              "Kasus masih menunggu unggahan bukti tambahan dari pihak terkait sebelum tenggat waktu berakhir.",
            code: "AWAITING_PARTY_EVIDENCE",
            pendingDueAt: activeRequests[0].dueAt.toISOString(),
          },
          { status: 409 }
        );
      }

      evidenceDeadlineExpired = true;
    }

    // 4. Pastikan berkas kasus (caseFileId) milik kasus ini DAN merupakan versi terbaru
    const [targetCaseFileRows, latestCaseFileRows] = await Promise.all([
      db
        .select()
        .from(caseFiles)
        .where(
          and(
            eq(caseFiles.id, payload.caseFileId),
            eq(caseFiles.caseId, caseRecord.id)
          )
        )
        .limit(1),
      db
        .select()
        .from(caseFiles)
        .where(eq(caseFiles.caseId, caseRecord.id))
        .orderBy(desc(caseFiles.version))
        .limit(1),
    ]);

    const targetCaseFile = targetCaseFileRows[0];
    const latestCaseFile = latestCaseFileRows[0];

    if (!latestCaseFile) {
      return NextResponse.json(
        {
          error: "Kasus belum memiliki berkas hasil investigasi agen.",
          code: "CASE_NOT_INVESTIGATED",
        },
        { status: 409 }
      );
    }

    if (!targetCaseFile) {
      return NextResponse.json(
        {
          error: "Berkas kasus (caseFileId) tidak ditemukan pada kasus ini.",
          code: "CASE_FILE_NOT_FOUND",
        },
        { status: 404 }
      );
    }

    if (targetCaseFile.id !== latestCaseFile.id) {
      return NextResponse.json(
        {
          error: `Keputusan wajib mengacu pada berkas kasus versi terbaru (v${latestCaseFile.version}), bukan versi lama (v${targetCaseFile.version}).`,
          code: "STALE_CASE_FILE",
          latestCaseFileId: latestCaseFile.id,
          latestVersion: latestCaseFile.version,
        },
        { status: 409 }
      );
    }

    // 5. Validasi nominal refund & instruksi bukti tambahan terlebih dahulu
    let resolvedRefundAmount: number | null = null;
    if (payload.decision === "FULL_REFUND") {
      resolvedRefundAmount = orderRecord.totalAmount;
    } else if (payload.decision === "PARTIAL_REFUND") {
      if (
        !payload.refundAmount ||
        payload.refundAmount <= 0 ||
        payload.refundAmount >= orderRecord.totalAmount
      ) {
        return NextResponse.json(
          {
            error: `Nominal PARTIAL_REFUND harus lebih dari Rp0 dan kurang dari total pesanan (Rp${orderRecord.totalAmount.toLocaleString("id-ID")}).`,
            code: "INVALID_REFUND_AMOUNT",
          },
          { status: 400 }
        );
      }
      resolvedRefundAmount = payload.refundAmount;
    }

    if (payload.decision === "REQUEST_MORE_EVIDENCE") {
      if (
        !payload.evidenceInstruction ||
        payload.evidenceInstruction.trim().length < 5
      ) {
        return NextResponse.json(
          {
            error:
              "Instruksi permintaan bukti (evidenceInstruction minimal 5 karakter) wajib diisi saat memilih REQUEST_MORE_EVIDENCE.",
            code: "EVIDENCE_INSTRUCTION_REQUIRED",
          },
          { status: 400 }
        );
      }
    }

    // 6. Evaluasi kesesuaian rekomendasi (tindakan + klaim kurir + nominal) & wajibkan overrideReason jika menyimpang
    const followedRecommendation = evaluateRecommendationAlignment({
      recommendation: targetCaseFile.recommendation,
      recommendedAmount: targetCaseFile.recommendedAmount,
      decision: payload.decision,
      resolvedRefundAmount,
      fileCourierClaim: payload.fileCourierClaim,
    });

    const cleanedOverrideReason = payload.overrideReason?.trim() || null;
    if (
      !followedRecommendation &&
      (!cleanedOverrideReason || cleanedOverrideReason.length < 10)
    ) {
      return NextResponse.json(
        {
          error:
            "Moderator wajib mengisi alasan tertulis (overrideReason minimal 10 karakter) apabila keputusan atau nominal refund menyimpang dari rekomendasi agen.",
          code: "OVERRIDE_REASON_REQUIRED",
          agentRecommendation: targetCaseFile.recommendation,
          agentRecommendedAmount: targetCaseFile.recommendedAmount,
        },
        { status: 400 }
      );
    }

    const isFinal = payload.decision !== "REQUEST_MORE_EVIDENCE";
    const [outboundShipment] = await db
      .select()
      .from(shipments)
      .where(
        and(
          eq(shipments.orderId, orderRecord.id),
          eq(shipments.direction, "OUTBOUND")
        )
      )
      .limit(1);

    // 7. Eksekusi keputusan + Sandbox Actions + Audit Log + Notifikasi secara atomik
    const txResult = await db.transaction(async (tx) => {
      if (gate1ExpiredAutoAdvanced) {
        await tx.insert(auditLogs).values({
          caseId: caseRecord.id,
          actorType: "SYSTEM",
          actorId: null,
          action: "GATE1_EXPIRED_AUTO_ADVANCE",
          detailsJson: {
            gate1DueAt: caseRecord.gate1DueAt?.toISOString() ?? null,
            advancedAt: now.toISOString(),
          },
        });
      }

      if (evidenceDeadlineExpired) {
        await tx
          .update(evidenceRequests)
          .set({ status: "EXPIRED" })
          .where(
            and(
              eq(evidenceRequests.caseId, caseRecord.id),
              eq(evidenceRequests.status, "PENDING"),
              lte(evidenceRequests.dueAt, now)
            )
          );
      }

      const [insertedDecision] = await tx
        .insert(caseDecisions)
        .values({
          caseId: caseRecord.id,
          caseFileId: targetCaseFile.id,
          moderatorId: moderator.id,
          idempotencyKey: payload.idempotencyKey,
          decision: payload.decision,
          isFinal,
          refundAmount: resolvedRefundAmount,
          fileCourierClaim: isFinal ? payload.fileCourierClaim : false,
          followedRecommendation,
          overrideReason: cleanedOverrideReason,
        })
        .returning();

      const executedSandboxActions = [];

      if (!isFinal) {
        const targetRole = payload.requestedFromRole ?? "BUYER";
        const targetUserId =
          targetRole === "SELLER"
            ? orderRecord.sellerId
            : orderRecord.buyerId;
        const dueAt = new Date(now.getTime() + 48 * 60 * 60 * 1000);

        const [createdReq] = await tx
          .insert(evidenceRequests)
          .values({
            caseId: caseRecord.id,
            requestedFromId: targetUserId,
            requestedBy: "MODERATOR",
            instruction: payload.evidenceInstruction!.trim(),
            status: "PENDING",
            dueAt,
          })
          .returning();

        await tx
          .update(cases)
          .set({ status: "AWAITING_EVIDENCE" })
          .where(eq(cases.id, caseRecord.id));

        await tx.insert(notifications).values({
          userId: targetUserId,
          caseId: caseRecord.id,
          title: `Permintaan Bukti Tambahan (${caseRecord.caseCode})`,
          message: `Moderator meminta bukti tambahan: ${createdReq.instruction}`,
        });

        await tx.insert(auditLogs).values({
          caseId: caseRecord.id,
          actorType: "MODERATOR",
          actorId: moderator.id,
          action: "GATE2_REQUEST_MORE_EVIDENCE",
          detailsJson: {
            decisionId: insertedDecision.id,
            evidenceRequestId: createdReq.id,
            requestedFromRole: targetRole,
            instruction: createdReq.instruction,
            followedRecommendation,
            overrideReason: cleanedOverrideReason,
          },
        });
      } else {
        if (
          payload.decision === "FULL_REFUND" ||
          payload.decision === "PARTIAL_REFUND"
        ) {
          const payoutRef = `SBX-PAY-${now.getTime()}-${randomBytes(3)
            .toString("hex")
            .toUpperCase()}`;

          const [payoutAction] = await tx
            .insert(sandboxActions)
            .values({
              decisionId: insertedDecision.id,
              actionType: "REFUND_PAYOUT",
              idempotencyKey: `${payload.idempotencyKey}:REFUND_PAYOUT`,
              externalRef: payoutRef,
              amount: resolvedRefundAmount,
              status: "EXECUTED",
              attemptCount: 1,
              executedAt: now,
              payloadJson: {
                gateway: "Nengahin Escrow Payout Sandbox",
                orderCode: orderRecord.orderCode,
                caseCode: caseRecord.caseCode,
                recipientBuyerId: orderRecord.buyerId,
                amountRupiah: resolvedRefundAmount,
                deductedFromSeller: !payload.fileCourierClaim,
              },
            })
            .returning();

          executedSandboxActions.push(payoutAction);
        }

        if (payload.fileCourierClaim) {
          const claimRef = `SBX-CLM-${now.getTime()}-${randomBytes(3)
            .toString("hex")
            .toUpperCase()}`;
          const claimAmount = resolvedRefundAmount ?? orderRecord.totalAmount;

          const [claimAction] = await tx
            .insert(sandboxActions)
            .values({
              decisionId: insertedDecision.id,
              actionType: "COURIER_CLAIM",
              idempotencyKey: `${payload.idempotencyKey}:COURIER_CLAIM`,
              externalRef: claimRef,
              amount: claimAmount,
              status: "EXECUTED",
              attemptCount: 1,
              executedAt: now,
              payloadJson: {
                gateway: "Nengahin Courier Claim Sandbox",
                courierName:
                  outboundShipment?.courierName ?? "Mitra Ekspedisi Sandbox",
                trackingNumber: outboundShipment?.trackingNumber ?? null,
                claimedAmountRupiah: claimAmount,
                caseCode: caseRecord.caseCode,
              },
            })
            .returning();

          executedSandboxActions.push(claimAction);
        }

        const nextCaseStatus =
          payload.decision === "REJECT" ? "REJECTED" : "RESOLVED";
        const nextOrderStatus =
          payload.decision === "FULL_REFUND" ||
          payload.decision === "PARTIAL_REFUND"
            ? "REFUNDED"
            : "COMPLETED";

        await tx
          .update(cases)
          .set({
            status: nextCaseStatus,
            closedAt: now,
          })
          .where(eq(cases.id, caseRecord.id));

        await tx
          .update(orders)
          .set({ status: nextOrderStatus })
          .where(eq(orders.id, orderRecord.id));

        const decisionSummaryText =
          payload.decision === "FULL_REFUND"
            ? `Refund penuh Rp${(resolvedRefundAmount ?? 0).toLocaleString("id-ID")}`
            : payload.decision === "PARTIAL_REFUND"
              ? `Refund sebagian Rp${(resolvedRefundAmount ?? 0).toLocaleString("id-ID")}`
              : payload.decision === "RESEND"
                ? "Pengiriman ulang produk yang sesuai"
                : "Komplain ditolak dan dana diteruskan ke penjual";

        await tx.insert(notifications).values([
          {
            userId: orderRecord.buyerId,
            caseId: caseRecord.id,
            title: `Keputusan Final Kasus ${caseRecord.caseCode}`,
            message: `Moderator memutuskan: ${decisionSummaryText}.`,
          },
          {
            userId: orderRecord.sellerId,
            caseId: caseRecord.id,
            title: `Keputusan Final Kasus ${caseRecord.caseCode}`,
            message: `Moderator memutuskan: ${decisionSummaryText}${
              payload.fileCourierClaim
                ? " (disertai klaim ganti rugi kurir tanpa memotong saldo penjual)."
                : "."
            }`,
          },
        ]);

        await tx.insert(auditLogs).values({
          caseId: caseRecord.id,
          actorType: "MODERATOR",
          actorId: moderator.id,
          action: "GATE2_DECISION_EXECUTED",
          detailsJson: {
            decisionId: insertedDecision.id,
            caseFileVersion: targetCaseFile.version,
            decision: payload.decision,
            refundAmount: resolvedRefundAmount,
            fileCourierClaim: payload.fileCourierClaim,
            followedRecommendation,
            agentRecommendation: targetCaseFile.recommendation,
            agentRecommendedAmount: targetCaseFile.recommendedAmount,
            overrideReason: cleanedOverrideReason,
            sandboxExternalRefs: executedSandboxActions.map(
              (a) => a.externalRef
            ),
          },
        });
      }

      return {
        decision: insertedDecision,
        sandboxActions: executedSandboxActions,
      };
    });

    return NextResponse.json(
      {
        decision: txResult.decision,
        sandboxActions: txResult.sandboxActions,
        idempotentReplay: false,
      },
      { status: 201 }
    );
  } catch (error) {
    if (isAuthError(error)) {
      return toAuthErrorResponse(error);
    }
    const pgCode = (error as { code?: string })?.code;
    if (pgCode === "23505") {
      return NextResponse.json(
        {
          error: "Kasus ini sudah memiliki keputusan final.",
          code: "CASE_ALREADY_FINALIZED",
        },
        { status: 409 }
      );
    }
    console.error("[POST /api/cases/[id]/decisions] Error:", error);
    return NextResponse.json(
      { error: "Gagal mengeksekusi keputusan moderator.", code: "INTERNAL_ERROR" },
      { status: 500 }
    );
  }
}
