import {
  foreignKey,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  text,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
  vector,
} from "drizzle-orm/pg-core";
import { users } from "./commerce";
import { cases, evidenceFiles } from "./cases";
import {
  agentRunStatusEnum,
  evidenceStageEnum,
  factResponseEnum,
} from "./enums";

export const agentRuns = pgTable(
  "agent_runs",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    caseId: uuid("case_id")
      .notNull()
      .references(() => cases.id, { onDelete: "cascade" }),
    status: agentRunStatusEnum("status").notNull().default("RUNNING"),
    stopReason: text("stop_reason"),
    stepCount: integer("step_count").notNull().default(0),
    startedAt: timestamp("started_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
    endedAt: timestamp("ended_at", { withTimezone: true }),
  },
  (t) => [unique("agent_runs_id_case_uniq").on(t.id, t.caseId)]
);

export const agentTraces = pgTable(
  "agent_traces",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    runId: uuid("run_id")
      .notNull()
      .references(() => agentRuns.id, { onDelete: "cascade" }),
    stepNumber: integer("step_number").notNull(),
    toolName: text("tool_name").notNull(),
    inputJson: jsonb("input_json")
      .$type<Record<string, unknown>>()
      .notNull(),
    outputJson: jsonb("output_json")
      .$type<Record<string, unknown>>()
      .notNull(),
    reasoningSummary: text("reasoning_summary").notNull(),
    modelUsed: text("model_used").notNull(),
    latencyMs: integer("latency_ms").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (t) => [uniqueIndex("agent_traces_run_step_uniq").on(t.runId, t.stepNumber)]
);

export const caseFacts = pgTable(
  "case_facts",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    caseId: uuid("case_id")
      .notNull()
      .references(() => cases.id, { onDelete: "cascade" }),
    runId: uuid("run_id")
      .notNull()
      .references(() => agentRuns.id, { onDelete: "cascade" }),
    evidenceId: uuid("evidence_id").references(() => evidenceFiles.id, {
      onDelete: "set null",
    }),
    stage: evidenceStageEnum("stage").notNull(),
    statement: text("statement").notNull(),
    sourceRef: text("source_ref").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (t) => [
    foreignKey({
      columns: [t.runId, t.caseId],
      foreignColumns: [agentRuns.id, agentRuns.caseId],
      name: "case_facts_run_case_fk",
    }).onDelete("cascade"),
  ]
);

export const factResponses = pgTable(
  "fact_responses",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    factId: uuid("fact_id")
      .notNull()
      .references(() => caseFacts.id, { onDelete: "cascade" }),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id),
    response: factResponseEnum("response").notNull(),
    reason: text("reason"),
    respondedAt: timestamp("responded_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (t) => [uniqueIndex("fact_responses_fact_user_uniq").on(t.factId, t.userId)]
);

export const caseFiles = pgTable(
  "case_files",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    caseId: uuid("case_id")
      .notNull()
      .references(() => cases.id, { onDelete: "cascade" }),
    runId: uuid("run_id")
      .notNull()
      .references(() => agentRuns.id, { onDelete: "cascade" }),
    version: integer("version").notNull(),
    recommendation: text("recommendation").notNull(),
    recommendedAmount: integer("recommended_amount"),
    confidence: text("confidence").notNull(),
    contentJson: jsonb("content_json")
      .$type<Record<string, unknown>>()
      .notNull(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (t) => [
    uniqueIndex("case_files_case_version_uniq").on(t.caseId, t.version),
    unique("case_files_id_case_uniq").on(t.id, t.caseId),
    foreignKey({
      columns: [t.runId, t.caseId],
      foreignColumns: [agentRuns.id, agentRuns.caseId],
      name: "case_files_run_case_fk",
    }).onDelete("cascade"),
  ]
);

export const policyChunks = pgTable(
  "policy_chunks",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    clauseCode: text("clause_code").notNull(),
    title: text("title").notNull(),
    content: text("content").notNull(),
    category: text("category").notNull(),
    policyVersion: text("policy_version").notNull().default("1.0"),
    embedding: vector("embedding", { dimensions: 768 }),
  },
  (t) => [
    uniqueIndex("policy_chunks_clause_version_uniq").on(
      t.clauseCode,
      t.policyVersion
    ),
  ]
);

export const casePolicyRefs = pgTable(
  "case_policy_refs",
  {
    caseFileId: uuid("case_file_id")
      .notNull()
      .references(() => caseFiles.id, { onDelete: "cascade" }),
    policyChunkId: uuid("policy_chunk_id")
      .notNull()
      .references(() => policyChunks.id),
    relevanceNote: text("relevance_note"),
  },
  (t) => [primaryKey({ columns: [t.caseFileId, t.policyChunkId] })]
);