import { mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { detectModel, parseClaudeModelFromConfig } from "./detect-model.js";

describe("parseClaudeModelFromConfig", () => {
  it("detects a direct Anthropic routing", () => {
    const content = JSON.stringify({
      env: { ANTHROPIC_BASE_URL: "https://api.anthropic.com", ANTHROPIC_MODEL: "claude-sonnet-5-5" },
    });
    expect(parseClaudeModelFromConfig(content)).toEqual({
      model: "claude-sonnet-5-5",
      provider: "anthropic",
      source: "~/.claude/settings.json",
    });
  });

  it("detects ccSwitch local routing without a model", () => {
    const content = JSON.stringify({
      env: { ANTHROPIC_BASE_URL: "http://127.0.0.1:15721", ANTHROPIC_AUTH_TOKEN: "sk-x" },
    });
    expect(parseClaudeModelFromConfig(content)).toEqual({
      model: "",
      provider: "ccSwitch (local routing)",
      source: "~/.claude/settings.json",
    });
  });

  it("falls back to the base URL hostname for an unknown provider", () => {
    const content = JSON.stringify({
      env: { ANTHROPIC_BASE_URL: "https://api.deepseek.com", ANTHROPIC_MODEL: "deepseek-chat" },
    });
    expect(parseClaudeModelFromConfig(content)).toEqual({
      model: "deepseek-chat",
      provider: "api.deepseek.com",
      source: "~/.claude/settings.json",
    });
  });

  it("defaults the provider to anthropic when only auth is present", () => {
    const content = JSON.stringify({ env: { ANTHROPIC_AUTH_TOKEN: "sk-y" } });
    expect(parseClaudeModelFromConfig(content)).toEqual({
      model: "",
      provider: "anthropic",
      source: "~/.claude/settings.json",
    });
  });

  it.each([
    JSON.stringify({}),
    JSON.stringify({ env: { FOO: "bar" } }),
    JSON.stringify({ env: {} }),
    "{ not valid json",
    "",
  ])("returns null when there is no relevant routing (%j)", (content) => {
    expect(parseClaudeModelFromConfig(content)).toBeNull();
  });
});

describe("detectModel", () => {
  it("reads a settings file path and returns the routing", async () => {
    const dir = await mkdtemp(join(tmpdir(), "claude-settings-"));
    const file = join(dir, "settings.json");
    await writeFile(
      file,
      JSON.stringify({ env: { ANTHROPIC_BASE_URL: "https://api.anthropic.com", ANTHROPIC_MODEL: "claude-opus-5-5" } }),
      "utf-8",
    );

    expect(await detectModel(file)).toEqual({
      model: "claude-opus-5-5",
      provider: "anthropic",
      source: "~/.claude/settings.json",
    });
  });

  it("returns null when the file does not exist", async () => {
    expect(await detectModel("/nonexistent/claude/settings.json")).toBeNull();
  });
});
