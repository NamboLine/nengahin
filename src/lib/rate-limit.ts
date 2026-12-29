import { sql } from "drizzle-orm";
import { NextResponse } from "next/server";
import { db } from "@/db";
import { rateLimits } from "@/db/schema";

export interface RateLimitParams {
  key: string;
  limit: number;
  windowMs: number;
}

export interface RateLimitResult {
  allowed: boolean;
  limit: number;
  remaining: number;
  resetAt: Date;
  retryAfterSeconds: number;
}

/**
 * Mengambil IP klien dari header proxy Vercel (`x-forwarded-for` / `x-real-ip`)
 * dengan fallback aman untuk pengembangan lokal.
 */
export function getClientIp(request: Request): string {
  const forwarded = request.headers.get("x-forwarded-for");
  if (forwarded) {
    const firstIp = forwarded.split(",")[0]?.trim();
    if (firstIp) {
      return firstIp;
    }
  }

  const realIp = request.headers.get("x-real-ip")?.trim();
  if (realIp) {
    return realIp;
  }

  return "127.0.0.1";
}

/**
 * Rate limiter fixed-window atomik berbasis tabel PostgreSQL `rate_limits`.
 * Aman dipakai lintas instance serverless (Vercel Functions) tanpa in-memory state.
 */
export async function checkRateLimit(
  params: RateLimitParams
): Promise<RateLimitResult> {
  const now = new Date();
  const windowCutoffIso = new Date(
    now.getTime() - params.windowMs
  ).toISOString();
  const nowIso = now.toISOString();

  const [row] = await db
    .insert(rateLimits)
    .values({
      key: params.key,
      count: 1,
      windowStart: now,
    })
    .onConflictDoUpdate({
      target: rateLimits.key,
      set: {
        count: sql`CASE WHEN ${rateLimits.windowStart} <= ${windowCutoffIso}::timestamptz THEN 1 ELSE ${rateLimits.count} + 1 END`,
        windowStart: sql`CASE WHEN ${rateLimits.windowStart} <= ${windowCutoffIso}::timestamptz THEN ${nowIso}::timestamptz ELSE ${rateLimits.windowStart} END`,
      },
    })
    .returning({
      count: rateLimits.count,
      windowStart: rateLimits.windowStart,
    });

  const resetAt = new Date(row.windowStart.getTime() + params.windowMs);
  const allowed = row.count <= params.limit;
  const remaining = Math.max(0, params.limit - row.count);
  const retryAfterSeconds = Math.max(
    1,
    Math.ceil((resetAt.getTime() - now.getTime()) / 1000)
  );

  return {
    allowed,
    limit: params.limit,
    remaining,
    resetAt,
    retryAfterSeconds,
  };
}

export function toRateLimitErrorResponse(
  result: RateLimitResult,
  customMessage?: string
): NextResponse {
  return NextResponse.json(
    {
      error:
        customMessage ??
        `Terlalu banyak permintaan. Silakan coba lagi dalam ${result.retryAfterSeconds} detik.`,
      code: "RATE_LIMITED",
      retryAfterSeconds: result.retryAfterSeconds,
      resetAt: result.resetAt.toISOString(),
    },
    {
      status: 429,
      headers: {
        "Retry-After": String(result.retryAfterSeconds),
        "X-RateLimit-Limit": String(result.limit),
        "X-RateLimit-Remaining": String(result.remaining),
      },
    }
  );
}
