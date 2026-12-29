import { eq } from "drizzle-orm";
import { unstable_rethrow } from "next/navigation";
import { NextResponse } from "next/server";
import { db } from "@/db";
import { users } from "@/db/schema";
import {
  clearSessionCookie,
  getCurrentUser,
  type SessionUser,
} from "@/lib/auth";

export async function GET() {
  const sessionUser = await getCurrentUser();
  if (!sessionUser) {
    return NextResponse.json(
      { authenticated: false, user: null },
      { status: 200 }
    );
  }

  try {
    const [dbUser] = await db
      .select({
        id: users.id,
        email: users.email,
        name: users.name,
        role: users.role,
        storeName: users.storeName,
      })
      .from(users)
      .where(eq(users.id, sessionUser.id))
      .limit(1);

    if (!dbUser) {
      await clearSessionCookie();
      return NextResponse.json(
        { authenticated: false, user: null },
        { status: 200 }
      );
    }

    const user: SessionUser = {
      id: dbUser.id,
      email: dbUser.email,
      name: dbUser.name,
      role: dbUser.role,
      storeName: dbUser.storeName,
    };

    return NextResponse.json(
      { authenticated: true, user },
      { status: 200 }
    );
  } catch (error) {
    unstable_rethrow(error);
    console.error("[GET /api/auth/me] Error:", error);
    return NextResponse.json(
      { error: "Gagal memuat sesi pengguna.", code: "INTERNAL_ERROR" },
      { status: 500 }
    );
  }
}
