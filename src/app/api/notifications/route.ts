import { and, desc, eq, inArray } from "drizzle-orm";
import { unstable_rethrow } from "next/navigation";
import { NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@/db";
import { notifications } from "@/db/schema";
import {
  isAuthError,
  requireUser,
  type SessionUser,
  toAuthErrorResponse,
} from "@/lib/auth";

const MarkNotificationsSchema = z
  .object({
    ids: z.array(z.uuid()).max(50).optional(),
    markAll: z.boolean().optional(),
  })
  .refine((val) => val.markAll === true || (val.ids && val.ids.length > 0), {
    message: "Sertakan markAll=true atau minimal 1 ID notifikasi.",
  });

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
    const rows = await db
      .select()
      .from(notifications)
      .where(eq(notifications.userId, user.id))
      .orderBy(desc(notifications.createdAt))
      .limit(30);

    const unreadCount = rows.filter((n) => !n.isRead).length;

    return NextResponse.json(
      {
        notifications: rows,
        unreadCount,
      },
      { status: 200 }
    );
  } catch (error) {
    unstable_rethrow(error);
    console.error("[GET /api/notifications] Error:", error);
    return NextResponse.json(
      { error: "Gagal memuat notifikasi.", code: "INTERNAL_ERROR" },
      { status: 500 }
    );
  }
}

export async function PATCH(request: Request) {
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

    const parsed = MarkNotificationsSchema.safeParse(rawBody);
    if (!parsed.success) {
      return NextResponse.json(
        {
          error: "Parameter pembaruan notifikasi tidak valid.",
          code: "VALIDATION_ERROR",
          details: z.treeifyError(parsed.error),
        },
        { status: 400 }
      );
    }

    const condition = parsed.data.markAll
      ? eq(notifications.userId, user.id)
      : and(
          eq(notifications.userId, user.id),
          inArray(notifications.id, parsed.data.ids!)
        );

    const updated = await db
      .update(notifications)
      .set({ isRead: true })
      .where(condition)
      .returning({ id: notifications.id });

    return NextResponse.json(
      { updatedCount: updated.length },
      { status: 200 }
    );
  } catch (error) {
    if (isAuthError(error)) {
      return toAuthErrorResponse(error);
    }
    console.error("[PATCH /api/notifications] Error:", error);
    return NextResponse.json(
      { error: "Gagal memperbarui status notifikasi.", code: "INTERNAL_ERROR" },
      { status: 500 }
    );
  }
}
