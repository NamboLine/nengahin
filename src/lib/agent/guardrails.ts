import { z } from "zod";

/**
 * Guardrails & validasi untuk AI Agent Nengahin.
 *
 * Melindungi sistem dari:
 * - Infinite loop / pemakaian token berlebihan (AGENT_MAX_STEPS)
 * - Request menggantung terlalu lama (step timeout & total timeout)
 * - Berkas bukti berbahaya / ukuran terlalu besar / MIME tidak didukung
 * - Output LLM yang melenceng dari kontrak schema (validasi Zod)
 */

export type GuardrailErrorCode =
  | "MAX_STEPS_EXCEEDED"
  | "STEP_TIMEOUT"
  | "TOTAL_TIMEOUT"
  | "INVALID_INPUT"
  | "INVALID_EVIDENCE"
  | "INVALID_OUTPUT";

export class AgentGuardrailError extends Error {
  public readonly code: GuardrailErrorCode;
  public readonly details?: unknown;

  constructor(code: GuardrailErrorCode, message: string, details?: unknown) {
    super(message);
    this.name = "AgentGuardrailError";
    this.code = code;
    this.details = details;
  }
}

export interface AgentConfig {
  primaryModel: string;
  fallbackModel: string;
  maxSteps: number;
  stepTimeoutMs: number;
  totalTimeoutMs: number;
}

const DEFAULT_PRIMARY_MODEL = "gemini-3.5-flash-lite";
const DEFAULT_FALLBACK_MODEL = "gemini-3.1-flash-lite";
const DEFAULT_MAX_STEPS = 8;
const MIN_MAX_STEPS = 1;
const MAX_ALLOWED_STEPS = 15;
const DEFAULT_STEP_TIMEOUT_MS = 20_000;
const DEFAULT_TOTAL_TIMEOUT_MS = 90_000;

/**
 * Membaca konfigurasi guardrails dari environment variables
 * dengan nilai default aman agar tidak pernah menyebabkan loop tak terbatas.
 */
export function getAgentConfig(): AgentConfig {
  const parsedSteps = Number.parseInt(process.env.AGENT_MAX_STEPS ?? "", 10);
  const maxSteps = Number.isFinite(parsedSteps)
    ? Math.min(Math.max(parsedSteps, MIN_MAX_STEPS), MAX_ALLOWED_STEPS)
    : DEFAULT_MAX_STEPS;

  return {
    primaryModel: process.env.LLM_MODEL?.trim() || DEFAULT_PRIMARY_MODEL,
    fallbackModel:
      process.env.LLM_FALLBACK_MODEL?.trim() || DEFAULT_FALLBACK_MODEL,
    maxSteps,
    stepTimeoutMs: DEFAULT_STEP_TIMEOUT_MS,
    totalTimeoutMs: DEFAULT_TOTAL_TIMEOUT_MS,
  };
}

/** MIME type yang diizinkan untuk berkas bukti sengketa. */
export const ALLOWED_EVIDENCE_MIME_TYPES = new Set<string>([
  "image/jpeg",
  "image/png",
  "image/webp",
  "video/mp4",
  "video/webm",
  "application/pdf",
  "text/plain",
]);

/** Batas ukuran berkas bukti (dalam byte). */
export const MAX_IMAGE_BYTES = 10 * 1024 * 1024; // 10 MB
export const MAX_MEDIA_BYTES = 25 * 1024 * 1024; // 25 MB

export const DisputeCategorySchema = z.enum([
  "MISSING_ITEM",
  "WRONG_ITEM",
  "DAMAGED_ITEM",
  "NOT_AS_DESCRIBED",
  "OTHER",
]);

export const EvidenceStageSchema = z.enum([
  "LISTING",
  "PACKING",
  "SHIPPING",
  "RECEIVING",
  "RETURN_SENT",
  "RETURN_RECEIVED",
]);

export const EvidenceMediaTypeSchema = z.enum([
  "PHOTO",
  "VIDEO",
  "SHIPPING_LABEL",
  "WEIGHT_PHOTO",
  "DOCUMENT",
]);

export const PartyRoleSchema = z.enum([
  "BUYER",
  "SELLER",
  "COURIER",
  "MODERATOR",
  "SYSTEM",
]);

export const EvidenceAttachmentSchema = z
  .object({
    id: z.string().min(1),
    stage: EvidenceStageSchema,
    mediaType: EvidenceMediaTypeSchema,
    storagePath: z.string().min(1),
    mimeType: z.string().refine((v) => ALLOWED_EVIDENCE_MIME_TYPES.has(v), {
      message: "MIME type berkas bukti tidak didukung",
    }),
    fileSizeBytes: z.number().int().nonnegative().optional(),
    caption: z.string().max(500).optional(),
    uploadedBy: PartyRoleSchema,
    uploadedAt: z.string().min(1),
  })
  .superRefine((val, ctx) => {
    if (val.fileSizeBytes === undefined) return;
    const limit =
      val.mediaType === "PHOTO" || val.mediaType === "SHIPPING_LABEL" || val.mediaType === "WEIGHT_PHOTO" ? MAX_IMAGE_BYTES : MAX_MEDIA_BYTES;
    if (val.fileSizeBytes > limit) {
      ctx.addIssue({
        code: "custom",
        path: ["fileSizeBytes"],
        message: `Ukuran berkas melebihi batas maksimum (${Math.round(
          limit / (1024 * 1024)
        )} MB)`,
      });
    }
  });

export const ComplaintInputSchema = z.object({
  caseId: z.string().min(1),
  orderId: z.string().min(1),
  buyerId: z.string().min(1),
  sellerId: z.string().min(1),
  complaintText: z.string().trim().min(5).max(4000),
  categoryHint: DisputeCategorySchema.optional(),
  initialEvidence: z.array(EvidenceAttachmentSchema).max(20),
  createdAt: z.string().min(1),
});

export const TimelineEventSchema = z.object({
  timestamp: z.string().min(1),
  stage: EvidenceStageSchema,
  actor: PartyRoleSchema,
  summary: z.string().min(1),
  evidenceIds: z.array(z.string()).optional(),
});

export const EvidenceComparisonItemSchema = z.object({
  aspect: z.string().min(1),
  expected: z.string().min(1),
  observed: z.string().min(1),
  match: z.boolean(),
  notes: z.string(),
  evidenceIds: z.array(z.string()),
});

export const EvidenceRequestItemSchema = z.object({
  targetParty: z.enum(["BUYER", "SELLER", "COURIER"]),
  requestedType: EvidenceMediaTypeSchema,
  instruction: z.string().min(5),
  reason: z.string().min(5),
});

export const CaseFileOutputSchema = z
  .object({
    caseId: z.string().min(1),
    status: z.enum(["READY_FOR_REVIEW", "BELUM_BISA_DIPASTIKAN"]),
    disputeCategory: DisputeCategorySchema,
    summary: z.string().min(10),
    chronology: z.array(TimelineEventSchema),
    evidenceComparisons: z.array(EvidenceComparisonItemSchema),
    suspectedFaultPoint: z.enum([
      "SELLER_PACKING",
      "COURIER_TRANSIT",
      "BUYER_CLAIM",
      "LISTING_MISMATCH",
      "UNDETERMINED",
    ]),
    confidenceScore: z.number().min(0).max(1),
    recommendedAction: z.enum([
      "REFUND_BUYER",
      "COURIER_CLAIM_AND_REFUND",
      "PARTIAL_REFUND",
      "RETURN_AND_REFUND",
      "RELEASE_TO_SELLER",
      "REQUEST_MORE_EVIDENCE",
    ]),
    recommendationRationale: z.string().min(10),
    requestedEvidence: z.array(EvidenceRequestItemSchema),
    contradictionsDetected: z.array(z.string()),
    generatedAt: z.string().min(1),
  })
  .superRefine((val, ctx) => {
    if (
      val.status === "BELUM_BISA_DIPASTIKAN" &&
      val.requestedEvidence.length === 0
    ) {
      ctx.addIssue({
        code: "custom",
        path: ["requestedEvidence"],
        message:
          'Status "BELUM_BISA_DIPASTIKAN" wajib menyertakan minimal 1 permintaan bukti spesifik.',
      });
    }
  });

/**
 * Validasi input komplain sebelum masuk ke loop agen.
 */
export function validateComplaintInput(input: unknown) {
  const result = ComplaintInputSchema.safeParse(input);
  if (!result.success) {
    throw new AgentGuardrailError(
      "INVALID_INPUT",
      "Input komplain tidak valid",
      z.treeifyError(result.error)
    );
  }
  return result.data;
}

/**
 * Memastikan jumlah iterasi dan total durasi investigasi masih di dalam batas aman.
 */
export function assertWithinLimits(params: {
  step: number;
  maxSteps: number;
  startedAtMs: number;
  totalTimeoutMs: number;
}): void {
  if (params.step > params.maxSteps) {
    throw new AgentGuardrailError(
      "MAX_STEPS_EXCEEDED",
      `Agen melewati batas maksimum iterasi (${params.maxSteps} langkah).`
    );
  }

  const elapsedMs = Date.now() - params.startedAtMs;
  if (elapsedMs > params.totalTimeoutMs) {
    throw new AgentGuardrailError(
      "TOTAL_TIMEOUT",
      `Investigasi agen melewati batas waktu total (${params.totalTimeoutMs} ms).`
    );
  }
}

/**
 * Membungkus operasi async dengan batas timeout dan membersihkan timer secara aman.
 */
export async function withTimeout<T>(
  operation: Promise<T>,
  timeoutMs: number,
  label: string,
  code: GuardrailErrorCode = "STEP_TIMEOUT"
): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;

  const timeoutPromise = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      reject(
        new AgentGuardrailError(
          code,
          `Operasi "${label}" melebihi batas waktu ${timeoutMs} ms.`
        )
      );
    }, timeoutMs);
  });

  try {
    return await Promise.race([operation, timeoutPromise]);
  } finally {
    if (timer) {
      clearTimeout(timer);
    }
  }
}

/**
 * Membersihkan teks user sebelum dimasukkan ke prompt LLM
 * (menghapus control characters dan membatasi panjang teks).
 */
export function sanitizePromptText(text: string, maxLength = 4000): string {
  return text
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "")
    .trim()
    .slice(0, maxLength);
}
