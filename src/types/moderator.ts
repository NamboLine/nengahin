export type CaseStatus =
  | "OPEN"
  | "INVESTIGATING"
  | "AWAITING_EVIDENCE"
  | "GATE_1_REVIEW"
  | "GATE_2_MODERATOR"
  | "RESOLVED"
  | "REJECTED";

export type CaseType = "BUYER_COMPLAINT" | "SELLER_RETURN_DISPUTE";

export type DecisionType =
  | "FULL_REFUND"
  | "PARTIAL_REFUND"
  | "RESEND"
  | "REJECT"
  | "REQUEST_MORE_EVIDENCE";

export interface PartyUser {
  id: string;
  name: string;
  email: string;
  role: "BUYER" | "SELLER" | "MODERATOR";
  storeName?: string | null;
}

export interface CaseListItem {
  id: string;
  caseCode: string;
  caseType: CaseType;
  status: CaseStatus;
  complaintSummary: string;
  gate1DueAt: string | null;
  createdAt: string;
  closedAt: string | null;
  order: {
    id: string;
    orderCode: string;
    totalAmount: number;
    status: string;
  };
  buyer: PartyUser | null;
  seller: PartyUser | null;
  latestCaseFile: {
    id: string;
    version: number;
    recommendation: string;
    recommendedAmount: number | null;
    confidence: string;
    createdAt: string;
  } | null;
}

export interface CaseFileContent {
  status: "READY_FOR_REVIEW" | "BELUM_BISA_DIPASTIKAN";
  summary: string;
  suspectedFaultPoint: string;
  confidenceScore: number;
  recommendedAction: string;
  recommendationRationale: string;
  contradictionsDetected: string[];
  chronology: Array<{
    timestamp: string;
    stage: string;
    actor: string;
    summary: string;
  }>;
  evidenceComparisons: Array<{
    aspect: string;
    expected: string;
    observed: string;
    match: boolean;
    notes: string;
  }>;
}

export interface CaseDetail {
  id: string;
  caseCode: string;
  caseType: CaseType;
  status: CaseStatus;
  complaintSummary: string;
  gate1DueAt: string | null;
  createdAt: string;
  closedAt: string | null;
  items: Array<{
    id: string;
    issueType: string;
    qtyAffected: number;
    orderItem: {
      productName: string;
      variant: string | null;
      unitPrice: number;
      qty: number;
    } | null;
  }>;
  order: {
    id: string;
    orderCode: string;
    totalAmount: number;
    status: string;
    buyer: PartyUser | null;
    seller: PartyUser | null;
    shipments: Array<{
      id: string;
      direction: "OUTBOUND" | "RETURN";
      courierName: string;
      trackingNumber: string;
      status: string;
      checkpoints: Array<{
        id: string;
        location: string;
        status: string;
        description: string;
        recordedAt: string;
        weightGrams?: number | null;
      }>;
    }>;
  };
  evidenceFiles: Array<{
    id: string;
    stage: string;
    evidenceType: string;
    mimeType: string;
    uploadedAt: string;
    uploadedBy: PartyUser | null;
  }>;
  facts: Array<{
    id: string;
    stage: string;
    statement: string;
    responses: Array<{
      id: string;
      response: "CONFIRMED" | "DISPUTED";
      note: string | null;
      user: PartyUser | null;
    }>;
  }>;
  caseFiles: Array<{
    id: string;
    version: number;
    recommendation: string;
    recommendedAmount: number | null;
    confidence: string;
    contentJson: CaseFileContent;
    policyRefs: Array<{
      clauseCode: string;
      title: string;
      content: string;
    }>;
  }>;
  agentRuns: Array<{
    id: string;
    status: string;
    stepCount: number;
    startedAt: string;
    endedAt: string | null;
    traces: Array<{
      id: string;
      stepNumber: number;
      eventType: string;
      toolName: string | null;
      reasoning: string | null;
    }>;
  }>;
  decisions: Array<{
    id: string;
    decision: DecisionType;
    refundAmount: number | null;
    fileCourierClaim: boolean;
    followedRecommendation: boolean;
    overrideReason: string | null;
    decidedAt: string;
    moderator: PartyUser | null;
    sandboxActions: Array<{
      id: string;
      actionType: string;
      externalRef: string;
      amount: number | null;
      status: string;
    }>;
  }>;
  auditLogs: Array<{
    id: string;
    actorType: string;
    action: string;
    createdAt: string;
    actor: PartyUser | null;
  }>;
}