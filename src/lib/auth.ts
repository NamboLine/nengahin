import { jwtVerify, SignJWT } from "jose";
import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { z } from "zod";

export const USER_ROLES = ["BUYER", "SELLER", "MODERATOR"] as const;
export type UserRole = (typeof USER_ROLES)[number];

export const SessionUserSchema = z.object({
  id: z.uuid(),
  email: z.email(),
  name: z.string().min(1),
  role: z.enum(USER_ROLES),
  storeName: z.string().nullable(),
});

export type SessionUser = z.infer<typeof SessionUserSchema>;

export const SESSION_COOKIE_NAME = "nengahin_session";
export const SESSION_MAX_AGE_SECONDS = 60 * 60 * 24 * 7; // 7 hari

export class AuthError extends Error {
  public readonly status: 401 | 403;
  public readonly code: "UNAUTHORIZED" | "FORBIDDEN";

  constructor(
    status: 401 | 403,
    code: "UNAUTHORIZED" | "FORBIDDEN",
    message: string
  ) {
    super(message);
    this.name = "AuthError";
    this.status = status;
    this.code = code;
  }
}

function getAuthSecretKey(): Uint8Array {
  const secret = process.env.AUTH_SECRET?.trim();
  if (!secret || secret.length < 32) {
    throw new Error(
      "AUTH_SECRET belum diatur atau kurang dari 32 karakter di environment variables."
    );
  }
  return new TextEncoder().encode(secret);
}

/**
 * Menandatangani JWT HS256 berisi identitas & peran user (berlaku 7 hari).
 */
export async function signSessionToken(user: SessionUser): Promise<string> {
  return new SignJWT({
    email: user.email,
    name: user.name,
    role: user.role,
    storeName: user.storeName,
  })
    .setProtectedHeader({ alg: "HS256" })
    .setSubject(user.id)
    .setIssuedAt()
    .setExpirationTime(`${SESSION_MAX_AGE_SECONDS}s`)
    .sign(getAuthSecretKey());
}

/**
 * Memverifikasi tanda tangan, masa berlaku, dan struktur klaim JWT.
 * Mengembalikan `null` jika token rusak, kedaluwarsa, atau dipalsukan.
 */
export async function verifySessionToken(
  token: string
): Promise<SessionUser | null> {
  try {
    const { payload } = await jwtVerify(token, getAuthSecretKey(), {
      algorithms: ["HS256"],
    });

    const parsed = SessionUserSchema.safeParse({
      id: payload.sub,
      email: payload.email,
      name: payload.name,
      role: payload.role,
      storeName: payload.storeName ?? null,
    });

    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

function shouldUseSecureCookie(): boolean {
  if (process.env.COOKIE_SECURE === "true") return true;
  if (process.env.COOKIE_SECURE === "false") return false;
  return process.env.VERCEL === "1";
}

/**
 * Menyimpan JWT session ke HTTP-only cookie yang aman dari akses XSS.
 */
export async function setSessionCookie(token: string): Promise<void> {
  const cookieStore = await cookies();
  cookieStore.set(SESSION_COOKIE_NAME, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: shouldUseSecureCookie(),
    path: "/",
    maxAge: SESSION_MAX_AGE_SECONDS,
  });
}

/**
 * Menghapus HTTP-only session cookie saat logout.
 */
export async function clearSessionCookie(): Promise<void> {
  const cookieStore = await cookies();
  cookieStore.set(SESSION_COOKIE_NAME, "", {
    httpOnly: true,
    sameSite: "lax",
    secure: shouldUseSecureCookie(),
    path: "/",
    maxAge: 0,
  });
}

/**
 * Membaca user aktif dari cookie session pada Server Component atau Route Handler.
 */
export async function getCurrentUser(): Promise<SessionUser | null> {
  const cookieStore = await cookies();
  const token = cookieStore.get(SESSION_COOKIE_NAME)?.value;
  if (!token) {
    return null;
  }
  return verifySessionToken(token);
}

/**
 * Memastikan request berasal dari user yang sudah login.
 * Melempar `AuthError(401)` jika belum login.
 */
export async function requireUser(): Promise<SessionUser> {
  const user = await getCurrentUser();
  if (!user) {
    throw new AuthError(
      401,
      "UNAUTHORIZED",
      "Sesi tidak ditemukan atau sudah berakhir. Silakan login terlebih dahulu."
    );
  }
  return user;
}

/**
 * Memastikan user aktif memiliki salah satu peran yang diizinkan (RBAC).
 * Melempar `AuthError(401)` jika belum login, atau `AuthError(403)` jika peran tidak sesuai.
 */
export async function requireRole(
  allowedRoles: readonly UserRole[]
): Promise<SessionUser> {
  const user = await requireUser();
  if (!allowedRoles.includes(user.role)) {
    throw new AuthError(
      403,
      "FORBIDDEN",
      `Akses ditolak. Endpoint ini hanya diizinkan untuk peran: ${allowedRoles.join(", ")}.`
    );
  }
  return user;
}

export function isAuthError(error: unknown): error is AuthError {
  return error instanceof AuthError;
}

export function toAuthErrorResponse(error: AuthError): NextResponse {
  return NextResponse.json(
    {
      error: error.message,
      code: error.code,
    },
    { status: error.status }
  );
}
