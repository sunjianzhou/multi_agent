import { describe, expect, it } from "vitest";
import { decideEscalationInputSchema, escalateToHumanInputSchema } from "./validators/decision-routing.js";

const issueId = "11111111-1111-4111-8111-111111111111";
const reviewerAgentId = "22222222-2222-4222-8222-222222222222";
const implementerAgentId = "33333333-3333-4333-8333-333333333333";
const decisionId = "44444444-4444-4444-8444-444444444444";

describe("decision-routing validators", () => {
  it("rejects escalateToHumanInput with an empty options array", () => {
    const result = escalateToHumanInputSchema.safeParse({
      issueId,
      conflictSummary: "conflict",
      options: [],
      reviewerAgentId,
      implementerAgentId,
    });
    expect(result.success).toBe(false);
  });

  it("rejects escalateToHumanInput when an option has empty specText", () => {
    const result = escalateToHumanInputSchema.safeParse({
      issueId,
      conflictSummary: "conflict",
      options: [{ id: "a", label: "A", specText: "   " }],
      reviewerAgentId,
      implementerAgentId,
    });
    expect(result.success).toBe(false);
  });

  it("accepts a well-formed escalateToHumanInput", () => {
    const result = escalateToHumanInputSchema.safeParse({
      issueId,
      conflictSummary: "conflict",
      options: [{ id: "a", label: "A", description: null, specText: "new spec" }],
      reviewerAgentId,
      implementerAgentId,
    });
    expect(result.success).toBe(true);
  });

  it("accepts a well-formed decideEscalationInput", () => {
    const result = decideEscalationInputSchema.safeParse({
      decisionId,
      optionId: "a",
    });
    expect(result.success).toBe(true);
  });
});
