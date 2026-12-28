import { z } from "zod";
import { DisputeCategorySchema } from "../guardrails";
import type { AgentDataProvider, DisputeCategory, ShipmentCheckpoint } from "../types";

/**
 * 5 Tool Data/Lookup (non-LLM) untuk AI Agent Nengahin.
 *
 * Setiap tool menerima `AgentDataProvider` (dependency injection) sehingga
 * logika tool tidak terikat langsung pada mock data maupun Drizzle ORM.
 */

const WEIGHT_ANOMALY_THRESHOLD_GRAMS = 20;

export const OrderIdInputSchema = z.object({
  orderId: z.string().min(1),
});

export const SearchPolicyInputSchema = z.object({
  query: z.string().trim().min(2),
  category: DisputeCategorySchema.optional(),
});

/** 1. Ambil detail pesanan dari database / provider. */
export async function queryOrderDb(
  provider: AgentDataProvider,
  input: { orderId: string }
) {
  const { orderId } = OrderIdInputSchema.parse(input);
  const order = await provider.getOrder(orderId);

  if (!order) {
    return {
      found: false as const,
      order: null,
      message: `Order ${orderId} tidak ditemukan.`,
    };
  }

  return { found: true as const, order };
}

/** 2. Ambil snapshot listing seluruh item pada pesanan. */
export async function getListingSnapshot(
  provider: AgentDataProvider,
  input: { orderId: string }
) {
  const { orderId } = OrderIdInputSchema.parse(input);
  const snapshots = await provider.getListingSnapshots(orderId);

  if (snapshots.length === 0) {
    return {
      found: false as const,
      snapshots: [],
      message: `Snapshot listing untuk order ${orderId} tidak ditemukan.`,
    };
  }

  return { found: true as const, snapshots };
}

/** 3. Ambil bukti pengepakan penjual beserta ringkasan kelengkapan visual. */
export async function getPackingEvidence(
  provider: AgentDataProvider,
  input: { orderId: string }
) {
  const { orderId } = OrderIdInputSchema.parse(input);
  const evidence = await provider.getPackingEvidence(orderId);

  if (!evidence) {
    return {
      found: false as const,
      evidence: null,
      hasVisualEvidence: false,
      message: `Bukti pengepakan untuk order ${orderId} belum tersedia.`,
    };
  }

  const hasVisualEvidence = evidence.attachments.some(
    (att) =>
      att.mediaType === "PHOTO" ||
      att.mediaType === "VIDEO" ||
      att.mediaType === "WEIGHT_PHOTO" ||
      att.mediaType === "SHIPPING_LABEL"
  );

  return {
    found: true as const,
    evidence,
    hasVisualEvidence,
  };
}

/**
 * 4. Lacak pengiriman & deteksi anomali selisih berat antar checkpoint
 * secara deterministik (bukan menebak pakai LLM).
 */
export async function trackShipmentApi(
  provider: AgentDataProvider,
  input: { orderId: string }
) {
  const { orderId } = OrderIdInputSchema.parse(input);
  const tracking = await provider.getShipmentTracking(orderId);

  if (!tracking) {
    return {
      found: false as const,
      tracking: null,
      weightDropDetected: false,
      weightDropGrams: 0,
      anomalyCheckpoint: null as ShipmentCheckpoint | null,
      message: `Data pengiriman untuk order ${orderId} tidak ditemukan.`,
    };
  }

  const initialWeight =
    tracking.initialWeightGrams ??
    tracking.checkpoints.find((c) => c.measuredWeightGrams !== undefined)
      ?.measuredWeightGrams;

  let anomalyCheckpoint: ShipmentCheckpoint | null = null;
  let maxDropGrams = 0;

  if (initialWeight !== undefined) {
    for (const checkpoint of tracking.checkpoints) {
      if (checkpoint.measuredWeightGrams === undefined) continue;
      const drop = initialWeight - checkpoint.measuredWeightGrams;
      if (drop >= WEIGHT_ANOMALY_THRESHOLD_GRAMS && drop > maxDropGrams) {
        maxDropGrams = drop;
        anomalyCheckpoint = checkpoint;
      }
    }
  }

  const endDrop =
    initialWeight !== undefined && tracking.deliveredWeightGrams !== undefined
      ? initialWeight - tracking.deliveredWeightGrams
      : 0;
  const weightDropGrams = Math.max(maxDropGrams, endDrop);
  const weightDropDetected = weightDropGrams >= WEIGHT_ANOMALY_THRESHOLD_GRAMS;

  return {
    found: true as const,
    tracking,
    weightDropDetected,
    weightDropGrams: Math.max(0, weightDropGrams),
    anomalyCheckpoint,
  };
}

/** 5. Cari kebijakan retur yang relevan (RAG / keyword search). */
export async function checkReturnPolicyRag(
  provider: AgentDataProvider,
  input: { query: string; category?: DisputeCategory }
) {
  const { query, category } = SearchPolicyInputSchema.parse(input);
  const policies = await provider.searchReturnPolicy(query, category);

  return {
    count: policies.length,
    policies,
  };
}
