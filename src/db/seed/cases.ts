import { and, inArray, notInArray } from "drizzle-orm";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import type * as schema from "../schema";
import {
  agentRuns,
  auditLogs,
  caseDecisions,
  caseItems,
  cases,
  evidenceFiles,
  evidenceRequests,
  notifications,
} from "../schema";
import type { SeededCommerceIds } from "./commerce";
import type { GeneratedEvidenceAsset } from "./evidence-images";

type SeedDb = PostgresJsDatabase<typeof schema>;

const SEEDED_CASE_CODES = [
  "CASE-DEMO-001",
  "CASE-DEMO-002",
  "CASE-DEMO-003",
] as const;

export async function seedCases(
  db: SeedDb,
  params: {
    buyerId: string;
    sellerId: string;
    commerce: SeededCommerceIds;
    assets: Record<string, GeneratedEvidenceAsset>;
  }
) {
  const { buyerId, sellerId, commerce, assets } = params;

  // =========================================================================
  // 0. FULL DEMO RESET: Bersihkan keputusan final, run agen, permintaan bukti,
  //    notifikasi, audit log, dan kasus tambahan yang dibuat selama gladi demo
  //    pada ORD-001..ORD-005 agar data demo 100% siap dipakai ulang berkali-kali!
  // =========================================================================
  const existingDemoOrderCases = await db
    .select({ id: cases.id, caseCode: cases.caseCode })
    .from(cases)
    .where(inArray(cases.orderId, commerce.allOrderIds));

  const existingCaseIds = existingDemoOrderCases.map((c) => c.id);

  if (existingCaseIds.length > 0) {
    // Urutan penghapusan mematuhi FK: case_decisions harus dihapus sebelum agent_runs (case_files)
    await db
      .delete(caseDecisions)
      .where(inArray(caseDecisions.caseId, existingCaseIds));
    await db
      .delete(agentRuns)
      .where(inArray(agentRuns.caseId, existingCaseIds));
    await db
      .delete(evidenceRequests)
      .where(inArray(evidenceRequests.caseId, existingCaseIds));
    await db
      .delete(notifications)
      .where(inArray(notifications.caseId, existingCaseIds));
    await db
      .delete(auditLogs)
      .where(inArray(auditLogs.caseId, existingCaseIds));

    // Hapus kasus baru non-seed (misal yang dibuka saat demo pada ORD-004 / ORD-005)
    await db
      .delete(cases)
      .where(
        and(
          inArray(cases.orderId, commerce.allOrderIds),
          notInArray(cases.caseCode, [...SEEDED_CASE_CODES])
        )
      );
  }

  // =========================================================================
  // 1. CASES (3 Skenario Demo Utama — direset bersih ke status OPEN)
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

  console.log("\nBerhasil reset & seed 3 kasus sengketa demo (cases):");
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
  // 3. EVIDENCE FILES (Mengacu pada foto sintetis di Supabase Storage + caption netral)
  // =========================================================================
  const ev1Pack = assets["EV-001-PACK-1"];
  const ev1Buy1 = assets["EV-001-BUYER-1"];
  const ev1Buy2 = assets["EV-001-BUYER-2"];
  const ev2Pack = assets["EV-002-PACK-1"];
  const ev2Buy1 = assets["EV-002-BUYER-1"];
  const ev2Buy2 = assets["EV-002-BUYER-2"];
  const ev3Buy1 = assets["EV-003-BUYER-1"];
  const ev4Pack = assets["EV-004-PACK-1"];

  const evidenceToSeed = [
    // --- Skenario 1 (ORD-001 / CASE-DEMO-001) ---
    {
      id: "44444444-4444-4444-8444-000000000101",
      orderId: commerce.ord001.orderId,
      caseId: case1.id,
      uploadedById: sellerId,
      stage: "PACKING" as const,
      evidenceType: "WEIGHT_PHOTO" as const,
      storagePath: ev1Pack.storagePath,
      mimeType: ev1Pack.mimeType,
      sizeBytes: ev1Pack.sizeBytes,
      sha256: ev1Pack.sha256,
      aiExtractedJson: {
        externalRefId: "EV-001-PACK-1",
        isSynthetic: true,
        caption: "Foto paket di atas timbangan digital sebelum diserahkan ke kurir.",
        sellerNotes: "Pesanan sudah dikemas dan ditimbang sebelum pickup kurir.",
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
      storagePath: ev1Buy1.storagePath,
      mimeType: ev1Buy1.mimeType,
      sizeBytes: ev1Buy1.sizeBytes,
      sha256: ev1Buy1.sha256,
      aiExtractedJson: {
        externalRefId: "EV-001-BUYER-1",
        isSynthetic: true,
        caption: "Foto kondisi isi dus saat baru dibuka di rumah.",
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
      storagePath: ev1Buy2.storagePath,
      mimeType: ev1Buy2.mimeType,
      sizeBytes: ev1Buy2.sizeBytes,
      sha256: ev1Buy2.sha256,
      aiExtractedJson: {
        externalRefId: "EV-001-BUYER-2",
        isSynthetic: true,
        caption: "Foto stiker resi dan bagian lakban paket.",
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
      storagePath: ev2Pack.storagePath,
      mimeType: ev2Pack.mimeType,
      sizeBytes: ev2Pack.sizeBytes,
      sha256: ev2Pack.sha256,
      aiExtractedJson: {
        externalRefId: "EV-002-PACK-1",
        isSynthetic: true,
        caption: "Foto paket dus sepatu siap dikirim ke kurir.",
        sellerNotes: "Sepatu sudah dikemas dalam dus.",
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
      storagePath: ev2Buy1.storagePath,
      mimeType: ev2Buy1.mimeType,
      sizeBytes: ev2Buy1.sizeBytes,
      sha256: ev2Buy1.sha256,
      aiExtractedJson: {
        externalRefId: "EV-002-BUYER-1",
        isSynthetic: true,
        caption: "Foto sepatu dan tag ukuran di lidah sepatu yang saya terima.",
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
      storagePath: ev2Buy2.storagePath,
      mimeType: ev2Buy2.mimeType,
      sizeBytes: ev2Buy2.sizeBytes,
      sha256: ev2Buy2.sha256,
      aiExtractedJson: {
        externalRefId: "EV-002-BUYER-2",
        isSynthetic: true,
        caption: "Foto label pengiriman pada bagian luar dus.",
      },
      uploadedAt: new Date("2026-12-21T15:31:00Z"),
    },

    // --- Skenario 3 (ORD-003 / CASE-DEMO-003) ---
    {
      id: "44444444-4444-4444-8444-000000000301",
      orderId: commerce.ord003.orderId,
      caseId: case3.id,
      uploadedById: buyerId,
      stage: "RECEIVING" as const,
      evidenceType: "PHOTO" as const,
      storagePath: ev3Buy1.storagePath,
      mimeType: ev3Buy1.mimeType,
      sizeBytes: ev3Buy1.sizeBytes,
      sha256: ev3Buy1.sha256,
      aiExtractedJson: {
        externalRefId: "EV-003-BUYER-1",
        isSynthetic: true,
        caption: "Foto barang yang sampai.",
      },
      uploadedAt: new Date("2026-12-21T13:00:00Z"),
    },

    // --- Pesanan Bebas Kasus ORD-004 (Bukti Packing Awal Penjual) ---
    {
      id: "44444444-4444-4444-8444-000000000401",
      orderId: commerce.ord004.orderId,
      caseId: null,
      uploadedById: sellerId,
      stage: "PACKING" as const,
      evidenceType: "WEIGHT_PHOTO" as const,
      storagePath: ev4Pack.storagePath,
      mimeType: ev4Pack.mimeType,
      sizeBytes: ev4Pack.sizeBytes,
      sha256: ev4Pack.sha256,
      aiExtractedJson: {
        externalRefId: "EV-004-PACK-1",
        isSynthetic: true,
        caption: "Foto timbangan paket keyboard sebelum diserahkan ke kurir.",
        sellerNotes: "Unit keyboard K68 sudah ditimbang sebelum pickup.",
        recordedWeightGrams: 750,
      },
      uploadedAt: new Date("2026-12-22T13:30:00Z"),
    },
  ];

  // Hapus evidence_files tambahan yang diunggah saat gladi demo pada ORD-001..005
  const seededEvidenceIds = evidenceToSeed.map((e) => e.id);
  await db
    .delete(evidenceFiles)
    .where(
      and(
        inArray(evidenceFiles.orderId, commerce.allOrderIds),
        notInArray(evidenceFiles.id, seededEvidenceIds)
      )
    );

  for (const ev of evidenceToSeed) {
    await db
      .insert(evidenceFiles)
      .values(ev)
      .onConflictDoUpdate({
        target: evidenceFiles.id,
        set: {
          orderId: ev.orderId,
          caseId: ev.caseId,
          requestId: null,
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
    `Berhasil seed ${caseItemsToSeed.length} case_items dan ${evidenceToSeed.length} evidence_files berfoto sintetis.`
  );

  return [case1, case2, case3];
}
