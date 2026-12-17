import { describe, expect, it } from "vitest";
import {
  confirmConclusionInputSchema,
  recordConclusionInputSchema,
} from "./validators/distillation.js";

describe("distillation validators", () => {
  it("recordConclusionInputSchema requires non-empty topic and finalConclusion", () => {
    expect(() => recordConclusionInputSchema.parse({ topic: "", finalConclusion: "x" })).toThrow();
    expect(() => recordConclusionInputSchema.parse({ topic: "t", finalConclusion: "  " })).toThrow();
    expect(() => recordConclusionInputSchema.parse({ topic: "t", finalConclusion: "x" })).not.toThrow();
  });

  it("allows optional disagreement and humanDecision (nullable)", () => {
    const parsed = recordConclusionInputSchema.parse({
      topic: "t",
      finalConclusion: "x",
      disagreement: null,
      humanDecision: null,
    });
    expect(parsed.disagreement).toBeNull();
    expect(parsed.humanDecision).toBeNull();
  });

  it("confirmConclusionInputSchema accepts partial updates but rejects an empty finalConclusion", () => {
    expect(() => confirmConclusionInputSchema.parse({ finalConclusion: "" })).toThrow();
    expect(confirmConclusionInputSchema.parse({ topic: "new" }).topic).toBe("new");
  });
});
