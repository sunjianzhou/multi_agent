import { sql } from "drizzle-orm";
import { check, index, pgTable, text, timestamp, uuid } from "drizzle-orm/pg-core";
import type {
  DistilledConclusionSource,
  DistilledConclusionStatus,
} from "@paperclipai/shared";
import { agents } from "./agents.js";
import { companies } from "./companies.js";
import { issues } from "./issues.js";
import { projects } from "./projects.js";

export const distilledConclusions = pgTable(
  "distilled_conclusions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    companyId: uuid("company_id")
      .notNull()
      .references(() => companies.id, { onDelete: "cascade" }),
    issueId: uuid("issue_id").references(() => issues.id, { onDelete: "set null" }),
    projectId: uuid("project_id").references(() => projects.id, { onDelete: "set null" }),
    topic: text("topic").notNull(),
    disagreement: text("disagreement"),
    humanDecision: text("human_decision"),
    finalConclusion: text("final_conclusion").notNull(),
    source: text("source").$type<DistilledConclusionSource>().notNull(),
    sourceAgentId: uuid("source_agent_id").references(() => agents.id, {
      onDelete: "set null",
    }),
    sourceDecisionId: uuid("source_decision_id"),
    sourceRecordRequirementId: uuid("source_record_requirement_id"),
    status: text("status").$type<DistilledConclusionStatus>().notNull().default("draft"),
    confirmedByUserId: text("confirmed_by_user_id"),
    confirmedAt: timestamp("confirmed_at", { withTimezone: true }),
    publishedAt: timestamp("published_at", { withTimezone: true }),
    mainAgentNotifiedAt: timestamp("main_agent_notified_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => ({
    sourceCheck: check(
      "distilled_conclusions_source_check",
      sql`${table.source} in ('escalation_decision', 'review_approval', 'push_conclusion', 'manual')`,
    ),
    statusCheck: check(
      "distilled_conclusions_status_check",
      sql`${table.status} in ('draft', 'confirmed', 'published')`,
    ),
    companyStatusIdx: index("distilled_conclusions_company_status_idx").on(
      table.companyId,
      table.status,
    ),
    companyIssueIdx: index("distilled_conclusions_company_issue_idx").on(
      table.companyId,
      table.issueId,
    ),
    companyPublishedIdx: index("distilled_conclusions_company_published_idx").on(
      table.companyId,
      table.publishedAt,
    ),
  }),
);

export type DistilledConclusionRow = typeof distilledConclusions.$inferSelect;
export type NewDistilledConclusionRow = typeof distilledConclusions.$inferInsert;
