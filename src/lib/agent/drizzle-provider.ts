import { and, asc, eq } from "drizzle-orm";
import { db } from "@/db";
import {
  agentTraces,
  auditLogs,
  cases,
  evidenceFiles,
  orderItems,
  shipmentCheckpoints,
  shipments,
} from "@/db/schema";
import {
  findOrderByIdOrCode,
  isUuid,
  loadUsersByIds,
} from "@/lib/case-access";
import { EVIDENCE_BUCKET, supabaseAdmin } from "@/lib/supabase";
import { searchPoliciesFromDb } from "./rag";
import type {
  AgentDataProvider,
  AuditLogEntry,
  DisputeCategory,
  EvidenceAttachment,
  ListingSnapshot,
  OrderRecord,
  PackingEvidence,
  PartyRole,
  ReturnPolicyChunk,
  ShipmentTracking,
} from "./types";

export interface DrizzleAgentDataProviderOptions {
  /** UUID baris `cases.id` untuk relasi FK pada `audit_logs`. */
  caseUuid?: string | null;
  /** UUID baris `agent_runs.id` aktif agar jejak tiap langkah tersimpan ke `agent_traces`. */
  runId?: string | null;
}

interface BufferedStep {
  toolName: string;
  input: Record<string, unknown>;
  output?: Record<string, unknown>;
  reasoning?: string;
  modelUsed?: string;
  latencyMs?: number;
}

function inferMimeFromPath(storagePath: string): string {
  const lower = storagePath.toLowerCase();
  if (lower.endsWith(".png")) return "image/png";
  if (lower.endsWith(".webp")) return "image/webp";
  if (lower.endsWith(".mp4")) return "video/mp4";
  if (lower.endsWith(".webm")) return "video/webm";
  if (lower.endsWith(".pdf")) return "application/pdf";
  return "image/jpeg";
}

export class DrizzleAgentDataProvider implements AgentDataProvider {
  private resolvedCaseUuid: string | null | undefined;
  private readonly runId: string | null;
  private readonly stepBuffer = new Map<number, BufferedStep>();
  private readonly retrievedPolicies = new Map<string, ReturnPolicyChunk>();

  constructor(options: DrizzleAgentDataProviderOptions = {}) {
    this.resolvedCaseUuid = options.caseUuid;
    this.runId = options.runId ?? null;
  }

  public getRetrievedPolicies(): ReturnPolicyChunk[] {
    return [...this.retrievedPolicies.values()];
  }

  private async resolveCaseUuid(caseIdOrCode: string): Promise<string | null> {
    if (this.resolvedCaseUuid !== undefined) {
      return this.resolvedCaseUuid;
    }

    const trimmed = caseIdOrCode.trim();
    const [found] = await db
      .select({ id: cases.id })
      .from(cases)
      .where(
        isUuid(trimmed) ? eq(cases.id, trimmed) : eq(cases.caseCode, trimmed)
      )
      .limit(1);

    this.resolvedCaseUuid = found?.id ?? null;
    return this.resolvedCaseUuid;
  }

  async getOrder(orderId: string): Promise<OrderRecord | null> {
    const order = await findOrderByIdOrCode(orderId);
    if (!order) {
      return null;
    }

    const items = await db
      .select()
      .from(orderItems)
      .where(eq(orderItems.orderId, order.id));

    const mappedItems = items.map((item) => {
      const snap = item.listingSnapshot as Record<string, unknown> | null;
      const sku =
        typeof snap?.sku === "string" && snap.sku.trim()
          ? snap.sku.trim()
          : item.id;

      return {
        sku,
        name: item.productName,
        quantity: item.qty,
        unitPrice: item.unitPrice,
        expectedWeightGrams: item.unitWeightGrams,
      };
    });

    const totalExpectedWeightGrams = mappedItems.reduce(
      (sum, it) => sum + it.expectedWeightGrams * it.quantity,
      0
    );

    return {
      orderId: order.orderCode,
      buyerId: order.buyerId,
      sellerId: order.sellerId,
      items: mappedItems,
      totalAmount: order.totalAmount,
      totalExpectedWeightGrams,
      status: order.status,
      orderedAt: order.createdAt.toISOString(),
    };
  }

  async getListingSnapshots(orderId: string): Promise<ListingSnapshot[]> {
    const order = await findOrderByIdOrCode(orderId);
    if (!order) {
      return [];
    }

    const items = await db
      .select()
      .from(orderItems)
      .where(eq(orderItems.orderId, order.id));

    return items.map((item) => {
      const snap = (item.listingSnapshot ?? {}) as Record<string, unknown>;
      const rawAttrs =
        snap.attributes && typeof snap.attributes === "object"
          ? (snap.attributes as Record<string, unknown>)
          : {};

      const attributes: Record<string, string> = {};
      for (const [k, v] of Object.entries(rawAttrs)) {
        if (v !== null && v !== undefined) {
          attributes[k] = String(v);
        }
      }
      if (item.variant && !attributes.varian) {
        attributes.varian = item.variant;
      }

      const imageUrls = Array.isArray(snap.imageUrls)
        ? snap.imageUrls.map((u) => String(u))
        : [];

      return {
        listingId:
          typeof snap.listingId === "string" && snap.listingId
            ? snap.listingId
            : item.id,
        title:
          typeof snap.title === "string" && snap.title
            ? snap.title
            : item.productName,
        description:
          typeof snap.description === "string" && snap.description
            ? snap.description
            : item.variant
              ? `${item.productName} (${item.variant})`
              : item.productName,
        attributes,
        imageUrls,
        capturedAt:
          typeof snap.capturedAt === "string" && snap.capturedAt
            ? snap.capturedAt
            : order.createdAt.toISOString(),
      };
    });
  }

  async getPackingEvidence(orderId: string): Promise<PackingEvidence | null> {
    const order = await findOrderByIdOrCode(orderId);
    if (!order) {
      return null;
    }

    // Hanya terima bukti tahap PACKING yang diunggah oleh penjual resmi pesanan ini (defense-in-depth)
    const [packingFiles, outboundRows] = await Promise.all([
      db
        .select()
        .from(evidenceFiles)
        .where(
          and(
            eq(evidenceFiles.orderId, order.id),
            eq(evidenceFiles.stage, "PACKING"),
            eq(evidenceFiles.uploadedById, order.sellerId)
          )
        )
        .orderBy(asc(evidenceFiles.uploadedAt)),
      db
        .select()
        .from(shipments)
        .where(
          and(
            eq(shipments.orderId, order.id),
            eq(shipments.direction, "OUTBOUND")
          )
        )
        .limit(1),
    ]);

    const outbound = outboundRows[0] ?? null;
    if (packingFiles.length === 0 && !outbound) {
      return null;
    }

    const userMap = await loadUsersByIds(
      packingFiles.map((f) => f.uploadedById)
    );

    let sellerNotes: string | undefined;
    let recordedWeightGrams: number | undefined;

    const attachments: EvidenceAttachment[] = packingFiles.map((ev) => {
      const meta = (ev.aiExtractedJson ?? {}) as Record<string, unknown>;
      if (!sellerNotes && typeof meta.sellerNotes === "string") {
        sellerNotes = meta.sellerNotes;
      }
      if (
        recordedWeightGrams === undefined &&
        typeof meta.recordedWeightGrams === "number"
      ) {
        recordedWeightGrams = meta.recordedWeightGrams;
      }

      const uploaderRole: PartyRole =
        userMap.get(ev.uploadedById)?.role ?? "SELLER";

      return {
        id: ev.id,
        stage: ev.stage,
        mediaType: ev.evidenceType,
        storagePath: ev.storagePath,
        mimeType: ev.mimeType,
        fileSizeBytes: ev.sizeBytes,
        caption: typeof meta.caption === "string" ? meta.caption : undefined,
        uploadedBy: uploaderRole,
        uploadedAt: ev.uploadedAt.toISOString(),
      };
    });

    if (
      recordedWeightGrams === undefined &&
      outbound?.packedWeightGrams !== null &&
      outbound?.packedWeightGrams !== undefined
    ) {
      recordedWeightGrams = outbound.packedWeightGrams;
    }

    const packedAtDate =
      packingFiles[0]?.uploadedAt ?? outbound?.shippedAt ?? order.createdAt;

    return {
      orderId: order.orderCode,
      sellerNotes,
      recordedWeightGrams,
      attachments,
      packedAt: packedAtDate.toISOString(),
    };
  }

  async getShipmentTracking(orderId: string): Promise<ShipmentTracking | null> {
    const order = await findOrderByIdOrCode(orderId);
    if (!order) {
      return null;
    }

    const [shipment] = await db
      .select()
      .from(shipments)
      .where(
        and(
          eq(shipments.orderId, order.id),
          eq(shipments.direction, "OUTBOUND")
        )
      )
      .limit(1);

    if (!shipment) {
      return null;
    }

    const checkpointRows = await db
      .select()
      .from(shipmentCheckpoints)
      .where(eq(shipmentCheckpoints.shipmentId, shipment.id))
      .orderBy(asc(shipmentCheckpoints.recordedAt));

    const firstWeight = checkpointRows.find(
      (cp) => cp.weightGrams !== null
    )?.weightGrams;
    const lastWeight = [...checkpointRows]
      .reverse()
      .find((cp) => cp.weightGrams !== null)?.weightGrams;

    return {
      orderId: order.orderCode,
      courierName: shipment.courierName,
      trackingNumber: shipment.trackingNumber ?? "BELUM-TERBIT",
      initialWeightGrams:
        shipment.packedWeightGrams ?? firstWeight ?? undefined,
      deliveredWeightGrams: lastWeight ?? undefined,
      checkpoints: checkpointRows.map((cp) => ({
        timestamp: cp.recordedAt.toISOString(),
        location: cp.hubName,
        status: cp.status,
        description: `Status ${cp.status} tercatat di ${cp.hubName}.`,
        measuredWeightGrams: cp.weightGrams ?? undefined,
      })),
    };
  }

  async searchReturnPolicy(
    query: string,
    category?: DisputeCategory
  ): Promise<ReturnPolicyChunk[]> {
    const policies = await searchPoliciesFromDb(query, category);
    for (const p of policies) {
      this.retrievedPolicies.set(p.id, p);
    }
    return policies;
  }

  async appendAuditLog(entry: AuditLogEntry): Promise<void> {
    const caseUuid = await this.resolveCaseUuid(entry.caseId);
    const actionLabel = entry.toolName
      ? `AGENT_${entry.eventType}:${entry.toolName}`
      : `AGENT_${entry.eventType}`;

    await db.insert(auditLogs).values({
      caseId: caseUuid,
      actorType: "AGENT",
      actorId: null,
      action: actionLabel,
      detailsJson: {
        step: entry.step,
        eventType: entry.eventType,
        toolName: entry.toolName ?? null,
        input: entry.input ?? null,
        output: entry.output ?? null,
        reasoning: entry.reasoning ?? null,
        durationMs: entry.durationMs ?? null,
        modelUsed: entry.modelUsed ?? null,
      },
    });

    if (!this.runId) {
      return;
    }

    if (entry.eventType === "TOOL_CALL" && entry.step >= 1) {
      this.stepBuffer.set(entry.step, {
        toolName: entry.toolName ?? "agent_step",
        input: entry.input ?? {},
      });
      return;
    }

    if (entry.eventType === "TOOL_RESULT" && entry.step >= 1) {
      const prev = this.stepBuffer.get(entry.step);
      const toolName = entry.toolName ?? prev?.toolName ?? "agent_step";
      const inputJson = prev?.input ?? entry.input ?? {};
      const outputJson = entry.output ?? {};
      const reasoningSummary =
        entry.reasoning ?? `Eksekusi ${toolName} selesai.`;
      const modelUsed = entry.modelUsed ?? "deterministic";
      const latencyMs = entry.durationMs ?? 0;

      this.stepBuffer.set(entry.step, {
        toolName,
        input: inputJson,
        output: outputJson,
        reasoning: reasoningSummary,
        modelUsed,
        latencyMs,
      });

      await db
        .insert(agentTraces)
        .values({
          runId: this.runId,
          stepNumber: entry.step,
          toolName,
          inputJson,
          outputJson,
          reasoningSummary,
          modelUsed,
          latencyMs,
        })
        .onConflictDoUpdate({
          target: [agentTraces.runId, agentTraces.stepNumber],
          set: {
            toolName,
            inputJson,
            outputJson,
            reasoningSummary,
            modelUsed,
            latencyMs,
          },
        });
      return;
    }

    if (entry.eventType === "REPLAN" && entry.step >= 1) {
      const prev = this.stepBuffer.get(entry.step);
      if (prev) {
        const mergedOutput: Record<string, unknown> = {
          ...(prev.output ?? {}),
          replan: entry.output ?? true,
        };
        const mergedReasoning = [
          prev.reasoning,
          entry.reasoning ? `[REPLAN] ${entry.reasoning}` : null,
        ]
          .filter(Boolean)
          .join(" | ");

        prev.output = mergedOutput;
        prev.reasoning = mergedReasoning;

        await db
          .update(agentTraces)
          .set({
            outputJson: mergedOutput,
            reasoningSummary: mergedReasoning,
          })
          .where(
            and(
              eq(agentTraces.runId, this.runId),
              eq(agentTraces.stepNumber, entry.step)
            )
          );
      }
      return;
    }

    if (entry.eventType === "SYNTHESIS") {
      const synthesisStep = entry.step + 1;
      await db
        .insert(agentTraces)
        .values({
          runId: this.runId,
          stepNumber: synthesisStep,
          toolName: "build_case_file",
          inputJson: { stage: "synthesis" },
          outputJson: entry.output ?? {},
          reasoningSummary:
            entry.reasoning ?? "Menyusun Berkas Kasus Transparan akhir.",
          modelUsed: entry.modelUsed ?? "gemini",
          latencyMs: entry.durationMs ?? 0,
        })
        .onConflictDoUpdate({
          target: [agentTraces.runId, agentTraces.stepNumber],
          set: {
            outputJson: entry.output ?? {},
            reasoningSummary:
              entry.reasoning ?? "Menyusun Berkas Kasus Transparan akhir.",
            modelUsed: entry.modelUsed ?? "gemini",
            latencyMs: entry.durationMs ?? 0,
          },
        });
    }
  }

  async fetchEvidenceBinary(
    storagePath: string
  ): Promise<{ data: Buffer; mimeType: string } | null> {
    try {
      const { data, error } = await supabaseAdmin.storage
        .from(EVIDENCE_BUCKET)
        .download(storagePath);

      if (error || !data) {
        return null;
      }

      const arrayBuf = await data.arrayBuffer();
      return {
        data: Buffer.from(arrayBuf),
        mimeType: data.type || inferMimeFromPath(storagePath),
      };
    } catch {
      return null;
    }
  }
}
