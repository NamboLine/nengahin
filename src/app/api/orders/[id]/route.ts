import { asc, desc, eq, inArray } from "drizzle-orm";
import { unstable_rethrow } from "next/navigation";
import { NextResponse } from "next/server";
import { db } from "@/db";
import {
  cases,
  orderItems,
  orderMessages,
  shipmentCheckpoints,
  shipments,
} from "@/db/schema";
import {
  isAuthError,
  requireUser,
  type SessionUser,
  toAuthErrorResponse,
} from "@/lib/auth";
import {
  assertOrderAccess,
  findOrderByIdOrCode,
  loadUsersByIds,
} from "@/lib/case-access";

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
    const order = await findOrderByIdOrCode(id);
    if (!order) {
      return NextResponse.json(
        { error: "Pesanan tidak ditemukan.", code: "ORDER_NOT_FOUND" },
        { status: 404 }
      );
    }

    assertOrderAccess(user, order);

    const [items, messages, shipmentRows, caseRows, userMap] =
      await Promise.all([
        db
          .select()
          .from(orderItems)
          .where(eq(orderItems.orderId, order.id)),
        db
          .select()
          .from(orderMessages)
          .where(eq(orderMessages.orderId, order.id))
          .orderBy(asc(orderMessages.sentAt)),
        db
          .select()
          .from(shipments)
          .where(eq(shipments.orderId, order.id)),
        db
          .select()
          .from(cases)
          .where(eq(cases.orderId, order.id))
          .orderBy(desc(cases.createdAt)),
        loadUsersByIds([order.buyerId, order.sellerId]),
      ]);

    const shipmentIds = shipmentRows.map((s) => s.id);
    const checkpointRows =
      shipmentIds.length > 0
        ? await db
            .select()
            .from(shipmentCheckpoints)
            .where(inArray(shipmentCheckpoints.shipmentId, shipmentIds))
            .orderBy(asc(shipmentCheckpoints.recordedAt))
        : [];

    const enrichedMessages = messages.map((m) => ({
      ...m,
      sender: userMap.get(m.senderId) ?? null,
    }));

    const enrichedShipments = shipmentRows.map((s) => ({
      ...s,
      checkpoints: checkpointRows.filter((cp) => cp.shipmentId === s.id),
    }));

    return NextResponse.json(
      {
        order: {
          ...order,
          buyer: userMap.get(order.buyerId) ?? null,
          seller: userMap.get(order.sellerId) ?? null,
          items,
          messages: enrichedMessages,
          shipments: enrichedShipments,
          cases: caseRows,
        },
      },
      { status: 200 }
    );
  } catch (error) {
    unstable_rethrow(error);
    if (isAuthError(error)) {
      return toAuthErrorResponse(error);
    }
    console.error("[GET /api/orders/[id]] Error:", error);
    return NextResponse.json(
      { error: "Gagal memuat detail pesanan.", code: "INTERNAL_ERROR" },
      { status: 500 }
    );
  }
}
