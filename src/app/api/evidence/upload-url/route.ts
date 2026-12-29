import { randomBytes } from "node:crypto";
import { NextResponse } from "next/server";
import { z } from "zod";
import { evidenceStageEnum, evidenceTypeEnum } from "@/db/schema";
import {
  ALLOWED_EVIDENCE_MIME_TYPES,
  MAX_IMAGE_BYTES,
  MAX_MEDIA_BYTES,
} from "@/lib/agent/guardrails";
import { isAuthError, requireUser, toAuthErrorResponse } from "@/lib/auth";
import {
  assertEvidenceStageAllowedForRole,
  assertOrderAccess,
  findOrderByIdOrCode,
} from "@/lib/case-access";
import { EVIDENCE_BUCKET, supabaseAdmin } from "@/lib/supabase";

const CreateUploadUrlSchema = z
  .object({
    orderId: z.string().trim().min(1),
    fileName: z.string().trim().min(1).max(150),
    mimeType: z
      .string()
      .refine((v) => ALLOWED_EVIDENCE_MIME_TYPES.has(v), {
        message: "MIME type berkas bukti tidak didukung.",
      }),
    sizeBytes: z.number().int().positive(),
    evidenceType: z.enum(evidenceTypeEnum.enumValues),
    stage: z.enum(evidenceStageEnum.enumValues).optional(),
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

    const parsed = CreateUploadUrlSchema.safeParse(rawBody);
    if (!parsed.success) {
      return NextResponse.json(
        {
          error: "Parameter unggah bukti tidak valid.",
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
    if (parsed.data.stage) {
      assertEvidenceStageAllowedForRole(user.role, parsed.data.stage);
    }

    const safeFileName = parsed.data.fileName
      .replace(/[^a-zA-Z0-9._-]/g, "_")
      .replace(/_{2,}/g, "_")
      .slice(0, 80);

    const orderSlug = order.orderCode.toLowerCase().replace(/[^a-z0-9-]/g, "-");
    const uniquePrefix = `${Date.now()}-${randomBytes(4).toString("hex")}`;
    const storagePath = `orders/${orderSlug}/${uniquePrefix}-${safeFileName}`;

    const { data, error } = await supabaseAdmin.storage
      .from(EVIDENCE_BUCKET)
      .createSignedUploadUrl(storagePath);

    if (error || !data) {
      console.error("[POST /api/evidence/upload-url] Supabase error:", error);
      return NextResponse.json(
        {
          error: "Gagal membuat signed upload URL di Supabase Storage.",
          code: "STORAGE_ERROR",
        },
        { status: 502 }
      );
    }

    return NextResponse.json(
      {
        bucket: EVIDENCE_BUCKET,
        storagePath,
        signedUrl: data.signedUrl,
        token: data.token,
      },
      { status: 200 }
    );
  } catch (error) {
    if (isAuthError(error)) {
      return toAuthErrorResponse(error);
    }
    console.error("[POST /api/evidence/upload-url] Error:", error);
    return NextResponse.json(
      { error: "Gagal memproses permintaan unggah berkas.", code: "INTERNAL_ERROR" },
      { status: 500 }
    );
  }
}
