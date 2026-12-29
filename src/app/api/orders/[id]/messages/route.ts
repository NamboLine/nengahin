import { NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@/db";
import { orderMessages } from "@/db/schema";
import { isAuthError, requireRole, toAuthErrorResponse } from "@/lib/auth";
import { assertOrderAccess, findOrderByIdOrCode } from "@/lib/case-access";

const CreateOrderMessageSchema = z.object({
  message: z
    .string()
    .trim()
    .min(1, "Pesan tidak boleh kosong.")
    .max(2000, "Pesan maksimal 2000 karakter."),
});

export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const user = await requireRole(["BUYER", "SELLER"]);
    const { id } = await params;

    const order = await findOrderByIdOrCode(id);
    if (!order) {
      return NextResponse.json(
        { error: "Pesanan tidak ditemukan.", code: "ORDER_NOT_FOUND" },
        { status: 404 }
      );
    }

    assertOrderAccess(user, order);

    let rawBody: unknown;
    try {
      rawBody = await request.json();
    } catch {
      return NextResponse.json(
        { error: "Body request harus berupa JSON yang valid.", code: "INVALID_JSON" },
        { status: 400 }
      );
    }

    const parsed = CreateOrderMessageSchema.safeParse(rawBody);
    if (!parsed.success) {
      return NextResponse.json(
        {
          error: "Pesan tidak valid.",
          code: "VALIDATION_ERROR",
          details: z.treeifyError(parsed.error),
        },
        { status: 400 }
      );
    }

    const [created] = await db
      .insert(orderMessages)
      .values({
        orderId: order.id,
        senderId: user.id,
        message: parsed.data.message,
      })
      .returning();

    return NextResponse.json(
      {
        message: {
          ...created,
          sender: {
            id: user.id,
            name: user.name,
            role: user.role,
            storeName: user.storeName,
          },
        },
      },
      { status: 201 }
    );
  } catch (error) {
    if (isAuthError(error)) {
      return toAuthErrorResponse(error);
    }
    console.error("[POST /api/orders/[id]/messages] Error:", error);
    return NextResponse.json(
      { error: "Gagal mengirim pesan pesanan.", code: "INTERNAL_ERROR" },
      { status: 500 }
    );
  }
}
