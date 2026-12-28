import { sql } from "drizzle-orm";
import {
  boolean,
  foreignKey,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import { caseFiles } from "./agent";
import { cases } from "./cases";
import { users } from "./commerce";
import {
  actorTypeEnum,
  decisionTypeEnum,
  sandboxActionStatusEnum,
  sandboxActionTypeEnum,
} from "./enums";

export const caseDecisions = pgTable(
  "case_decisions",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    caseId: uuid("case_id")
      .notNull()
      .references(() => cases.id, { onDelete: "cascade" }),
    caseFileId: uuid("case_file_id")
      .notNull()
      .references(() => caseFiles.id),
    moderatorId: uuid("moderator_id")
      .notNull()
      .references(() => users.id),
    idempotencyKey: text("idempotency_key").notNull().unique(),
    decision: decisionTypeEnum("decision").notNull(),
    isFinal: boolean("is_final").notNull().default(true),
    refundAmount: integer("refund_amount"),
    fileCourierClaim: boolean("file_courier_claim").notNull().default(false),
    followedRecommendation: boolean("followed_recommendation").notNull(),
    overrideReason: text("override_reason"),
    decidedAt: timestamp("decided_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (t) => [
    uniqueIndex("case_decisions_final_case_uniq")
      .on(t.caseId)
      .where(sql`${t.isFinal} = true`),
    foreignKey({
      columns: [t.caseFileId, t.caseId],
      foreignColumns: [caseFiles.id, caseFiles.caseId],
      name: "case_decisions_file_case_fk",
    }),
  ]
);

export const sandboxActions = pgTable(
  "sandbox_actions",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    decisionId: uuid("decision_id")
      .notNull()
      .references(() => caseDecisions.id, { onDelete: "cascade" }),
    actionType: sandboxActionTypeEnum("action_type").notNull(),
    idempotencyKey: text("idempotency_key").notNull().unique(),
    externalRef: text("external_ref").unique(),
    amount: integer("amount"),
    status: sandboxActionStatusEnum("status").notNull().default("PENDING"),
    attemptCount: integer("attempt_count").notNull().default(0),
    payloadJson: jsonb("payload_json")
      .$type<Record<string, unknown>>()
      .notNull(),
    executedAt: timestamp("executed_at", { withTimezone: true }),
  },
  (t) => [
    uniqueIndex("sandbox_actions_decision_type_uniq").on(
      t.decisionId,
      t.actionType
    ),
  ]
);

export const auditLogs = pgTable("audit_logs", {
  id: uuid("id").defaultRandom().primaryKey(),
  caseId: uuid("case_id").references(() => cases.id, { onDelete: "set null" }),
  actorType: actorTypeEnum("actor_type").notNull(),
  actorId: uuid("actor_id").references(() => users.id, {
    onDelete: "set null",
  }),
  action: text("action").notNull(),
  detailsJson: jsonb("details_json")
    .$type<Record<string, unknown>>()
    .notNull(),
  createdAt: timestamp("created_at", { withTimezone: true })
    .defaultNow()
    .notNull(),
});

export const notifications = pgTable("notifications", {
  id: uuid("id").defaultRandom().primaryKey(),
  userId: uuid("user_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  caseId: uuid("case_id").references(() => cases.id, { onDelete: "set null" }),
  title: text("title").notNull(),
  message: text("message").notNull(),
  isRead: boolean("is_read").notNull().default(false),
  createdAt: timestamp("created_at", { withTimezone: true })
    .defaultNow()
    .notNull(),
});

export const rateLimits = pgTable("rate_limits", {
  key: text("key").primaryKey(),
  count: integer("count").notNull().default(0),
  windowStart: timestamp("window_start", { withTimezone: true })
    .defaultNow()
    .notNull(),
});