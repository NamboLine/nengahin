import { eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@/db";
import { auditLogs, users } from "@/db/schema";
import {
  type SessionUser,
  setSessionCookie,
  signSessionToken,
} from "@/lib/auth";
import { verifyPassword } from "@/lib/password";
import {
  checkRateLimit,
  getClientIp,
  toRateLimitErrorResponse,
} from "@/lib/rate-limit";

const LoginBodySchema = z.object({
  email: z.email("Format email tidak valid."),
  password: z.string().min(1, "Password wajib diisi.").max(200),
});

const LOGIN_WINDOW_MS = 15 * 60 * 1000; // 15 menit
const LOGIN_MAX_ATTEMPTS = 20;

export async function POST(request: Request) {
  try {
    const ip = getClientIp(request);
    const rate = await checkRateLimit({
      key: `auth:login:${ip}`,
      limit: LOGIN_MAX_ATTEMPTS,
      windowMs: LOGIN_WINDOW_MS,
    });

    if (!rate.allowed) {
      return toRateLimitErrorResponse(
        rate,
        `Terlalu banyak percobaan login. Silakan coba lagi dalam ${rate.retryAfterSeconds} detik.`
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

    const parsed = LoginBodySchema.safeParse(rawBody);
    if (!parsed.success) {
      return NextResponse.json(
        {
          error: "Data login tidak valid.",
          code: "VALIDATION_ERROR",
          details: z.treeifyError(parsed.error),
        },
        { status: 400 }
      );
    }

    const normalizedEmail = parsed.data.email.trim().toLowerCase();
    const [user] = await db
      .select()
      .from(users)
      .where(eq(users.email, normalizedEmail))
      .limit(1);

    if (!user || !verifyPassword(parsed.data.password, user.passwordHash)) {
      return NextResponse.json(
        { error: "Email atau password salah.", code: "INVALID_CREDENTIALS" },
        { status: 401 }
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
      action: "AUTH_LOGIN",
      detailsJson: {
        method: "password",
        ip,
      },
    });

    return NextResponse.json({ user: sessionUser }, { status: 200 });
  } catch (error) {
    console.error("[POST /api/auth/login] Error:", error);
    return NextResponse.json(
      { error: "Terjadi kesalahan internal saat memproses login.", code: "INTERNAL_ERROR" },
      { status: 500 }
    );
  }
}
