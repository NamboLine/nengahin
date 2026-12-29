import { randomBytes } from "node:crypto";
import { and, desc, eq, inArray, notInArray } from "drizzle-orm";
import { unstable_rethrow } from "next/navigation";
import { NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@/db";
import {
  auditLogs,
  caseFiles,
  caseItems,
  cases,
  caseStatusEnum,
  evidenceFiles,
  notifications,
  orderItems,
  orders,
  users,
} from "@/db/schema";
import {
  isAuthError,
  requireRole,
  requireUser,
  type SessionUser,
  toAuthErrorResponse,
} from "@/lib/auth";
import {
  assertOrderAccess,
  findOrderByIdOrCode,
  loadUsersByIds,
} from "@/lib/case-access";

const VALID_CASE_STATUSES = caseStatusEnum.enumValues;
type CaseStatus = (typeof VALID_CASE_STATUSES)[number];

const CreateCaseSchema = z.object({
  orderId: z.string().trim().min(1, "ID atau kode pesanan wajib diisi."),
  complaintSummary: z
    .string()
    .trim()
    .min(10, "Ringkasan komplain minimal 10 karakter.")
    .max(4000, "Ringkasan komplain maksimal 4000 karakter."),
  items: z
    .array(
      z.object({
        orderItemId: z.uuid("ID item pesanan tidak valid."),
        issueType: z.string().trim().min(2).max(80),
        qtyAffected: z.number().int().positive(),
      })
    )
    .min(1, "Pilih minimal 1 item pesanan yang bermasalah."),
  evidenceIds: z.array(z.uuid()).max(20).optional(),
});

export async function GET(request: Request) {
  let user: SessionUser;
  try {
    user = await requireUser();
  } catch (error) {
    unstable_rethrow(error);
    if (isAuthError(error)) {
      return toAuthErrorResponse(error);
    }
    throw error;
  }

  try {
    const url = new URL(request.url);
    const statusParam = url.searchParams.get("status")?.trim();

    if (
      statusParam &&
      !VALID_CASE_STATUSES.includes(statusParam as CaseStatus)
    ) {
      return NextResponse.json(
        { error: "Filter status kasus tidak valid.", code: "INVALID_STATUS" },
        { status: 400 }
      );
    }

    const conditions = [];
    if (user.role === "BUYER") {
      conditions.push(eq(orders.buyerId, user.id));
    } else if (user.role === "SELLER") {
      conditions.push(eq(orders.sellerId, user.id));
    }
    if (statusParam) {
      conditions.push(eq(cases.status, statusParam as CaseStatus));
    }

    const joinedRows = await db
      .select({
        caseRecord: cases,
        orderRecord: orders,
      })
      .from(cases)
      .innerJoin(orders, eq(cases.orderId, orders.id))
      .where(conditions.length > 0 ? and(...conditions) : undefined)
      .orderBy(desc(cases.createdAt));

    if (joinedRows.length === 0) {
      return NextResponse.json({ cases: [] }, { status: 200 });
    }

    const caseIds = joinedRows.map((r) => r.caseRecord.id);
    const partyIds = joinedRows.flatMap((r) => [
      r.orderRecord.buyerId,
      r.orderRecord.sellerId,
      r.caseRecord.openedById,
    ]);

    const [caseItemRows, fileRows, userMap] = await Promise.all([
      db
        .select({
          caseItem: caseItems,
          productName: orderItems.productName,
          variant: orderItems.variant,
          unitPrice: orderItems.unitPrice,
        })
        .from(caseItems)
        .innerJoin(orderItems, eq(caseItems.orderItemId, orderItems.id))
        .where(inArray(caseItems.caseId, caseIds)),
      db
        .select({
          id: caseFiles.id,
          caseId: caseFiles.caseId,
          version: caseFiles.version,
          recommendation: caseFiles.recommendation,
          recommendedAmount: caseFiles.recommendedAmount,
          confidence: caseFiles.confidence,
          createdAt: caseFiles.createdAt,
        })
        .from(caseFiles)
        .where(inArray(caseFiles.caseId, caseIds))
        .orderBy(desc(caseFiles.version)),
      loadUsersByIds(partyIds),
    ]);

    const result = joinedRows.map(({ caseRecord, orderRecord }) => {
      const latestCaseFile =
        fileRows.find((f) => f.caseId === caseRecord.id) ?? null;
      const items = caseItemRows
        .filter((ci) => ci.caseItem.caseId === caseRecord.id)
        .map((ci) => ({
          ...ci.caseItem,
          productName: ci.productName,
          variant: ci.variant,
          unitPrice: ci.unitPrice,
        }));

      return {
        ...caseRecord,
        order: {
          id: orderRecord.id,
          orderCode: orderRecord.orderCode,
          totalAmount: orderRecord.totalAmount,
          status: orderRecord.status,
        },
        buyer: userMap.get(orderRecord.buyerId) ?? null,
        seller: userMap.get(orderRecord.sellerId) ?? null,
        openedBy: userMap.get(caseRecord.openedById) ?? null,
        items,
        latestCaseFile,
      };
    });

    return NextResponse.json({ cases: result }, { status: 200 });
  } catch (error) {
    unstable_rethrow(error);
    console.error("[GET /api/cases] Error:", error);
    return NextResponse.json(
      { error: "Gagal memuat daftar kasus sengketa.", code: "INTERNAL_ERROR" },
      { status: 500 }
    );
  }
}

export async function POST(request: Request) {
  try {
    const user = await requireRole(["BUYER", "SELLER"]);

    let rawBody: unknown;
    try {
      rawBody = await request.json();
    } catch {
      return NextResponse.json(
        { error: "Body request harus berupa JSON yang valid.", code: "INVALID_JSON" },
        { status: 400 }
      );
    }

    const parsed = CreateCaseSchema.safeParse(rawBody);
    if (!parsed.success) {
      return NextResponse.json(
        {
          error: "Data pengajuan komplain tidak valid.",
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

    // Pastikan tidak ada kasus aktif lain pada pesanan yang sama
    const [existingActive] = await db
      .select({ id: cases.id, caseCode: cases.caseCode })
      .from(cases)
      .where(
        and(
          eq(cases.orderId, order.id),
          notInArray(cases.status, ["RESOLVED", "REJECTED"])
        )
      )
      .limit(1);

    if (existingActive) {
      return NextResponse.json(
        {
          error: `Pesanan ini sudah memiliki kasus sengketa aktif (${existingActive.caseCode}).`,
          code: "ACTIVE_CASE_EXISTS",
          existingCaseId: existingActive.id,
          existingCaseCode: existingActive.caseCode,
        },
        { status: 409 }
      );
    }

    // Validasi seluruh item pesanan yang dikomplain
    const existingOrderItems = await db
      .select()
      .from(orderItems)
      .where(eq(orderItems.orderId, order.id));

    const orderItemMap = new Map(existingOrderItems.map((i) => [i.id, i]));
    const seenItemIds = new Set<string>();

    for (const item of parsed.data.items) {
      if (seenItemIds.has(item.orderItemId)) {
        return NextResponse.json(
          {
            error: "Item pesanan tidak boleh diduplikasi dalam satu pengajuan kasus.",
            code: "DUPLICATE_CASE_ITEM",
          },
          { status: 400 }
        );
      }
      seenItemIds.add(item.orderItemId);

      const matched = orderItemMap.get(item.orderItemId);
      if (!matched) {
        return NextResponse.json(
          {
            error: `Item pesanan ${item.orderItemId} tidak termasuk dalam pesanan ${order.orderCode}.`,
            code: "INVALID_ORDER_ITEM",
          },
          { status: 400 }
        );
      }
      if (item.qtyAffected > matched.qty) {
        return NextResponse.json(
          {
            error: `Jumlah item terdampak (${item.qtyAffected}) melebihi jumlah pembelian (${matched.qty}).`,
            code: "INVALID_QTY_AFFECTED",
          },
          { status: 400 }
        );
      }
    }

    const moderators = await db
      .select({ id: users.id })
      .from(users)
      .where(eq(users.role, "MODERATOR"));

    const year = new Date().getUTCFullYear();
    const shortRand = randomBytes(3).toString("hex").toUpperCase();
    const caseCode = `CASE-${year}-${shortRand}`;
    const caseType =
      user.role === "BUYER" ? "BUYER_COMPLAINT" : "SELLER_RETURN_DISPUTE";
    const counterpartyId =
      user.role === "BUYER" ? order.sellerId : order.buyerId;

    const createdCase = await db.transaction(async (tx) => {
      const [insertedCase] = await tx
        .insert(cases)
        .values({
          caseCode,
          orderId: order.id,
          openedById: user.id,
          caseType,
          status: "OPEN",
          complaintSummary: parsed.data.complaintSummary,
        })
        .returning();

      await tx.insert(caseItems).values(
        parsed.data.items.map((item) => ({
          caseId: insertedCase.id,
          orderItemId: item.orderItemId,
          issueType: item.issueType,
          qtyAffected: item.qtyAffected,
        }))
      );

      await tx
        .update(orders)
        .set({ status: "IN_DISPUTE" })
        .where(eq(orders.id, order.id));

      if (parsed.data.evidenceIds && parsed.data.evidenceIds.length > 0) {
        await tx
          .update(evidenceFiles)
          .set({ caseId: insertedCase.id })
          .where(
            and(
              eq(evidenceFiles.orderId, order.id),
              inArray(evidenceFiles.id, parsed.data.evidenceIds)
            )
          );
      }

      await tx.insert(auditLogs).values({
        caseId: insertedCase.id,
        actorType: user.role,
        actorId: user.id,
        action: "CASE_OPENED",
        detailsJson: {
          caseCode,
          orderCode: order.orderCode,
          caseType,
          itemCount: parsed.data.items.length,
        },
      });

      const recipientIds = new Set<string>([
        counterpartyId,
        ...moderators.map((m) => m.id),
      ]);
      recipientIds.delete(user.id);

      if (recipientIds.size > 0) {
        await tx.insert(notifications).values(
          [...recipientIds].map((recipientId) => ({
            userId: recipientId,
            caseId: insertedCase.id,
            title: `Kasus Sengketa Baru ${caseCode}`,
            message: `${user.name} membuka komplain pada pesanan ${order.orderCode}.`,
          }))
        );
      }

      return insertedCase;
    });

    return NextResponse.json({ case: createdCase }, { status: 201 });
  } catch (error) {
    if (isAuthError(error)) {
      return toAuthErrorResponse(error);
    }
    console.error("[POST /api/cases] Error:", error);
    return NextResponse.json(
      { error: "Gagal membuka kasus sengketa baru.", code: "INTERNAL_ERROR" },
      { status: 500 }
    );
  }
}
