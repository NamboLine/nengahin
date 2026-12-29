import { eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@/db";
import { auditLogs, users } from "@/db/schema";
import {
  type SessionUser,
  setSessionCookie,
  signSessionToken,
  USER_ROLES,
  type UserRole,
} from "@/lib/auth";
import {
  checkRateLimit,
  getClientIp,
  toRateLimitErrorResponse,
} from "@/lib/rate-limit";

const DemoLoginBodySchema = z.object({
  role: z.enum(USER_ROLES),
});

const DEMO_EMAIL_BY_ROLE: Record<UserRole, string> = {
  MODERATOR: "moderator@nengahin.demo",
  BUYER: "buyer@nengahin.demo",
  SELLER: "seller@nengahin.demo",
};

const DEMO_WINDOW_MS = 15 * 60 * 1000; // 15 menit
const DEMO_MAX_SWITCHES = 60;

export async function POST(request: Request) {
  try {
    if (process.env.ALLOW_DEMO_LOGIN === "false") {
      return NextResponse.json(
        { error: "Mode login demo satu klik sedang dinonaktifkan.", code: "DEMO_DISABLED" },
        { status: 403 }
      );
    }

    const ip = getClientIp(request);
    const rate = await checkRateLimit({
      key: `auth:demo:${ip}`,
      limit: DEMO_MAX_SWITCHES,
      windowMs: DEMO_WINDOW_MS,
    });

    if (!rate.allowed) {
      return toRateLimitErrorResponse(rate);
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

    const parsed = DemoLoginBodySchema.safeParse(rawBody);
    if (!parsed.success) {
      return NextResponse.json(
        {
          error: "Peran demo tidak valid. Pilih BUYER, SELLER, atau MODERATOR.",
          code: "VALIDATION_ERROR",
        },
        { status: 400 }
      );
    }

    const targetRole = parsed.data.role;
    const demoEmail = DEMO_EMAIL_BY_ROLE[targetRole];

    let [user] = await db
      .select({
        id: users.id,
        email: users.email,
        name: users.name,
        role: users.role,
        storeName: users.storeName,
      })
      .from(users)
      .where(eq(users.email, demoEmail))
      .limit(1);

    if (!user) {
      [user] = await db
        .select({
          id: users.id,
          email: users.email,
          name: users.name,
          role: users.role,
          storeName: users.storeName,
        })
        .from(users)
        .where(eq(users.role, targetRole))
        .limit(1);
    }

    if (!user) {
      return NextResponse.json(
        {
          error: `Akun demo untuk peran ${targetRole} belum tersedia. Jalankan npm run db:seed terlebih dahulu.`,
          code: "DEMO_USER_NOT_FOUND",
        },
        { status: 404 }
      );
    }

    const sessionUser: SessionUser = {
      id: user.id,
      email: user.email,
      name: user.name,
      role: user.role,
      storeName: user.storeName,
    };

    const token = await signSessionToken(sessionUser);
    await setSessionCookie(token);

    await db.insert(auditLogs).values({
      caseId: null,
      actorType: sessionUser.role,
      actorId: sessionUser.id,
      action: "AUTH_DEMO_SWITCH",
      detailsJson: {
        role: sessionUser.role,
        ip,
      },
    });

    return NextResponse.json({ user: sessionUser }, { status: 200 });
  } catch (error) {
    console.error("[POST /api/auth/demo] Error:", error);
    return NextResponse.json(
      { error: "Terjadi kesalahan internal saat beralih peran demo.", code: "INTERNAL_ERROR" },
      { status: 500 }
    );
  }
}
