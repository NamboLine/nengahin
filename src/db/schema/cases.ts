import {
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import { orderItems, orders, users } from "./commerce";
import {
  caseStatusEnum,
  caseTypeEnum,
  evidenceRequesterEnum,
  evidenceRequestStatusEnum,
  evidenceStageEnum,
  evidenceTypeEnum,
} from "./enums";

export const cases = pgTable("cases", {
  id: uuid("id").defaultRandom().primaryKey(),
  caseCode: text("case_code").notNull().unique(),
  orderId: uuid("order_id")
    .notNull()
    .references(() => orders.id),
  openedById: uuid("opened_by_id")
    .notNull()
    .references(() => users.id),
  caseType: caseTypeEnum("case_type").notNull(),
  status: caseStatusEnum("status").notNull().default("OPEN"),
  complaintSummary: text("complaint_summary").notNull(),
  gate1DueAt: timestamp("gate1_due_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true })
    .defaultNow()
    .notNull(),
  closedAt: timestamp("closed_at", { withTimezone: true }),
});

export const caseItems = pgTable(
  "case_items",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    caseId: uuid("case_id")
      .notNull()
      .references(() => cases.id, { onDelete: "cascade" }),
    orderItemId: uuid("order_item_id")
      .notNull()
      .references(() => orderItems.id),
    issueType: text("issue_type").notNull(),
    qtyAffected: integer("qty_affected").notNull(),
  },
  (t) => [
    uniqueIndex("case_items_case_order_item_uniq").on(t.caseId, t.orderItemId),
  ]
);

export const evidenceRequests = pgTable("evidence_requests", {
  id: uuid("id").defaultRandom().primaryKey(),
  caseId: uuid("case_id")
    .notNull()
    .references(() => cases.id, { onDelete: "cascade" }),
  requestedFromId: uuid("requested_from_id")
    .notNull()
    .references(() => users.id),
  requestedBy: evidenceRequesterEnum("requested_by").notNull(),
  instruction: text("instruction").notNull(),
  status: evidenceRequestStatusEnum("status").notNull().default("PENDING"),
  dueAt: timestamp("due_at", { withTimezone: true }).notNull(),
  createdAt: timestamp("created_at", { withTimezone: true })
    .defaultNow()
    .notNull(),
});

export const evidenceFiles = pgTable("evidence_files", {
  id: uuid("id").defaultRandom().primaryKey(),
  orderId: uuid("order_id")
    .notNull()
    .references(() => orders.id, { onDelete: "cascade" }),
  caseId: uuid("case_id").references(() => cases.id, { onDelete: "set null" }),
  requestId: uuid("request_id").references(() => evidenceRequests.id, {
    onDelete: "set null",
  }),
  uploadedById: uuid("uploaded_by_id")
    .notNull()
    .references(() => users.id),
  stage: evidenceStageEnum("stage").notNull(),
  evidenceType: evidenceTypeEnum("evidence_type").notNull(),
  storagePath: text("storage_path").notNull(),
  mimeType: text("mime_type").notNull(),
  sizeBytes: integer("size_bytes").notNull(),
  sha256: text("sha256").notNull(),
  aiExtractedJson: jsonb("ai_extracted_json").$type<Record<string, unknown>>(),
  uploadedAt: timestamp("uploaded_at", { withTimezone: true })
    .defaultNow()
    .notNull(),
});