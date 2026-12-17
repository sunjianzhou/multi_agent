// @vitest-environment node

import { describe, expect, it } from "vitest";
import { codexReasoningEffortOptions } from "./codex-reasoning-effort";

describe("codexReasoningEffortOptions", () => {
  it.each(["gpt-6-astra", "gpt-6.1-sol", "gpt-6-sol", "gpt-5.6-sol", "gpt-5.6-terra"])("exposes only the supported %s reasoning efforts", (model) => {
    expect(codexReasoningEffortOptions(model)).toEqual([
      { value: "", label: "默认" },
      { value: "low", label: "低" },
      { value: "medium", label: "中" },
      { value: "high", label: "高" },
      { value: "xhigh", label: "超高" },
      { value: "max", label: "最高" },
      { value: "ultra", label: "极致" },
    ]);
  });

  it.each(["gpt-6-luna", "gpt-5.6-luna"])("caps %s at Max", (model) => {
    expect(codexReasoningEffortOptions(model).map((option) => option.value)).toEqual([
      "", "low", "medium", "high", "xhigh", "max",
    ]);
  });

  it("preserves the existing choices for other and manual models", () => {
    expect(codexReasoningEffortOptions("custom-model").map((option) => option.value)).toEqual([
      "",
      "minimal",
      "low",
      "medium",
      "high",
      "xhigh",
    ]);
  });
});
