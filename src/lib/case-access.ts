import { eq, inArray } from "drizzle-orm";
import { db } from "@/db";
import { cases, evidenceStageEnum, orders, users } from "@/db/schema";
import { AuthError, type SessionUser, type UserRole } from "@/lib/auth";

type EvidenceStage = (typeof evidenceStageEnum.enumValues)[number];

const BUYER_ALLOWED_EVIDENCE_STAGES: readonly EvidenceStage[] = [
  "RECEIVING",
  "RETURN_SENT",
];

const SELLER_ALLOWED_EVIDENCE_STAGES: readonly EvidenceStage[] = [
  "LISTING",
  "PACKING",
  "SHIPPING",
  "RETURN_RECEIVED",
];

/**
 * Mencegah spoofing tahap bukti:
 * - BUYER hanya boleh mengunggah bukti tahap penerimaan (RECEIVING) atau pengiriman retur (RETURN_SENT).
 * - SELLER hanya boleh mengunggah bukti tahap LISTING, PACKING, SHIPPING, atau penerimaan retur (RETURN_RECEIVED).
 * - MODERATOR diizinkan seluruh tahap untuk keperluan moderasi.
 */
export function assertEvidenceStageAllowedForRole(
  role: UserRole,
  stage: EvidenceStage
): void {
  if (role === "MODERATOR") {
    return;
  }
  if (role === "BUYER" && !BUYER_ALLOWED_EVIDENCE_STAGES.includes(stage)) {
    throw new AuthError(
      403,
      "FORBIDDEN",
      `Pembeli tidak diizinkan mengunggah bukti pada tahap ${stage}. Gunakan RECEIVING atau RETURN_SENT.`
    );
  }
  if (role === "SELLER" && !SELLER_ALLOWED_EVIDENCE_STAGES.includes(stage)) {
    throw new AuthError(
      403,
      "FORBIDDEN",
      `Penjual tidak diizinkan mengunggah bukti pada tahap ${stage}.`
    );
  }
}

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
