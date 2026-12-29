import { desc, eq, inArray } from "drizzle-orm";
import { unstable_rethrow } from "next/navigation";
import { NextResponse } from "next/server";
import { db } from "@/db";
import { cases, orderItems, orders, shipments } from "@/db/schema";
import {
  isAuthError,
  requireUser,
  type SessionUser,
  toAuthErrorResponse,
} from "@/lib/auth";
import { loadUsersByIds } from "@/lib/case-access";

export async function GET() {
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
    const orderRows =
      user.role === "MODERATOR"
        ? await db.select().from(orders).orderBy(desc(orders.createdAt))
        : user.role === "BUYER"
          ? await db
              .select()
              .from(orders)
              .where(eq(orders.buyerId, user.id))
              .orderBy(desc(orders.createdAt))
          : await db
              .select()
              .from(orders)
              .where(eq(orders.sellerId, user.id))
              .orderBy(desc(orders.createdAt));

    if (orderRows.length === 0) {
      return NextResponse.json({ orders: [] }, { status: 200 });
    }

    const orderIds = orderRows.map((o) => o.id);
    const partyIds = orderRows.flatMap((o) => [o.buyerId, o.sellerId]);

    const [itemRows, shipmentRows, caseRows, userMap] = await Promise.all([
      db
        .select()
        .from(orderItems)
        .where(inArray(orderItems.orderId, orderIds)),
      db
        .select()
        .from(shipments)
        .where(inArray(shipments.orderId, orderIds)),
      db
        .select({
          id: cases.id,
          caseCode: cases.caseCode,
          orderId: cases.orderId,
          status: cases.status,
          caseType: cases.caseType,
          createdAt: cases.createdAt,
        })
        .from(cases)
        .where(inArray(cases.orderId, orderIds)),
      loadUsersByIds(partyIds),
    ]);

    const result = orderRows.map((order) => ({
      ...order,
      buyer: userMap.get(order.buyerId) ?? null,
      seller: userMap.get(order.sellerId) ?? null,
      items: itemRows.filter((item) => item.orderId === order.id),
      shipments: shipmentRows.filter((s) => s.orderId === order.id),
      cases: caseRows.filter((c) => c.orderId === order.id),
    }));

    return NextResponse.json({ orders: result }, { status: 200 });
  } catch (error) {
    unstable_rethrow(error);
    console.error("[GET /api/orders] Error:", error);
    return NextResponse.json(
      { error: "Gagal memuat daftar pesanan.", code: "INTERNAL_ERROR" },
      { status: 500 }
    );
  }
}
