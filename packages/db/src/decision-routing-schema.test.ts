import { getTableConfig } from "drizzle-orm/pg-core";
import { describe, expect, it } from "vitest";
import { decisionRoutingPolicies, frozenSpecApprovals } from "./schema/decision-routing.js";

type PgTable = Parameters<typeof getTableConfig>[0];

function column(table: PgTable, name: string) {
  return getTableConfig(table).columns.find((candidate) => candidate.name === name);
}

function columnIsNotNull(table: PgTable, name: string): boolean {
  return column(table, name)?.notNull ?? false;
}

function findIndex(table: PgTable, name: string) {
  return getTableConfig(table).indexes.find((candidate) => candidate.config.name === name);
}

function findCheck(table: PgTable, name: string) {
  return getTableConfig(table).checks.find((candidate) => candidate.name === name);
}

describe("decision routing schema", () => {
  it("defines decision_routing_policies with reviewer, implementer, and frozen-spec key", () => {
    const names = getTableConfig(decisionRoutingPolicies).columns.map((c) => c.name);
    for (const expected of [
      "id",
      "company_id",
      "project_id",
      "issue_id",
      "reviewer_agent_id",
      "implementer_agent_id",
      "frozen_spec_document_key",
      "escalation_allowed",
      "created_at",
      "updated_at",
    ]) {
      expect(names).toContain(expected);
    }

    expect(columnIsNotNull(decisionRoutingPolicies, "company_id")).toBe(true);
    expect(columnIsNotNull(decisionRoutingPolicies, "reviewer_agent_id")).toBe(true);
    expect(columnIsNotNull(decisionRoutingPolicies, "frozen_spec_document_key")).toBe(true);
    expect(columnIsNotNull(decisionRoutingPolicies, "escalation_allowed")).toBe(true);
    // Implementer and scope are optional; reviewer is not.
    expect(columnIsNotNull(decisionRoutingPolicies, "implementer_agent_id")).toBe(false);
    expect(columnIsNotNull(decisionRoutingPolicies, "project_id")).toBe(false);
    expect(columnIsNotNull(decisionRoutingPolicies, "issue_id")).toBe(false);
  });

  it("keeps at most one active policy per project and per issue", () => {
    const projectUq = findIndex(decisionRoutingPolicies, "decision_routing_policies_project_uq");
    expect(projectUq).toBeDefined();
    expect(projectUq?.config.unique).toBe(true);
    expect(projectUq?.config.where).toBeDefined();

    const issueUq = findIndex(decisionRoutingPolicies, "decision_routing_policies_issue_uq");
    expect(issueUq).toBeDefined();
    expect(issueUq?.config.unique).toBe(true);
    expect(issueUq?.config.where).toBeDefined();
  });

  it("defines frozen_spec_approvals with a source enum check", () => {
    const names = getTableConfig(frozenSpecApprovals).columns.map((c) => c.name);
    for (const expected of [
      "id",
      "company_id",
      "issue_id",
      "document_key",
      "revision_id",
      "approved_by_user_id",
      "source",
      "source_decision_id",
      "approved_at",
    ]) {
      expect(names).toContain(expected);
    }

    expect(columnIsNotNull(frozenSpecApprovals, "issue_id")).toBe(true);
    expect(columnIsNotNull(frozenSpecApprovals, "document_key")).toBe(true);
    expect(columnIsNotNull(frozenSpecApprovals, "revision_id")).toBe(true);
    expect(columnIsNotNull(frozenSpecApprovals, "approved_by_user_id")).toBe(true);
    expect(columnIsNotNull(frozenSpecApprovals, "source")).toBe(true);

    const sourceCheck = findCheck(frozenSpecApprovals, "frozen_spec_approvals_source_check");
    expect(sourceCheck).toBeDefined();

    const issueDocIdx = findIndex(frozenSpecApprovals, "frozen_spec_approvals_issue_doc_idx");
    expect(issueDocIdx).toBeDefined();
  });
});
