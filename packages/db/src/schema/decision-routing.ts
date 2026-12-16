import { sql } from "drizzle-orm";
import {
  boolean,
  check,
  index,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import { agents } from "./agents.js";
import { companies } from "./companies.js";
import { decisions } from "./decisions.js";
import { documentRevisions } from "./document_revisions.js";
import { issues } from "./issues.js";
import { projects } from "./projects.js";

export const decisionRoutingPolicies = pgTable(
  "decision_routing_policies",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    companyId: uuid("company_id")
      .notNull()
      .references(() => companies.id, { onDelete: "cascade" }),
    projectId: uuid("project_id").references(() => projects.id, { onDelete: "cascade" }),
    issueId: uuid("issue_id").references(() => issues.id, { onDelete: "cascade" }),
    reviewerAgentId: uuid("reviewer_agent_id")
      .notNull()
      .references(() => agents.id, { onDelete: "cascade" }),
    implementerAgentId: uuid("implementer_agent_id").references(() => agents.id, {
      onDelete: "set null",
    }),
    frozenSpecDocumentKey: text("frozen_spec_document_key").notNull().default("frozen_spec"),
    escalationAllowed: boolean("escalation_allowed").notNull().default(true),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => ({
    projectUq: uniqueIndex("decision_routing_policies_project_uq")
      .on(table.projectId)
      .where(sql`${table.projectId} IS NOT NULL`),
    issueUq: uniqueIndex("decision_routing_policies_issue_uq")
      .on(table.issueId)
      .where(sql`${table.issueId} IS NOT NULL`),
    companyIdx: index("decision_routing_policies_company_idx").on(table.companyId),
  }),
);

export const frozenSpecApprovals = pgTable(
  "frozen_spec_approvals",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    companyId: uuid("company_id")
      .notNull()
      .references(() => companies.id, { onDelete: "cascade" }),
    issueId: uuid("issue_id")
      .notNull()
      .references(() => issues.id, { onDelete: "cascade" }),
    documentKey: text("document_key").notNull(),
    revisionId: uuid("revision_id")
      .notNull()
      .references(() => documentRevisions.id, { onDelete: "cascade" }),
    approvedByUserId: text("approved_by_user_id").notNull(),
    source: text("source").notNull(),
    sourceDecisionId: uuid("source_decision_id").references(() => decisions.id, {
      onDelete: "set null",
    }),
    approvedAt: timestamp("approved_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => ({
    issueDocIdx: index("frozen_spec_approvals_issue_doc_idx").on(
      table.companyId,
      table.issueId,
      table.documentKey,
      table.approvedAt,
    ),
    sourceCheck: check(
      "frozen_spec_approvals_source_check",
      sql`${table.source} in ('initial', 'escalation_decision')`,
    ),
  }),
);

export type DecisionRoutingPolicyRow = typeof decisionRoutingPolicies.$inferSelect;
export type NewDecisionRoutingPolicyRow = typeof decisionRoutingPolicies.$inferInsert;
export type FrozenSpecApprovalRow = typeof frozenSpecApprovals.$inferSelect;
export type NewFrozenSpecApprovalRow = typeof frozenSpecApprovals.$inferInsert;
