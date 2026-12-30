import { config as loadEnv } from "dotenv";

// Muat .env.local terlebih dahulu SEBELUM dynamic import db/agent
loadEnv({ path: ".env.local" });
loadEnv();

import type {
  AgentDataProvider,
  CaseFileOutput,
  ComplaintInput,
  InvestigateCaseResult,
} from "../src/lib/agent";

interface DemoScenario {
  id: number;
  name: string;
  input: ComplaintInput;
  validate: (result: InvestigateCaseResult) => string[];
}

const SCENARIOS: DemoScenario[] = [
  {
    id: 1,
    name: "Skenario 1 — Barang hilang di pengiriman (selisih berat di hub kurir)",
    input: {
      caseId: "CASE-DEMO-001",
      orderId: "ORD-001",
      buyerId: "buyer-demo-1",
      sellerId: "seller-demo-1",
      categoryHint: "MISSING_ITEM",
      complaintText:
        "Saya memesan 2 barang yaitu Earbuds Wireless Pro dan Powerbank 10000mAh. Saat paket dibuka hanya ada Earbuds Wireless Pro, sedangkan Powerbank 10000mAh tidak ada di dalam dus dan paket terasa sangat ringan.",
      initialEvidence: [
        {
          id: "EV-001-BUYER-1",
          stage: "RECEIVING",
          mediaType: "PHOTO",
          storagePath: "evidence/ord-001/buyer-unboxing-missing-pb.jpg",
          mimeType: "image/jpeg",
          caption:
            "Foto isi paket saat dibuka: hanya ada 1 kotak Earbuds Wireless Pro, tidak ada Powerbank.",
          uploadedBy: "BUYER",
          uploadedAt: "2026-12-21T14:30:00Z",
        },
        {
          id: "EV-001-BUYER-2",
          stage: "RECEIVING",
          mediaType: "SHIPPING_LABEL",
          storagePath: "evidence/ord-001/buyer-label-jne.jpg",
          mimeType: "image/jpeg",
          caption:
            "Foto label resi JNE001DEMO pada paket yang diterima pembeli, lakban samping tampak pernah dibuka ulang.",
          uploadedBy: "BUYER",
          uploadedAt: "2026-12-21T14:31:00Z",
        },
      ],
      createdAt: "2026-12-21T14:35:00Z",
    },
    validate: ({ caseFile, replanned, auditLogs, stepsExecuted }) => {
      const errors: string[] = [];
      if (caseFile.status !== "READY_FOR_REVIEW") {
        errors.push(`Expected status READY_FOR_REVIEW, got ${caseFile.status}`);
      }
      if (caseFile.suspectedFaultPoint !== "COURIER_TRANSIT") {
        errors.push(
          `Expected suspectedFaultPoint COURIER_TRANSIT, got ${caseFile.suspectedFaultPoint}`
        );
      }
      if (caseFile.recommendedAction !== "COURIER_CLAIM_AND_REFUND") {
        errors.push(
          `Expected recommendedAction COURIER_CLAIM_AND_REFUND, got ${caseFile.recommendedAction}`
        );
      }
      if (!replanned) {
        errors.push("Expected adaptive replanning (replanned=true) due to weight contradiction.");
      }
      if (stepsExecuted > 8) {
        errors.push(`Expected stepsExecuted <= 8, got ${stepsExecuted}`);
      }
      if (!auditLogs.some((log) => log.eventType === "REPLAN")) {
        errors.push("Expected at least one REPLAN event in auditLogs.");
      }
      return errors;
    },
  },
  {
    id: 2,
    name: "Skenario 2 — Salah kirim oleh penjual (warna & ukuran tidak cocok)",
    input: {
      caseId: "CASE-DEMO-002",
      orderId: "ORD-002",
      buyerId: "buyer-demo-2",
      sellerId: "seller-demo-2",
      categoryHint: "WRONG_ITEM",
      complaintText:
        "Saya memesan Sepatu Sneakers warna hitam ukuran 42 sesuai listing, tetapi yang datang di dalam dus adalah Sepatu Sneakers warna merah ukuran 40. Paket tersegel rapi saat diterima.",
      initialEvidence: [
        {
          id: "EV-002-BUYER-1",
          stage: "RECEIVING",
          mediaType: "PHOTO",
          storagePath: "evidence/ord-002/buyer-wrong-shoe-red-40.jpg",
          mimeType: "image/jpeg",
          caption:
            "Foto jelas sepatu yang diterima: warna merah dengan tag ukuran EU 40 di lidah sepatu.",
          uploadedBy: "BUYER",
          uploadedAt: "2026-12-21T15:30:00Z",
        },
        {
          id: "EV-002-BUYER-2",
          stage: "RECEIVING",
          mediaType: "SHIPPING_LABEL",
          storagePath: "evidence/ord-002/buyer-label-sicepat.jpg",
          mimeType: "image/jpeg",
          caption:
            "Foto label resi SCP002DEMO pada dus sepatu yang masih utuh dan rapi.",
          uploadedBy: "BUYER",
          uploadedAt: "2026-12-21T15:31:00Z",
        },
      ],
      createdAt: "2026-12-21T15:35:00Z",
    },
    validate: ({ caseFile, stepsExecuted }) => {
      const errors: string[] = [];
      if (caseFile.status !== "READY_FOR_REVIEW") {
        errors.push(`Expected status READY_FOR_REVIEW, got ${caseFile.status}`);
      }
      if (caseFile.suspectedFaultPoint !== "SELLER_PACKING") {
        errors.push(
          `Expected suspectedFaultPoint SELLER_PACKING, got ${caseFile.suspectedFaultPoint}`
        );
      }
      if (
        caseFile.recommendedAction !== "RETURN_AND_REFUND" &&
        caseFile.recommendedAction !== "REFUND_BUYER"
      ) {
        errors.push(
          `Expected recommendedAction RETURN_AND_REFUND or REFUND_BUYER, got ${caseFile.recommendedAction}`
        );
      }
      if (stepsExecuted > 8) {
        errors.push(`Expected stepsExecuted <= 8, got ${stepsExecuted}`);
      }
      return errors;
    },
  },
  {
    id: 3,
    name: "Skenario 3 — Bukti tidak cukup (foto buram & tanpa bukti packing)",
    input: {
      caseId: "CASE-DEMO-003",
      orderId: "ORD-003",
      buyerId: "buyer-demo-3",
      sellerId: "seller-demo-3",
      categoryHint: "NOT_AS_DESCRIBED",
      complaintText:
        "Bola basket yang saya terima sepertinya tidak sesuai pesanan dan kelihatan aneh, tolong langsung refund.",
      initialEvidence: [
        {
          id: "EV-003-BUYER-1",
          stage: "RECEIVING",
          mediaType: "PHOTO",
          storagePath: "evidence/ord-003/buyer-blurry-dark.jpg",
          mimeType: "image/jpeg",
          caption:
            "Foto sangat buram dan gelap, objek tidak terlihat jelas dan label resi tidak tampak.",
          uploadedBy: "BUYER",
          uploadedAt: "2026-12-21T13:00:00Z",
        },
      ],
      createdAt: "2026-12-21T13:05:00Z",
    },
    validate: ({ caseFile, replanned, auditLogs, stepsExecuted }) => {
      const errors: string[] = [];
      if (caseFile.status !== "BELUM_BISA_DIPASTIKAN") {
        errors.push(
          `Expected status BELUM_BISA_DIPASTIKAN, got ${caseFile.status}`
        );
      }
      if (caseFile.suspectedFaultPoint !== "UNDETERMINED") {
        errors.push(
          `Expected suspectedFaultPoint UNDETERMINED, got ${caseFile.suspectedFaultPoint}`
        );
      }
      if (caseFile.recommendedAction !== "REQUEST_MORE_EVIDENCE") {
        errors.push(
          `Expected recommendedAction REQUEST_MORE_EVIDENCE, got ${caseFile.recommendedAction}`
        );
      }
      if (caseFile.requestedEvidence.length === 0) {
        errors.push("Expected requestedEvidence.length >= 1.");
      }
      if (!replanned) {
        errors.push("Expected replanned=true for insufficient evidence scenario.");
      }
      if (
        !auditLogs.some(
          (log) =>
            log.eventType === "TOOL_CALL" && log.toolName === "request_evidence"
        )
      ) {
        errors.push("Expected tool request_evidence to be called in auditLogs.");
      }
      if (stepsExecuted > 8) {
        errors.push(`Expected stepsExecuted <= 8, got ${stepsExecuted}`);
      }
      return errors;
    },
  },
];

function printCaseSummary(caseFile: CaseFileOutput, result: InvestigateCaseResult) {
  console.log(`  Status             : ${caseFile.status}`);
  console.log(`  Kategori           : ${caseFile.disputeCategory}`);
  console.log(`  Dugaan Titik Salah : ${caseFile.suspectedFaultPoint}`);
  console.log(`  Keyakinan          : ${(caseFile.confidenceScore * 100).toFixed(0)}%`);
  console.log(`  Rekomendasi        : ${caseFile.recommendedAction}`);
  console.log(
    `  Langkah / Replan   : ${result.stepsExecuted} langkah | replanned=${result.replanned} | ${result.totalDurationMs} ms`
  );
  console.log(`  Log Audit          : ${result.auditLogs.length} entri`);
  console.log(`  Ringkasan          : ${caseFile.summary}`);
  if (caseFile.requestedEvidence.length > 0) {
    console.log("  Permintaan Bukti   :");
    for (const req of caseFile.requestedEvidence) {
      console.log(
        `    - [${req.targetParty} | ${req.requestedType}] ${req.instruction}`
      );
    }
  }
}

async function main() {
  if (!process.env.LLM_API_KEY?.trim()) {
    console.error(
      "ERROR: LLM_API_KEY belum diatur di .env.local. Isi API key Gemini terlebih dahulu untuk menjalankan smoke test."
    );
    process.exit(1);
  }

  const useDb = process.argv.includes("--db");
  const numericArg = process.argv
    .slice(2)
    .find((a) => !a.startsWith("--"));
  const selectedId = numericArg ? Number.parseInt(numericArg, 10) : null;
  const targets =
    selectedId && Number.isFinite(selectedId)
      ? SCENARIOS.filter((s) => s.id === selectedId)
      : SCENARIOS;

  if (targets.length === 0) {
    console.error("Skenario tidak ditemukan. Gunakan argumen 1, 2, atau 3 (opsional: --db).");
    process.exit(1);
  }

  const { investigateCase } = await import("../src/lib/agent/loop");
  const { MockAgentDataProvider } = await import(
    "../src/lib/agent/mock-provider"
  );
  const DrizzleAgentDataProvider = useDb
    ? (await import("../src/lib/agent/drizzle-provider"))
        .DrizzleAgentDataProvider
    : null;

  console.log(
    `Mode Data Provider: ${useDb ? "DrizzleAgentDataProvider (Supabase PostgreSQL)" : "MockAgentDataProvider (In-Memory)"}`
  );

  let failedCount = 0;

  for (const scenario of targets) {
    console.log("\n============================================================");
    console.log(scenario.name);
    console.log("============================================================");

    const provider: AgentDataProvider =
      useDb && DrizzleAgentDataProvider
        ? new DrizzleAgentDataProvider()
        : new MockAgentDataProvider();

    let scenarioInput = scenario.input;
    if (useDb) {
      // Pada mode --db, baca bukti RECEIVING (foto di Supabase Storage + caption netral) dari PostgreSQL!
      const { db } = await import("../src/db");
      const { cases, evidenceFiles, orders } = await import("../src/db/schema");
      const { and, asc, eq, ne, or } = await import("drizzle-orm");

      const [row] = await db
        .select({ c: cases, o: orders })
        .from(cases)
        .innerJoin(orders, eq(cases.orderId, orders.id))
        .where(eq(cases.caseCode, scenario.input.caseId))
        .limit(1);

      if (row) {
        const evRows = await db
          .select()
          .from(evidenceFiles)
          .where(
            and(
              or(
                eq(evidenceFiles.caseId, row.c.id),
                eq(evidenceFiles.orderId, row.o.id)
              ),
              ne(evidenceFiles.stage, "PACKING")
            )
          )
          .orderBy(asc(evidenceFiles.uploadedAt));

        scenarioInput = {
          caseId: row.c.id,
          orderId: row.o.orderCode,
          buyerId: row.o.buyerId,
          sellerId: row.o.sellerId,
          categoryHint: scenario.input.categoryHint,
          complaintText: row.c.complaintSummary,
          initialEvidence: evRows.map((ev) => {
            const meta = (ev.aiExtractedJson ?? {}) as Record<string, unknown>;
            return {
              id: ev.id,
              stage: ev.stage,
              mediaType: ev.evidenceType,
              storagePath: ev.storagePath,
              mimeType: ev.mimeType,
              fileSizeBytes: ev.sizeBytes,
              caption:
                typeof meta.caption === "string" ? meta.caption : undefined,
              uploadedBy: "BUYER" as const,
              uploadedAt: ev.uploadedAt.toISOString(),
            };
          }),
          createdAt: row.c.createdAt.toISOString(),
        };
      }
    }

    try {
      const result = await investigateCase(scenarioInput, provider);
      printCaseSummary(result.caseFile, result);

      const errors = scenario.validate(result);
      if (errors.length === 0) {
        console.log("  HASIL              : PASS");
      } else {
        failedCount += 1;
        console.error("  HASIL              : FAIL");
        for (const err of errors) {
          console.error(`    - ${err}`);
        }
      }
    } catch (error) {
      failedCount += 1;
      console.error("  HASIL              : ERROR");
      console.error(
        `    - ${error instanceof Error ? error.message : String(error)}`
      );
    }
  }

  console.log("\n============================================================");
  console.log(
    `Ringkasan Smoke Test: ${targets.length - failedCount}/${targets.length} skenario LULUS`
  );
  console.log("============================================================");

  if (failedCount > 0) {
    process.exit(1);
  }
  process.exit(0);
}

main();
