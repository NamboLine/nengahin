import { and, desc, eq, inArray } from "drizzle-orm";
import { NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@/db";
import {
  auditLogs,
  caseFacts,
  caseFiles,
  cases,
  factResponseEnum,
  factResponses,
  notifications,
  users,
} from "@/db/schema";
import { isAuthError, requireRole, toAuthErrorResponse } from "@/lib/auth";
import {
  assertOrderAccess,
  findCaseWithOrderByIdOrCode,
  isUuid,
} from "@/lib/case-access";

const RespondFactSchema = z
  .object({
    response: z.enum(factResponseEnum.enumValues),
    reason: z.string().trim().max(1000).optional(),
  })
  .superRefine((val, ctx) => {
    if (
      val.response === "DISPUTED" &&
      (!val.reason || val.reason.trim().length < 5)
    ) {
      ctx.addIssue({
        code: "custom",
        path: ["reason"],
        message:
          "Alasan bantahan wajib diisi (minimal 5 karakter) saat membantah fakta.",
      });
    }
  });

export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string; factId: string }> }
) {
  try {
    const user = await requireRole(["BUYER", "SELLER"]);
    const { id, factId } = await params;

    if (!isUuid(factId)) {
      return NextResponse.json(
        { error: "ID fakta tidak valid.", code: "INVALID_FACT_ID" },
        { status: 400 }
      );
    }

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
          error: "Kasus ini sudah ditutup dan fakta tidak dapat diubah lagi.",
          code: "CASE_ALREADY_CLOSED",
        },
        { status: 409 }
      );
    }

    const [factRow] = await db
      .select()
      .from(caseFacts)
      .where(
        and(eq(caseFacts.id, factId), eq(caseFacts.caseId, caseRecord.id))
      )
      .limit(1);

    if (!factRow) {
      return NextResponse.json(
        { error: "Fakta tidak ditemukan pada kasus ini.", code: "FACT_NOT_FOUND" },
        { status: 404 }
      );
    }

    // Hanya fakta dari berkas kasus terbaru yang boleh ditanggapi. Tanpa ini, mengubah
    // satu tanggapan lama setelah investigasi ulang bisa meloloskan kasus ke Gate 2
    // padahal fakta baru belum ditinjau kedua pihak.
    const [latestCaseFile] = await db
      .select({ runId: caseFiles.runId, version: caseFiles.version })
      .from(caseFiles)
      .where(eq(caseFiles.caseId, caseRecord.id))
      .orderBy(desc(caseFiles.version))
      .limit(1);

    if (!latestCaseFile || latestCaseFile.runId !== factRow.runId) {
      return NextResponse.json(
        {
          error:
            "Fakta ini berasal dari investigasi lama. Muat ulang kasus dan tanggapi fakta pada berkas terbaru.",
          code: "STALE_FACT",
          latestVersion: latestCaseFile?.version ?? null,
        },
        { status: 409 }
      );
    }

    let rawBody: unknown;
    try {
      rawBody = await request.json();
    } catch {
      return NextResponse.json(
        { error: "Body request harus berupa JSON yang valid.", code: "INVALID_JSON" },
        { status: 400 }
      );
    }

    const parsed = RespondFactSchema.safeParse(rawBody);
    if (!parsed.success) {
      return NextResponse.json(
        {
          error: "Data tanggapan fakta tidak valid.",
          code: "VALIDATION_ERROR",
          details: z.treeifyError(parsed.error),
        },
        { status: 400 }
      );
    }

    const moderators = await db
      .select({ id: users.id })
      .from(users)
      .where(eq(users.role, "MODERATOR"));

    const result = await db.transaction(async (tx) => {
      const [savedResponse] = await tx
        .insert(factResponses)
        .values({
          factId: factRow.id,
          userId: user.id,
          response: parsed.data.response,
          reason: parsed.data.reason ?? null,
        })
        .onConflictDoUpdate({
          target: [factResponses.factId, factResponses.userId],
          set: {
            response: parsed.data.response,
            reason: parsed.data.reason ?? null,
            respondedAt: new Date(),
          },
        })
        .returning();

      await tx.insert(auditLogs).values({
        caseId: caseRecord.id,
        actorType: user.role,
        actorId: user.id,
        action: "GATE1_FACT_RESPONDED",
        detailsJson: {
          factId: factRow.id,
          stage: factRow.stage,
          response: parsed.data.response,
          reason: parsed.data.reason ?? null,
        },
      });

      // Cek apakah seluruh fakta pada run yang sama sudah ditanggapi oleh kedua pihak (pembeli & penjual)
      const siblingFacts = await tx
        .select({ id: caseFacts.id })
        .from(caseFacts)
        .where(
          and(
            eq(caseFacts.caseId, caseRecord.id),
            eq(caseFacts.runId, factRow.runId)
          )
        );

      const siblingFactIds = siblingFacts.map((f) => f.id);
      const allResponses =
        siblingFactIds.length > 0
          ? await tx
              .select({
                factId: factResponses.factId,
                userId: factResponses.userId,
              })
              .from(factResponses)
              .where(inArray(factResponses.factId, siblingFactIds))
          : [];

      const bothPartiesCompletedAllFacts =
        siblingFactIds.length > 0 &&
        siblingFactIds.every((fId) => {
          const responders = new Set(
            allResponses
              .filter((r) => r.factId === fId)
              .map((r) => r.userId)
          );
          return (
            responders.has(orderRecord.buyerId) &&
            responders.has(orderRecord.sellerId)
          );
        });

      let promotedToGate2 = false;
      if (
        bothPartiesCompletedAllFacts &&
        caseRecord.status === "GATE_1_REVIEW"
      ) {
        await tx
          .update(cases)
          .set({ status: "GATE_2_MODERATOR" })
          .where(eq(cases.id, caseRecord.id));

        promotedToGate2 = true;

        await tx.insert(auditLogs).values({
          caseId: caseRecord.id,
          actorType: "SYSTEM",
          actorId: null,
          action: "GATE1_COMPLETED",
          detailsJson: {
            factCount: siblingFactIds.length,
            nextStatus: "GATE_2_MODERATOR",
          },
        });

        if (moderators.length > 0) {
          await tx.insert(notifications).values(
            moderators.map((mod) => ({
              userId: mod.id,
              caseId: caseRecord.id,
              title: `Gate 1 Selesai (${caseRecord.caseCode})`,
              message: `Pembeli dan penjual telah meninjau seluruh fakta pada kasus ${caseRecord.caseCode}. Kasus siap diputuskan di Gate 2.`,
            }))
          );
        }
      }

      return { savedResponse, promotedToGate2 };
    });

    return NextResponse.json(
      {
        factResponse: result.savedResponse,
        promotedToGate2: result.promotedToGate2,
      },
      { status: 200 }
    );
  } catch (error) {
    if (isAuthError(error)) {
      return toAuthErrorResponse(error);
    }
    console.error("[POST /api/cases/[id]/facts/[factId]/respond] Error:", error);
    return NextResponse.json(
      { error: "Gagal menyimpan tanggapan fakta.", code: "INTERNAL_ERROR" },
      { status: 500 }
    );
  }
}
