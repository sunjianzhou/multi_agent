import { isValidBrowserCode } from "@paperclipai/shared";

/**
 * Clean up pasted authorization codes from mobile/desktop clipboards:
 * - Strip surrounding quotes/backticks and leading/trailing whitespace.
 * - Strip embedded line breaks (common when wrapping long codes on mobile).
 * - If the user pasted the full OAuth callback URL instead of just the code,
 *   extract the `code` query parameter (and `#state` if present).
 */
export function normalizeSubmittedBrowserCode(raw: string): string {
  const withoutNewlines = raw.replace(/[\r\n]+/g, "").trim();
  const unwrapped = withoutNewlines.replace(/^["'`]+|["'`]+$/g, "").trim();
  if (!unwrapped) return "";

  if (/^https?:\/\//i.test(unwrapped)) {
    try {
      const parsed = new URL(unwrapped);
      const code = parsed.searchParams.get("code")?.trim();
      if (code) {
        const stateFromQuery = parsed.searchParams.get("state")?.trim();
        const stateFromHash = parsed.hash.replace(/^#/, "").trim();
        const state = stateFromQuery || stateFromHash;
        return state && !code.includes("#") ? `${code}#${state}` : code;
      }
    } catch {
      // Fall through to raw string so validation reports the bad format.
    }
  }

  return unwrapped;
}

/**
 * Returns a user-facing inline validation error when a non-empty pasted or
 * submitted browser code cannot be sent to the login runner, or null if valid.
 */
export function validateSubmittedBrowserCode(raw: string): string | null {
  const normalized = normalizeSubmittedBrowserCode(raw);
  if (!normalized) {
    return "请从登录窗口粘贴授权码，然后重试。";
  }
  if (!isValidBrowserCode(normalized)) {
    return "这看起来不像授权码。请复制登录后显示的验证码并粘贴到此处。";
  }
  return null;
}

/** Strip surrounding whitespace and embedded newlines/tabs from a pasted API key. */
export function normalizeApiKeyInput(raw: string): string {
  return raw.replace(/[\r\n\t]+/g, "").trim();
}

export interface MismatchedApiKeyProvider {
  targetAdapterType: "claude_local" | "codex_local" | "grok_local" | "antigravity_runtime";
  detectedLabel: string;
}

/**
 * Detect obvious provider mismatches before submitting an API key so users
 * pasting an Anthropic, OpenAI, xAI, or Google AI Studio key into the wrong
 * provider get a 1-click fix.
 */
export function detectMismatchedApiKeyProvider(
  rawKey: string,
  currentAdapterType: string,
): MismatchedApiKeyProvider | null {
  const key = normalizeApiKeyInput(rawKey);
  if (key.length < 10) return null;

  if (key.startsWith("xai-") && currentAdapterType !== "grok_local") {
    return { targetAdapterType: "grok_local", detectedLabel: "xAI" };
  }
  if (key.startsWith("sk-ant-") && currentAdapterType !== "claude_local") {
    return { targetAdapterType: "claude_local", detectedLabel: "Anthropic" };
  }
  if (
    currentAdapterType !== "codex_local" &&
    (key.startsWith("sk-proj-") || (key.startsWith("sk-") && !key.startsWith("sk-ant-") && !key.startsWith("sk-or-")))
  ) {
    return { targetAdapterType: "codex_local", detectedLabel: "OpenAI" };
  }
  if (key.startsWith("AIza") && currentAdapterType !== "antigravity_runtime") {
    return { targetAdapterType: "antigravity_runtime", detectedLabel: "Antigravity" };
  }
  return null;
}

export interface ProviderApiKeysHelp {
  url: string;
  label: string;
  hint: string;
}

export function providerApiKeysHelp(adapterType: string): ProviderApiKeysHelp | null {
  switch (adapterType) {
    case "codex_local":
      return {
        url: "https://platform.openai.com/api-keys",
        label: "OpenAI API 密钥",
        hint: "请检查是否复制了完整的 sk-… 密钥、该密钥未被撤销，且项目密钥拥有模型访问权限。",
      };
    case "claude_local":
      return {
        url: "https://console.anthropic.com/settings/keys",
        label: "Anthropic API 密钥",
        hint: "请检查是否复制了完整的 sk-ant-… 密钥，且该密钥未被撤销。",
      };
    case "grok_local":
      return {
        url: "https://console.x.ai",
        label: "xAI API 密钥",
        hint: "请检查是否复制了完整的 xai-… 密钥，且该密钥未被撤销。",
      };
    case "gemini_local":
    case "antigravity_runtime":
      return {
        url: "https://aistudio.google.com/apikey",
        label: "Google AI Studio API 密钥",
        hint: "请检查是否复制了完整的 API 密钥，且该密钥处于启用状态。",
      };
    default:
      return null;
  }
}
