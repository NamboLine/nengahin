import { type NextRequest, NextResponse } from "next/server";
import { SESSION_COOKIE_NAME, verifySessionToken } from "@/lib/auth";

/**
 * Next.js 16 Network-Boundary Proxy (pengganti middleware.ts).
 *
 * Berfungsi sebagai lapisan defense-in-depth tanpa query database:
 * - Mengarahkan pengunjung yang belum login ke `/login?next=...` pada halaman terproteksi.
 * - Mencegah peran non-MODERATOR membuka halaman khusus `/moderator/*`.
 * - Validasi otoritatif tetap wajib dijalankan via `requireUser()` / `requireRole()`
 *   di setiap Server Component dan API Route Handler.
 */
export async function proxy(request: NextRequest) {
  const { pathname, search } = request.nextUrl;
  const token = request.cookies.get(SESSION_COOKIE_NAME)?.value;
  const sessionUser = token ? await verifySessionToken(token) : null;

  if (!sessionUser) {
    const loginUrl = new URL("/login", request.url);
    loginUrl.searchParams.set("next", `${pathname}${search}`);
    return NextResponse.redirect(loginUrl);
  }

  if (pathname.startsWith("/moderator") && sessionUser.role !== "MODERATOR") {
    const fallbackUrl = new URL("/dashboard", request.url);
    fallbackUrl.searchParams.set("forbidden", "1");
    return NextResponse.redirect(fallbackUrl);
  }

  return NextResponse.next();
}

export const config = {
  matcher: [
    "/dashboard/:path*",
    "/moderator/:path*",
    "/cases/:path*",
    "/orders/:path*",
  ],
};
