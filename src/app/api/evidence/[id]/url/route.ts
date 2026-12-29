import { eq } from "drizzle-orm";
import { unstable_rethrow } from "next/navigation";
import { NextResponse } from "next/server";
import { db } from "@/db";
import { evidenceFiles, orders } from "@/db/schema";
import {
  isAuthError,
  requireUser,
  type SessionUser,
  toAuthErrorResponse,
} from "@/lib/auth";
import { assertOrderAccess, isUuid } from "@/lib/case-access";
import { EVIDENCE_BUCKET, supabaseAdmin } from "@/lib/supabase";

const SIGNED_VIEW_TTL_SECONDS = 60 * 15; // 15 menit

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
    if (!isUuid(id)) {
      return NextResponse.json(
        { error: "ID berkas bukti tidak valid.", code: "INVALID_ID" },
        { status: 400 }
      );
    }

    const [row] = await db
      .select({
        evidence: evidenceFiles,
        order: orders,
      })
      .from(evidenceFiles)
      .innerJoin(orders, eq(evidenceFiles.orderId, orders.id))
      .where(eq(evidenceFiles.id, id))
      .limit(1);

    if (!row) {
      return NextResponse.json(
        { error: "Berkas bukti tidak ditemukan.", code: "EVIDENCE_NOT_FOUND" },
        { status: 404 }
      );
    }

    assertOrderAccess(user, row.order);

    const { data, error } = await supabaseAdmin.storage
      .from(EVIDENCE_BUCKET)
      .createSignedUrl(row.evidence.storagePath, SIGNED_VIEW_TTL_SECONDS);

    if (error || !data?.signedUrl) {
      // Fallback aman untuk data seed sintetis yang belum memiliki file fisik di Storage
      return NextResponse.json(
        {
          existsInStorage: false,
          signedUrl: null,
          expiresInSeconds: null,
          storagePath: row.evidence.storagePath,
          mimeType: row.evidence.mimeType,
          aiExtractedJson: row.evidence.aiExtractedJson,
        },
        { status: 200 }
      );
    }

    return NextResponse.json(
      {
        existsInStorage: true,
        signedUrl: data.signedUrl,
        expiresInSeconds: SIGNED_VIEW_TTL_SECONDS,
        storagePath: row.evidence.storagePath,
        mimeType: row.evidence.mimeType,
        aiExtractedJson: row.evidence.aiExtractedJson,
      },
      { status: 200 }
    );
  } catch (error) {
    unstable_rethrow(error);
    if (isAuthError(error)) {
      return toAuthErrorResponse(error);
    }
    console.error("[GET /api/evidence/[id]/url] Error:", error);
    return NextResponse.json(
      { error: "Gagal membuat signed URL berkas bukti.", code: "INTERNAL_ERROR" },
      { status: 500 }
    );
  }
}
