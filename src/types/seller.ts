import type {
  CaseDetail,
  CaseListItem,
  CaseStatus,
  PartyUser,
} from "@/types/moderator";

export type { CaseDetail, CaseListItem, CaseStatus, PartyUser };

export type SellerEvidenceStage =
  | "PACKING"
  | "SHIPPING"
  | "RETURN_RECEIVED"
  | "LISTING";

export type EvidenceType =
  | "PHOTO"
  | "VIDEO"
  | "SHIPPING_LABEL"
  | "WEIGHT_PHOTO"
  | "DOCUMENT";

export interface SellerOrderItem {
  id: string;
  productName: string;
  variant: string | null;
  qty: number;
  unitPrice: number;
}

export interface SellerOrder {
  id: string;
  orderCode: string;
  totalAmount: number;
  status: string;
  createdAt: string;
  buyer: PartyUser | null;
  items: SellerOrderItem[];
  cases: Array<{
    id: string;
    caseCode: string;
    status: CaseStatus;
    caseType: string;
  }>;
}

export interface EvidenceRequestItem {
  id: string;
  instruction: string;
  status: "PENDING" | "FULFILLED" | "EXPIRED" | "CANCELLED";
  requestedBy: "AGENT" | "MODERATOR";
  dueAt: string;
  requestedFrom: PartyUser | null;
}

export interface SellerCaseDetail extends Omit<CaseDetail, "facts"> {
  evidenceRequests: EvidenceRequestItem[];
  facts: Array<{
    id: string;
    stage: string;
    statement: string;
    responses: Array<{
      id: string;
      response: "CONFIRMED" | "DISPUTED";
      reason?: string | null;
      user: PartyUser | null;
    }>;
  }>;
}