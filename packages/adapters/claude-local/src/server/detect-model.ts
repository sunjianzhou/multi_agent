/**
 * Detect the current model/provider routing from the local Claude Code config.
 *
 * Reads ~/.claude/settings.json and extracts the `env` block that Claude Code
 * would use at launch. ccSwitch (and other provider switchers) write their
 * current routing there — ANTHROPIC_BASE_URL / ANTHROPIC_AUTH_TOKEN /
 * ANTHROPIC_MODEL — so this lets the UI show what the agent will follow when
 * `followLocalRouting` is enabled.
 */

import { readFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";

export interface DetectedClaudeRouting {
  /** Model name from ANTHROPIC_MODEL, or "" when routing is decided upstream. */
  model: string;
  /** Human-readable provider/routing label derived from ANTHROPIC_BASE_URL. */
  provider: string;
  /** Where the detection came from. */
  source: string;
  candidates?: string[];
}

const SOURCE = "~/.claude/settings.json";
const CCSWITCH_ROUTING_PROXY_HOSTS = new Set(["127.0.0.1:15721", "localhost:15721"]);

function inferProviderFromBaseUrl(baseUrl: string | undefined): string {
  if (!baseUrl) return "anthropic";
  if (baseUrl.includes("api.anthropic.com")) return "anthropic";
  if (CCSWITCH_ROUTING_PROXY_HOSTS.has(baseUrl.replace(/^https?:\/\//, "").replace(/\/.*$/, ""))) {
    return "ccSwitch (local routing)";
  }
  try {
    return new URL(baseUrl).hostname;
  } catch {
    return "unknown";
  }
}

/**
 * Parse the current routing from raw settings.json content.
 * Returns null when the content is malformed or carries no relevant env.
 */
export function parseClaudeModelFromConfig(content: string): DetectedClaudeRouting | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(content);
  } catch {
    return null;
  }
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) return null;

  const env = (parsed as Record<string, unknown>).env;
  if (typeof env !== "object" || env === null || Array.isArray(env)) return null;
  const envRecord = env as Record<string, unknown>;

  const baseUrl = typeof envRecord.ANTHROPIC_BASE_URL === "string" ? envRecord.ANTHROPIC_BASE_URL : undefined;
  const model = typeof envRecord.ANTHROPIC_MODEL === "string" ? envRecord.ANTHROPIC_MODEL.trim() : "";
  const hasAuth =
    typeof envRecord.ANTHROPIC_AUTH_TOKEN === "string" ||
    typeof envRecord.ANTHROPIC_API_KEY === "string";

  if (!baseUrl && !model && !hasAuth) return null;

  return {
    model,
    provider: inferProviderFromBaseUrl(baseUrl),
    source: SOURCE,
  };
}

/**
 * Read the local Claude Code settings file and return the current routing,
 * or null when the file is missing/malformed or carries no relevant env.
 */
export async function detectModel(
  configPath?: string,
): Promise<DetectedClaudeRouting | null> {
  const filePath = configPath ?? join(homedir(), ".claude", "settings.json");
  let content: string;
  try {
    content = await readFile(filePath, "utf-8");
  } catch {
    return null;
  }
  return parseClaudeModelFromConfig(content);
}
