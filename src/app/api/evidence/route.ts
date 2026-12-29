import { and, eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@/db";
import {
  auditLogs,
  cases,
  evidenceFiles,
  evidenceRequests,
  evidenceStageEnum,
  evidenceTypeEnum,
  notifications,
  users,
} from "@/db/schema";
import {
  ALLOWED_EVIDENCE_MIME_TYPES,
  MAX_IMAGE_BYTES,
  MAX_MEDIA_BYTES,
} from "@/lib/agent/guardrails";
import { isAuthError, requireUser, toAuthErrorResponse } from "@/lib/auth";
import {
  assertEvidenceStageAllowedForRole,
  assertOrderAccess,
  findCaseWithOrderByIdOrCode,
  findOrderByIdOrCode,
} from "@/lib/case-access";

const RegisterEvidenceSchema = z
  .object({
    orderId: z.string().trim().min(1),
    caseId: z.string().trim().min(1).optional(),
    requestId: z.uuid().optional(),
    stage: z.enum(evidenceStageEnum.enumValues),
    evidenceType: z.enum(evidenceTypeEnum.enumValues),
    storagePath: z
      .string()
      .trim()
      .min(5)
      .max(300)
      .refine((v) => !v.includes("..") && !v.startsWith("/"), {
        message: "Path penyimpanan berkas tidak valid.",
      }),
    mimeType: z
      .string()
      .refine((v) => ALLOWED_EVIDENCE_MIME_TYPES.has(v), {
        message: "MIME type berkas bukti tidak didukung.",
      }),
    sizeBytes: z.number().int().positive(),
    sha256: z
      .string()
      .trim()
      .regex(/^[a-fA-F0-9]{64}$/, "Hash SHA-256 harus 64 karakter heksadesimal."),
    caption: z.string().trim().max(500).optional(),
    sellerNotes: z.string().trim().max(1000).optional(),
    recordedWeightGrams: z.number().int().positive().max(100_000).optional(),
  })
  .superRefine((val, ctx) => {
    const isImage = val.mimeType.startsWith("image/");
    const maxBytes = isImage ? MAX_IMAGE_BYTES : MAX_MEDIA_BYTES;
    if (val.sizeBytes > maxBytes) {
      ctx.addIssue({
        code: "custom",
        path: ["sizeBytes"],
        message: `Ukuran berkas melebihi batas maksimum (${Math.round(
          maxBytes / (1024 * 1024)
        )} MB).`,
      });
    }
  });

export async function POST(request: Request) {
  try {
    const user = await requireUser();

    let rawBody: unknown;
    try {
      rawBody = await request.json();
    } catch {
      return NextResponse.json(
        { error: "Body request harus berupa JSON yang valid.", code: "INVALID_JSON" },
        { status: 400 }
      );
    }

    const parsed = RegisterEvidenceSchema.safeParse(rawBody);
    if (!parsed.success) {
      return NextResponse.json(
        {
          error: "Metadata berkas bukti tidak valid.",
          code: "VALIDATION_ERROR",
          details: z.treeifyError(parsed.error),
        },
        { status: 400 }
      );
    }

    const order = await findOrderByIdOrCode(parsed.data.orderId);
    if (!order) {
      return NextResponse.json(
        { error: "Pesanan tidak ditemukan.", code: "ORDER_NOT_FOUND" },
        { status: 404 }
      );
    }

    assertOrderAccess(user, order);
    assertEvidenceStageAllowedForRole(user.role, parsed.data.stage);

    if (
      user.role === "BUYER" &&
      (parsed.data.sellerNotes !== undefined ||
        parsed.data.recordedWeightGrams !== undefined)
    ) {
      return NextResponse.json(
        {
          error:
            "Pembeli tidak diizinkan mengisi metadata pengepakan penjual (sellerNotes / recordedWeightGrams).",
          code: "PACKING_METADATA_FORBIDDEN",
        },
        { status: 403 }
      );
    }

    if (
      parsed.data.stage !== "PACKING" &&
      (parsed.data.sellerNotes !== undefined ||
        parsed.data.recordedWeightGrams !== undefined)
    ) {
      return NextResponse.json(
        {
          error:
            "Metadata sellerNotes dan recordedWeightGrams hanya berlaku untuk bukti tahap PACKING.",
          code: "INVALID_STAGE_METADATA",
        },
        { status: 400 }
      );
    }

    const orderSlug = order.orderCode.toLowerCase().replace(/[^a-z0-9-]/g, "-");
    const validPrefixes = [`orders/${orderSlug}/`, `evidence/${orderSlug}/`];
    if (!validPrefixes.some((prefix) => parsed.data.storagePath.startsWith(prefix))) {
      return NextResponse.json(
        {
          error: "Path penyimpanan berkas tidak sesuai dengan kode pesanan.",
          code: "STORAGE_PATH_MISMATCH",
        },
        { status: 400 }
      );
    }

    let resolvedCaseId: string | null = null;
    let resolvedCaseCode: string | null = null;

    if (parsed.data.caseId) {
      const foundCase = await findCaseWithOrderByIdOrCode(parsed.data.caseId);
      if (!foundCase || foundCase.orderRecord.id !== order.id) {
        return NextResponse.json(
          {
            error: "Kasus tidak ditemukan atau tidak terkait dengan pesanan ini.",
            code: "CASE_MISMATCH",
          },
          { status: 400 }
        );
      }
      resolvedCaseId = foundCase.caseRecord.id;
      resolvedCaseCode = foundCase.caseRecord.caseCode;
    }

    if (parsed.data.requestId) {
      if (!resolvedCaseId) {
        return NextResponse.json(
          {
            error: "caseId wajib disertakan saat memenuhi permintaan bukti (requestId).",
            code: "CASE_REQUIRED_FOR_REQUEST",
          },
          { status: 400 }
        );
      }

      const [reqRow] = await db
        .select()
        .from(evidenceRequests)
        .where(
          and(
            eq(evidenceRequests.id, parsed.data.requestId),
            eq(evidenceRequests.caseId, resolvedCaseId)
          )
        )
        .limit(1);

      if (!reqRow) {
        return NextResponse.json(
          { error: "Permintaan bukti tidak ditemukan pada kasus ini.", code: "REQUEST_NOT_FOUND" },
          { status: 404 }
        );
      }

      if (user.role !== "MODERATOR" && reqRow.requestedFromId !== user.id) {
        return NextResponse.json(
          {
            error: "Permintaan bukti ini ditujukan untuk pihak lain.",
            code: "REQUEST_TARGET_MISMATCH",
          },
          { status: 403 }
        );
      }
    }

    const extractedMeta: Record<string, unknown> = {};
    if (parsed.data.caption) extractedMeta.caption = parsed.data.caption;
    if (parsed.data.sellerNotes) extractedMeta.sellerNotes = parsed.data.sellerNotes;
    if (parsed.data.recordedWeightGrams !== undefined) {
      extractedMeta.recordedWeightGrams = parsed.data.recordedWeightGrams;
    }

    const moderators = await db
      .select({ id: users.id })
      .from(users)
      .where(eq(users.role, "MODERATOR"));

    const createdEvidence = await db.transaction(async (tx) => {
      const [inserted] = await tx
        .insert(evidenceFiles)
        .values({
          orderId: order.id,
          caseId: resolvedCaseId,
          requestId: parsed.data.requestId ?? null,
          uploadedById: user.id,
          stage: parsed.data.stage,
          evidenceType: parsed.data.evidenceType,
          storagePath: parsed.data.storagePath,
          mimeType: parsed.data.mimeType,
          sizeBytes: parsed.data.sizeBytes,
          sha256: parsed.data.sha256.toLowerCase(),
          aiExtractedJson:
            Object.keys(extractedMeta).length > 0 ? extractedMeta : null,
        })
        .returning();

      if (parsed.data.requestId && resolvedCaseId) {
        await tx
          .update(evidenceRequests)
          .set({ status: "FULFILLED" })
          .where(eq(evidenceRequests.id, parsed.data.requestId));

        const remainingPending = await tx
          .select({ id: evidenceRequests.id })
          .from(evidenceRequests)
          .where(
            and(
              eq(evidenceRequests.caseId, resolvedCaseId),
              eq(evidenceRequests.status, "PENDING")
            )
          )
          .limit(1);

        if (remainingPending.length === 0) {
          await tx
            .update(cases)
            .set({ status: "OPEN" })
            .where(
              and(
                eq(cases.id, resolvedCaseId),
                eq(cases.status, "AWAITING_EVIDENCE")
              )
            );
        }

        const counterpartyId =
          user.id === order.buyerId ? order.sellerId : order.buyerId;
        const recipients = new Set<string>([
          counterpartyId,
          ...moderators.map((m) => m.id),
        ]);
        recipients.delete(user.id);

        if (recipients.size > 0) {
          await tx.insert(notifications).values(
            [...recipients].map((recipientId) => ({
              userId: recipientId,
              caseId: resolvedCaseId,
              title: `Bukti Tambahan Diunggah (${resolvedCaseCode})`,
              message: `${user.name} telah mengunggah bukti tambahan untuk kasus ${resolvedCaseCode}.`,
            }))
          );
        }
      }

      await tx.insert(auditLogs).values({
        caseId: resolvedCaseId,
        actorType: user.role,
        actorId: user.id,
        action: parsed.data.requestId
          ? "EVIDENCE_REQUEST_FULFILLED"
          : "EVIDENCE_UPLOADED",
        detailsJson: {
          evidenceId: inserted.id,
          orderCode: order.orderCode,
          stage: inserted.stage,
          evidenceType: inserted.evidenceType,
          storagePath: inserted.storagePath,
          sha256: inserted.sha256,
          requestId: parsed.data.requestId ?? null,
        },
      });

      return inserted;
    });

    return NextResponse.json({ evidence: createdEvidence }, { status: 201 });
  } catch (error) {
    if (isAuthError(error)) {
      return toAuthErrorResponse(error);
    }
    console.error("[POST /api/evidence] Error:", error);
    return NextResponse.json(
      { error: "Gagal menyimpan metadata berkas bukti.", code: "INTERNAL_ERROR" },
      { status: 500 }
    );
  }
}
