import { createHash } from "node:crypto";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import type * as schema from "../schema";
import { caseItems, cases, evidenceFiles } from "../schema";
import type { SeededCommerceIds } from "./commerce";

type SeedDb = PostgresJsDatabase<typeof schema>;

function syntheticSha256(seedKey: string): string {
  return createHash("sha256").update(`nengahin-demo:${seedKey}`).digest("hex");
}

export async function seedCases(
  db: SeedDb,
  params: {
    buyerId: string;
    sellerId: string;
    commerce: SeededCommerceIds;
  }
) {
  const { buyerId, sellerId, commerce } = params;

  // =========================================================================
  // 1. CASES (3 Skenario Demo Utama — siap dijalankan investigasi agen)
  // =========================================================================
  const [case1] = await db
    .insert(cases)
    .values({
      caseCode: "CASE-DEMO-001",
      orderId: commerce.ord001.orderId,
      openedById: buyerId,
      caseType: "BUYER_COMPLAINT",
      status: "OPEN",
      complaintSummary:
        "Saya memesan 2 barang yaitu Earbuds Wireless Pro dan Powerbank 10000mAh. Saat paket dibuka hanya ada Earbuds Wireless Pro, sedangkan Powerbank 10000mAh tidak ada di dalam dus dan paket terasa sangat ringan.",
      createdAt: new Date("2026-12-21T14:35:00Z"),
    })
    .onConflictDoUpdate({
      target: cases.caseCode,
      set: {
        orderId: commerce.ord001.orderId,
        openedById: buyerId,
        caseType: "BUYER_COMPLAINT",
        status: "OPEN",
        complaintSummary:
          "Saya memesan 2 barang yaitu Earbuds Wireless Pro dan Powerbank 10000mAh. Saat paket dibuka hanya ada Earbuds Wireless Pro, sedangkan Powerbank 10000mAh tidak ada di dalam dus dan paket terasa sangat ringan.",
        gate1DueAt: null,
        closedAt: null,
      },
    })
    .returning({
      id: cases.id,
      caseCode: cases.caseCode,
      status: cases.status,
    });

  const [case2] = await db
    .insert(cases)
    .values({
      caseCode: "CASE-DEMO-002",
      orderId: commerce.ord002.orderId,
      openedById: buyerId,
      caseType: "BUYER_COMPLAINT",
      status: "OPEN",
      complaintSummary:
        "Saya memesan Sepatu Sneakers warna hitam ukuran 42 sesuai listing, tetapi yang datang di dalam dus adalah Sepatu Sneakers warna merah ukuran 40. Paket tersegel rapi saat diterima.",
      createdAt: new Date("2026-12-21T15:35:00Z"),
    })
    .onConflictDoUpdate({
      target: cases.caseCode,
      set: {
        orderId: commerce.ord002.orderId,
        openedById: buyerId,
        caseType: "BUYER_COMPLAINT",
        status: "OPEN",
        complaintSummary:
          "Saya memesan Sepatu Sneakers warna hitam ukuran 42 sesuai listing, tetapi yang datang di dalam dus adalah Sepatu Sneakers warna merah ukuran 40. Paket tersegel rapi saat diterima.",
        gate1DueAt: null,
        closedAt: null,
      },
    })
    .returning({
      id: cases.id,
      caseCode: cases.caseCode,
      status: cases.status,
    });

  const [case3] = await db
    .insert(cases)
    .values({
      caseCode: "CASE-DEMO-003",
      orderId: commerce.ord003.orderId,
      openedById: buyerId,
      caseType: "BUYER_COMPLAINT",
      status: "OPEN",
      complaintSummary:
        "Bola basket yang saya terima sepertinya tidak sesuai pesanan dan kelihatan aneh, tolong langsung refund.",
      createdAt: new Date("2026-12-21T13:05:00Z"),
    })
    .onConflictDoUpdate({
      target: cases.caseCode,
      set: {
        orderId: commerce.ord003.orderId,
        openedById: buyerId,
        caseType: "BUYER_COMPLAINT",
        status: "OPEN",
        complaintSummary:
          "Bola basket yang saya terima sepertinya tidak sesuai pesanan dan kelihatan aneh, tolong langsung refund.",
        gate1DueAt: null,
        closedAt: null,
      },
    })
    .returning({
      id: cases.id,
      caseCode: cases.caseCode,
      status: cases.status,
    });

  console.log("\nBerhasil seed 3 kasus sengketa demo (cases):");
  console.table([case1, case2, case3]);

  // =========================================================================
  // 2. CASE ITEMS (Item pesanan yang terdampak di masing-masing kasus)
  // =========================================================================
  const caseItemsToSeed = [
    {
      caseId: case1.id,
      orderItemId: commerce.ord001.powerbankItemId,
      issueType: "MISSING_ITEM",
      qtyAffected: 1,
    },
    {
      caseId: case2.id,
      orderItemId: commerce.ord002.shoeItemId,
      issueType: "WRONG_ITEM",
      qtyAffected: 1,
    },
    {
      caseId: case3.id,
      orderItemId: commerce.ord003.ballItemId,
      issueType: "NOT_AS_DESCRIBED",
      qtyAffected: 1,
    },
  ];

  for (const ci of caseItemsToSeed) {
    await db
      .insert(caseItems)
      .values(ci)
      .onConflictDoUpdate({
        target: [caseItems.caseId, caseItems.orderItemId],
        set: {
          issueType: ci.issueType,
          qtyAffected: ci.qtyAffected,
        },
      });
  }

  // =========================================================================
  // 3. EVIDENCE FILES (Bukti awal packing penjual & penerimaan pembeli)
  // =========================================================================
  const evidenceToSeed = [
    // --- Skenario 1 (ORD-001 / CASE-DEMO-001) ---
    {
      id: "44444444-4444-4444-8444-000000000101",
      orderId: commerce.ord001.orderId,
      caseId: case1.id,
      uploadedById: sellerId,
      stage: "PACKING" as const,
      evidenceType: "WEIGHT_PHOTO" as const,
      storagePath: "evidence/ord-001/packing-weight-600g.jpg",
      mimeType: "image/jpeg",
      sizeBytes: 245_120,
      sha256: syntheticSha256("EV-001-PACK-1"),
      aiExtractedJson: {
        externalRefId: "EV-001-PACK-1",
        caption:
          "Timbangan paket menunjukkan 600 gram sebelum serah terima kurir.",
        sellerNotes:
          "TWS dan Powerbank sudah dicek lengkap dan dibungkus bubble wrap.",
        recordedWeightGrams: 600,
      },
      uploadedAt: new Date("2026-12-20T13:00:00Z"),
    },
    {
      id: "44444444-4444-4444-8444-000000000102",
      orderId: commerce.ord001.orderId,
      caseId: case1.id,
      uploadedById: buyerId,
      stage: "RECEIVING" as const,
      evidenceType: "PHOTO" as const,
      storagePath: "evidence/ord-001/buyer-unboxing-missing-pb.jpg",
      mimeType: "image/jpeg",
      sizeBytes: 312_480,
      sha256: syntheticSha256("EV-001-BUYER-1"),
      aiExtractedJson: {
        externalRefId: "EV-001-BUYER-1",
        caption:
          "Foto isi paket saat dibuka: hanya ada 1 kotak Earbuds Wireless Pro, tidak ada Powerbank.",
      },
      uploadedAt: new Date("2026-12-21T14:30:00Z"),
    },
    {
      id: "44444444-4444-4444-8444-000000000103",
      orderId: commerce.ord001.orderId,
      caseId: case1.id,
      uploadedById: buyerId,
      stage: "RECEIVING" as const,
      evidenceType: "SHIPPING_LABEL" as const,
      storagePath: "evidence/ord-001/buyer-label-jne.jpg",
      mimeType: "image/jpeg",
      sizeBytes: 198_300,
      sha256: syntheticSha256("EV-001-BUYER-2"),
      aiExtractedJson: {
        externalRefId: "EV-001-BUYER-2",
        caption:
          "Foto label resi JNE001DEMO pada paket yang diterima pembeli, lakban samping tampak pernah dibuka ulang.",
      },
      uploadedAt: new Date("2026-12-21T14:31:00Z"),
    },

    // --- Skenario 2 (ORD-002 / CASE-DEMO-002) ---
    {
      id: "44444444-4444-4444-8444-000000000201",
      orderId: commerce.ord002.orderId,
      caseId: case2.id,
      uploadedById: sellerId,
      stage: "PACKING" as const,
      evidenceType: "PHOTO" as const,
      storagePath: "evidence/ord-002/packing-box-sealed.jpg",
      mimeType: "image/jpeg",
      sizeBytes: 221_900,
      sha256: syntheticSha256("EV-002-PACK-1"),
      aiExtractedJson: {
        externalRefId: "EV-002-PACK-1",
        caption:
          "Dus sepatu sudah dilakban dan ditempel resi (isi sepatu tidak difoto sebelum ditutup).",
        sellerNotes: "Sepatu Sneakers sudah dikemas dalam dus original.",
        recordedWeightGrams: 600,
      },
      uploadedAt: new Date("2026-12-20T14:00:00Z"),
    },
    {
      id: "44444444-4444-4444-8444-000000000202",
      orderId: commerce.ord002.orderId,
      caseId: case2.id,
      uploadedById: buyerId,
      stage: "RECEIVING" as const,
      evidenceType: "PHOTO" as const,
      storagePath: "evidence/ord-002/buyer-wrong-shoe-red-40.jpg",
      mimeType: "image/jpeg",
      sizeBytes: 334_100,
      sha256: syntheticSha256("EV-002-BUYER-1"),
      aiExtractedJson: {
        externalRefId: "EV-002-BUYER-1",
        caption:
          "Foto jelas sepatu yang diterima: warna merah dengan tag ukuran EU 40 di lidah sepatu.",
      },
      uploadedAt: new Date("2026-12-21T15:30:00Z"),
    },
    {
      id: "44444444-4444-4444-8444-000000000203",
      orderId: commerce.ord002.orderId,
      caseId: case2.id,
      uploadedById: buyerId,
      stage: "RECEIVING" as const,
      evidenceType: "SHIPPING_LABEL" as const,
      storagePath: "evidence/ord-002/buyer-label-sicepat.jpg",
      mimeType: "image/jpeg",
      sizeBytes: 184_550,
      sha256: syntheticSha256("EV-002-BUYER-2"),
      aiExtractedJson: {
        externalRefId: "EV-002-BUYER-2",
        caption:
          "Foto label resi SCP002DEMO pada dus sepatu yang masih utuh dan rapi.",
      },
      uploadedAt: new Date("2026-12-21T15:31:00Z"),
    },

    // --- Skenario 3 (ORD-003 / CASE-DEMO-003) ---
    // Tanpa foto packing penjual; pembeli hanya unggah 1 foto gelap/buram
    {
      id: "44444444-4444-4444-8444-000000000301",
      orderId: commerce.ord003.orderId,
      caseId: case3.id,
      uploadedById: buyerId,
      stage: "RECEIVING" as const,
      evidenceType: "PHOTO" as const,
      storagePath: "evidence/ord-003/buyer-blurry-dark.jpg",
      mimeType: "image/jpeg",
      sizeBytes: 96_400,
      sha256: syntheticSha256("EV-003-BUYER-1"),
      aiExtractedJson: {
        externalRefId: "EV-003-BUYER-1",
        caption:
          "Foto sangat buram dan gelap, objek tidak terlihat jelas dan label resi tidak tampak.",
      },
      uploadedAt: new Date("2026-12-21T13:00:00Z"),
    },
  ];

  for (const ev of evidenceToSeed) {
    await db
      .insert(evidenceFiles)
      .values(ev)
      .onConflictDoUpdate({
        target: evidenceFiles.id,
        set: {
          orderId: ev.orderId,
          caseId: ev.caseId,
          uploadedById: ev.uploadedById,
          stage: ev.stage,
          evidenceType: ev.evidenceType,
          storagePath: ev.storagePath,
          mimeType: ev.mimeType,
          sizeBytes: ev.sizeBytes,
          sha256: ev.sha256,
          aiExtractedJson: ev.aiExtractedJson,
          uploadedAt: ev.uploadedAt,
        },
      });
  }

  console.log(
    `Berhasil seed ${caseItemsToSeed.length} case_items dan ${evidenceToSeed.length} metadata evidence_files.`
  );

  return [case1, case2, case3];
}
