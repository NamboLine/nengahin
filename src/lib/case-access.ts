import { eq, inArray } from "drizzle-orm";
import { db } from "@/db";
import { cases, orders, users } from "@/db/schema";
import { AuthError, type SessionUser } from "@/lib/auth";

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isUuid(value: string): boolean {
  return UUID_REGEX.test(value.trim());
}

/**
 * Mencegah IDOR: hanya MODERATOR atau pihak pembeli/penjual pada pesanan tersebut
 * yang boleh membaca atau memodifikasi data pesanan & kasus terkait.
 */
export function assertOrderAccess(
  user: SessionUser,
  order: { buyerId: string; sellerId: string }
): void {
  if (user.role === "MODERATOR") {
    return;
  }
  if (user.id === order.buyerId || user.id === order.sellerId) {
    return;
  }
  throw new AuthError(
    403,
    "FORBIDDEN",
    "Anda tidak memiliki akses ke pesanan atau kasus ini."
  );
}

export async function findOrderByIdOrCode(idOrCode: string) {
  const key = idOrCode.trim();
  const [order] = await db
    .select()
    .from(orders)
    .where(isUuid(key) ? eq(orders.id, key) : eq(orders.orderCode, key))
    .limit(1);

  return order ?? null;
}

export async function findCaseWithOrderByIdOrCode(idOrCode: string) {
  const key = idOrCode.trim();
  const [row] = await db
    .select({
      caseRecord: cases,
      orderRecord: orders,
    })
    .from(cases)
    .innerJoin(orders, eq(cases.orderId, orders.id))
    .where(isUuid(key) ? eq(cases.id, key) : eq(cases.caseCode, key))
    .limit(1);

  return row ?? null;
}

export async function loadUsersByIds(userIds: string[]) {
  const uniqueIds = [...new Set(userIds.filter(Boolean))];
  if (uniqueIds.length === 0) {
    return new Map<
      string,
      {
        id: string;
        email: string;
        name: string;
        role: "BUYER" | "SELLER" | "MODERATOR";
        storeName: string | null;
      }
    >();
  }

  const matchedUsers = await db
    .select({
      id: users.id,
      email: users.email,
      name: users.name,
      role: users.role,
      storeName: users.storeName,
    })
    .from(users)
    .where(inArray(users.id, uniqueIds));

  const map = new Map<
    string,
    {
      id: string;
      email: string;
      name: string;
      role: "BUYER" | "SELLER" | "MODERATOR";
      storeName: string | null;
    }
  >();

  for (const u of matchedUsers) {
    map.set(u.id, u);
  }

  return map;
}
