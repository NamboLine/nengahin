import { randomBytes } from "node:crypto";
import { and, eq } from "drizzle-orm";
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

/**
 * Mengevaluasi secara deterministik apakah keputusan Moderator selaras
 * dengan rekomendasi pada berkas kasus agen (mendukung kode rekomendasi
 * dari AI Agent maupun enum keputusan DB).
 */
export function evaluateRecommendationAlignment(
  recommendation: string,
  decision: DecisionType,
  fileCourierClaim: boolean
): boolean {
  const rec = recommendation.trim().toUpperCase();

  switch (rec) {
    case "COURIER_CLAIM_AND_REFUND":
      return (
        (decision === "FULL_REFUND" || decision === "PARTIAL_REFUND") &&
        fileCourierClaim
      );
    case "REFUND_BUYER":
    case "FULL_REFUND":
      return decision === "FULL_REFUND";
    case "PARTIAL_REFUND":
      return decision === "PARTIAL_REFUND";
    case "RETURN_AND_REFUND":
      return decision === "FULL_REFUND" || decision === "RESEND";
    case "RESEND":
      return decision === "RESEND";
    case "RELEASE_TO_SELLER":
    case "REJECT":
      return decision === "REJECT";
    case "REQUEST_MORE_EVIDENCE":
      return decision === "REQUEST_MORE_EVIDENCE";
    default:
      return rec === decision;
  }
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

    // 3. Pastikan berkas kasus (caseFileId) milik kasus yang sama
    const [targetCaseFile] = await db
      .select()
      .from(caseFiles)
      .where(
        and(
          eq(caseFiles.id, payload.caseFileId),
          eq(caseFiles.caseId, caseRecord.id)
        )
      )
      .limit(1);

    if (!targetCaseFile) {
      return NextResponse.json(
        {
          error: "Berkas kasus (caseFileId) tidak ditemukan pada kasus ini.",
          code: "CASE_FILE_NOT_FOUND",
        },
        { status: 404 }
      );
    }

    // 4. Evaluasi kesesuaian rekomendasi & wajibkan overrideReason jika menyimpang
    const followedRecommendation = evaluateRecommendationAlignment(
      targetCaseFile.recommendation,
      payload.decision,
      payload.fileCourierClaim
    );

    const cleanedOverrideReason = payload.overrideReason?.trim() || null;
    if (
      !followedRecommendation &&
      (!cleanedOverrideReason || cleanedOverrideReason.length < 10)
    ) {
      return NextResponse.json(
        {
          error:
            "Moderator wajib mengisi alasan tertulis (overrideReason minimal 10 karakter) apabila keputusan menyimpang dari rekomendasi agen.",
          code: "OVERRIDE_REASON_REQUIRED",
          agentRecommendation: targetCaseFile.recommendation,
        },
        { status: 400 }
      );
    }

    // 5. Validasi nominal refund & instruksi bukti tambahan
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

    // 6. Eksekusi keputusan + Sandbox Actions + Audit Log + Notifikasi secara atomik
    const txResult = await db.transaction(async (tx) => {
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
      const now = new Date();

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
        // Eksekusi Sandbox Refund Payout jika keputusan melibatkan refund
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

        // Eksekusi Sandbox Courier Claim jika klaim kurir diaktifkan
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
            decision: payload.decision,
            refundAmount: resolvedRefundAmount,
            fileCourierClaim: payload.fileCourierClaim,
            followedRecommendation,
            agentRecommendation: targetCaseFile.recommendation,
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
