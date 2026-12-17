import { describe, expect, it } from "vitest";
import { getConfigSchema } from "./config-schema.js";

describe("claude-local config schema", () => {
  it("exposes a followLocalRouting toggle", () => {
    const field = getConfigSchema().fields.find((f) => f.key === "followLocalRouting");
    expect(field).toMatchObject({ key: "followLocalRouting", type: "toggle" });
  });
});
