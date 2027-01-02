import type {
  CaseDetail,
  CaseListItem,
  CaseStatus,
  PartyUser,
} from "@/types/moderator";

export type { CaseDetail, CaseListItem, CaseStatus, PartyUser };

export type BuyerEvidenceStage = "RECEIVING" | "RETURN_SENT";

export type EvidenceType =
  | "PHOTO"
  | "VIDEO"
  | "SHIPPING_LABEL"
  | "WEIGHT_PHOTO"
  | "DOCUMENT";

export interface BuyerOrderItem {
  id: string;
  productName: string;
  variant: string | null;
  qty: number;
  unitPrice: number;
}

export interface BuyerOrder {
  id: string;
  orderCode: string;
  totalAmount: number;
  status: string;
  createdAt: string;
  seller: PartyUser | null;
  items: BuyerOrderItem[];
  cases: Array<{
    id: string;
    caseCode: string;
    status: CaseStatus;
    caseType: string;
  }>;
}

export interface BuyerEvidenceRequest {
  id: string;
  instruction: string;
  status: "PENDING" | "FULFILLED" | "EXPIRED" | "CANCELLED";
  requestedBy: "AGENT" | "MODERATOR";
  dueAt: string;
  requestedFrom: PartyUser | null;
}

export interface BuyerCaseDetail extends Omit<CaseDetail, "facts"> {
  evidenceRequests: BuyerEvidenceRequest[];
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