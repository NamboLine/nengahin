import { NextResponse } from "next/server";
import { db } from "@/db";
import { auditLogs } from "@/db/schema";
import { clearSessionCookie, getCurrentUser } from "@/lib/auth";
import { getClientIp } from "@/lib/rate-limit";

export async function POST(request: Request) {
  const currentUser = await getCurrentUser();
  await clearSessionCookie();

  if (currentUser) {
    try {
      await db.insert(auditLogs).values({
        caseId: null,
        actorType: currentUser.role,
        actorId: currentUser.id,
        action: "AUTH_LOGOUT",
        detailsJson: {
          ip: getClientIp(request),
        },
      });
    } catch {
      // Kegagalan pencatatan log tidak boleh menghalangi proses logout user.
    }
  }

  return NextResponse.json({ ok: true }, { status: 200 });
}
