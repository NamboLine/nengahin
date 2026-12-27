/**
 * Kontrak data utama untuk modul AI Agent Nengahin.
 *
 * File ini menjadi batas kontrak (interface) antara modul AI Agent
 * dengan modul Database (Drizzle), Backend API, dan Frontend UI.
 * Semua perubahan pada tipe publik di sini sebaiknya disepakati bersama tim.
 */

export type DisputeCategory =
  | "MISSING_ITEM"
  | "WRONG_ITEM"
  | "DAMAGED_ITEM"
  | "NOT_AS_DESCRIBED"
  | "OTHER";

export type EvidenceStage =
  | "LISTING"
  | "PACKING"
  | "SHIPMENT"
  | "RECEIPT"
  | "RETURN";

export type EvidenceMediaType = "IMAGE" | "VIDEO" | "DOCUMENT" | "TEXT";

export type PartyRole = "BUYER" | "SELLER" | "COURIER" | "MODERATOR" | "SYSTEM";

export type SuspectedFaultPoint =
  | "SELLER_PACKING"
  | "COURIER_TRANSIT"
  | "BUYER_CLAIM"
  | "LISTING_MISMATCH"
  | "UNDETERMINED";

/**
 * Status akhir berkas kasus.
 * Jika bukti tidak memadai, agen WAJIB mengembalikan "BELUM_BISA_DIPASTIKAN".
 */
export type CaseResolutionStatus =
  | "READY_FOR_REVIEW"
  | "BELUM_BISA_DIPASTIKAN";

export type RecommendedAction =
  | "REFUND_BUYER"
  | "COURIER_CLAIM_AND_REFUND"
  | "PARTIAL_REFUND"
  | "RETURN_AND_REFUND"
  | "RELEASE_TO_SELLER"
  | "REQUEST_MORE_EVIDENCE";

export type AgentToolName =
  | "parse_complaint"
  | "query_order_db"
  | "get_listing_snapshot"
  | "get_packing_evidence"
  | "track_shipment_api"
  | "check_return_policy_rag"
  | "compare_evidence"
  | "request_evidence";

export interface EvidenceAttachment {
  id: string;
  stage: EvidenceStage;
  mediaType: EvidenceMediaType;
  url: string;
  mimeType: string;
  fileSizeBytes?: number;
  caption?: string;
  uploadedBy: PartyRole;
  uploadedAt: string;
}

/** Input utama yang dikirim ke AI Agent untuk memulai investigasi kasus. */
export interface ComplaintInput {
  caseId: string;
  orderId: string;
  buyerId: string;
  sellerId: string;
  complaintText: string;
  categoryHint?: DisputeCategory;
  initialEvidence: EvidenceAttachment[];
  createdAt: string;
}

export interface OrderItem {
  sku: string;
  name: string;
  quantity: number;
  unitPrice: number;
  expectedWeightGrams: number;
}

export interface OrderRecord {
  orderId: string;
  listingId: string;
  buyerId: string;
  sellerId: string;
  items: OrderItem[];
  totalAmount: number;
  totalExpectedWeightGrams: number;
  status: string;
  orderedAt: string;
}

export interface ListingSnapshot {
  listingId: string;
  title: string;
  description: string;
  attributes: Record<string, string>;
  imageUrls: string[];
  capturedAt: string;
}

export interface PackingEvidence {
  orderId: string;
  sellerNotes?: string;
  recordedWeightGrams?: number;
  packageDimensionsCm?: {
    length: number;
    width: number;
    height: number;
  };
  attachments: EvidenceAttachment[];
  packedAt: string;
}

export interface ShipmentCheckpoint {
  timestamp: string;
  location: string;
  status: string;
  description: string;
  measuredWeightGrams?: number;
}

export interface ShipmentTracking {
  orderId: string;
  courierName: string;
  trackingNumber: string;
  initialWeightGrams?: number;
  deliveredWeightGrams?: number;
  checkpoints: ShipmentCheckpoint[];
}

export interface ReturnPolicyChunk {
  policyId: string;
  title: string;
  section: string;
  content: string;
  relevanceScore?: number;
}

export interface TimelineEvent {
  timestamp: string;
  stage: EvidenceStage;
  actor: PartyRole;
  summary: string;
  evidenceIds?: string[];
}

export interface EvidenceComparisonItem {
  aspect: string;
  expected: string;
  observed: string;
  match: boolean;
  notes: string;
  evidenceIds: string[];
}

export interface EvidenceRequestItem {
  targetParty: "BUYER" | "SELLER" | "COURIER";
  requestedType: EvidenceMediaType;
  instruction: string;
  reason: string;
}

/**
 * Berkas Kasus Transparan (Explainable Case File) hasil investigasi agen.
 * Menjadi bahan utama Gerbang 1 (pembeli & penjual) dan Gerbang 2 (moderator).
 */
export interface CaseFileOutput {
  caseId: string;
  status: CaseResolutionStatus;
  disputeCategory: DisputeCategory;
  summary: string;
  chronology: TimelineEvent[];
  evidenceComparisons: EvidenceComparisonItem[];
  suspectedFaultPoint: SuspectedFaultPoint;
  /** Nilai keyakinan agen antara 0 sampai 1. */
  confidenceScore: number;
  recommendedAction: RecommendedAction;
  recommendationRationale: string;
  requestedEvidence: EvidenceRequestItem[];
  contradictionsDetected: string[];
  generatedAt: string;
}

export type AuditEventType =
  | "PLAN"
  | "TOOL_CALL"
  | "TOOL_RESULT"
  | "REPLAN"
  | "SYNTHESIS"
  | "ERROR";

/**
 * Catatan log audit (append-only) untuk setiap langkah investigasi agen.
 */
export interface AuditLogEntry {
  id: string;
  caseId: string;
  step: number;
  eventType: AuditEventType;
  toolName?: AgentToolName;
  input?: Record<string, unknown>;
  output?: Record<string, unknown>;
  reasoning?: string;
  durationMs?: number;
  modelUsed?: string;
  timestamp: string;
}

/**
 * Interface adapter untuk menyambungkan AI Agent ke sumber data.
 * Selama pengembangan paralel, interface ini diisi Mock Provider;
 * saat integrasi penuh, diganti dengan adapter Drizzle ORM + Supabase.
 */
export interface AgentDataProvider {
  getOrder(orderId: string): Promise<OrderRecord | null>;
  getListingSnapshot(listingId: string): Promise<ListingSnapshot | null>;
  getPackingEvidence(orderId: string): Promise<PackingEvidence | null>;
  getShipmentTracking(orderId: string): Promise<ShipmentTracking | null>;
  searchReturnPolicy(
    query: string,
    category?: DisputeCategory
  ): Promise<ReturnPolicyChunk[]>;
  appendAuditLog(entry: AuditLogEntry): Promise<void>;
  fetchEvidenceBinary?(
    url: string
  ): Promise<{ data: Buffer; mimeType: string } | null>;
}
