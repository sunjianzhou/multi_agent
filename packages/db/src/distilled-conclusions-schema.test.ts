import { getTableConfig } from "drizzle-orm/pg-core";
import { describe, expect, it } from "vitest";
import { distilledConclusions } from "./schema/distilled-conclusions.js";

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

describe("distilled conclusions schema", () => {
  it("defines distilled_conclusions with the four fixed fields and traceability columns", () => {
    const names = getTableConfig(distilledConclusions).columns.map((c) => c.name);
    for (const expected of [
      "id",
      "company_id",
      "issue_id",
      "project_id",
      "topic",
      "disagreement",
      "human_decision",
      "final_conclusion",
      "source",
      "source_agent_id",
      "source_decision_id",
      "source_record_requirement_id",
      "status",
      "confirmed_by_user_id",
      "confirmed_at",
      "published_at",
      "main_agent_notified_at",
      "created_at",
      "updated_at",
    ]) {
      expect(names).toContain(expected);
    }

    expect(columnIsNotNull(distilledConclusions, "company_id")).toBe(true);
    expect(columnIsNotNull(distilledConclusions, "topic")).toBe(true);
    expect(columnIsNotNull(distilledConclusions, "final_conclusion")).toBe(true);
    expect(columnIsNotNull(distilledConclusions, "source")).toBe(true);
    expect(columnIsNotNull(distilledConclusions, "status")).toBe(true);
    // disagreement and humanDecision are optional.
    expect(columnIsNotNull(distilledConclusions, "disagreement")).toBe(false);
    expect(columnIsNotNull(distilledConclusions, "human_decision")).toBe(false);
  });

  it("defines source/status enum checks and status/issue indexes", () => {
    const sourceCheck = findCheck(distilledConclusions, "distilled_conclusions_source_check");
    expect(sourceCheck).toBeDefined();
    const statusCheck = findCheck(distilledConclusions, "distilled_conclusions_status_check");
    expect(statusCheck).toBeDefined();

    expect(findIndex(distilledConclusions, "distilled_conclusions_company_status_idx")).toBeDefined();
    expect(findIndex(distilledConclusions, "distilled_conclusions_company_issue_idx")).toBeDefined();
  });
});
