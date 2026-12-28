import { pgEnum } from "drizzle-orm/pg-core";

export const userRoleEnum = pgEnum("user_role", [
  "BUYER",
  "SELLER",
  "MODERATOR",
]);

export const orderStatusEnum = pgEnum("order_status", [
  "DELIVERED",
  "IN_DISPUTE",
  "RETURN_IN_TRANSIT",
  "REFUNDED",
  "COMPLETED",
]);

export const shipmentDirectionEnum = pgEnum("shipment_direction", [
  "OUTBOUND",
  "RETURN",
]);

export const shipmentStatusEnum = pgEnum("shipment_status", [
  "PENDING",
  "PICKED_UP",
  "IN_TRANSIT",
  "DELIVERED",
  "LOST",
]);

export const caseTypeEnum = pgEnum("case_type", [
  "BUYER_COMPLAINT",
  "SELLER_RETURN_DISPUTE",
]);

export const caseStatusEnum = pgEnum("case_status", [
  "OPEN",
  "INVESTIGATING",
  "AWAITING_EVIDENCE",
  "GATE_1_REVIEW",
  "GATE_2_MODERATOR",
  "RESOLVED",
  "REJECTED",
]);

export const evidenceStageEnum = pgEnum("evidence_stage", [
  "LISTING",
  "PACKING",
  "SHIPPING",
  "RECEIVING",
  "RETURN_SENT",
  "RETURN_RECEIVED",
]);

export const evidenceTypeEnum = pgEnum("evidence_type", [
  "PHOTO",
  "VIDEO",
  "SHIPPING_LABEL",
  "WEIGHT_PHOTO",
  "DOCUMENT",
]);

export const evidenceRequestStatusEnum = pgEnum("evidence_request_status", [
  "PENDING",
  "FULFILLED",
  "EXPIRED",
  "CANCELLED",
]);

export const evidenceRequesterEnum = pgEnum("evidence_requester", [
  "AGENT",
  "MODERATOR",
]);

export const agentRunStatusEnum = pgEnum("agent_run_status", [
  "RUNNING",
  "COMPLETED",
  "AWAITING_EVIDENCE",
  "FAILED",
  "TIMED_OUT",
]);

export const factResponseEnum = pgEnum("fact_response_type", [
  "CONFIRMED",
  "DISPUTED",
]);

export const decisionTypeEnum = pgEnum("decision_type", [
  "FULL_REFUND",
  "PARTIAL_REFUND",
  "RESEND",
  "REJECT",
  "REQUEST_MORE_EVIDENCE",
]);

export const sandboxActionTypeEnum = pgEnum("sandbox_action_type", [
  "REFUND_PAYOUT",
  "COURIER_CLAIM",
]);

export const sandboxActionStatusEnum = pgEnum("sandbox_action_status", [
  "PENDING",
  "EXECUTED",
  "FAILED",
]);

export const actorTypeEnum = pgEnum("actor_type", [
  "AGENT",
  "BUYER",
  "SELLER",
  "MODERATOR",
  "SYSTEM",
]);