# Claude Code ccSwitch 透传（followLocalRouting + detectModel）实施计划

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 让 `claude_local` agent 能「跟随 ccSwitch 当前路由」——加一个 `followLocalRouting` 开关跳过默认模型注入，并给 `claude_local` 补上 `detectModel` 实现，从 `~/.claude/settings.json` 读出当前路由供 UI 展示。

**Architecture:** 复用仓库已有的 `detectModel` 基础设施（`ServerAdapterModule.detectModel` 钩子 → `server/src/adapters/registry.ts:detectAdapterModel` → 路由 `GET /companies/:companyId/adapters/:type/detect-model` → UI「Detect model」按钮）。`followLocalRouting` 走 adapter 声明式配置（`getConfigSchema` 的 `toggle` 字段 → `adapterSchemaValues` → `buildClaudeLocalConfig` → `adapterConfig.followLocalRouting` → `resolveClaudeModel` 早退返回空串）。

**Tech Stack:** TypeScript + vitest。只动 `packages/adapters/claude-local` 和 `server/src/adapters/registry.ts`（模块边界内）。

**Spec:** `docs/superpowers/specs/2026-12-17-claude-local-ccswitch-passthrough-design.md`

## Global Constraints

- 行为留在 owning module：`detectModel` 解析逻辑放 `packages/adapters/claude-local/src/server/`，server 侧只在 registry 里接线（AGENTS.md 规则 4）。
- 严格 TDD：每个行为先写失败测试再实现（AGENTS.md 规则 10 + superpowers:test-driven-development）。
- 提交信息以 `Co-Authored-By: Claude Opus 5 <noreply@anthropic.com>` 结尾。
- 验证用最小检查：`pnpm --filter @paperclipai/adapter-claude-local exec vitest run`（adapter）+ `pnpm --filter @paperclipai/server exec vitest run src/adapters/registry.test.ts`（registry 接线）。

## Review Focus

1. ccSwitch 路由模式下 settings.json 只有 `ANTHROPIC_BASE_URL=http://127.0.0.1:15721`、没有 `ANTHROPIC_MODEL` —— `detectModel` 仍返回可用结果（provider 表明是 ccSwitch 本地路由，model 可为空）。
2. settings.json 缺失或没有 `env` 块 —— `detectModel` 返回 `null`（不崩），UI 显示「未检测到配置」。
3. settings.json 是非法 JSON —— `detectModel` 返回 `null`（不崩）。
4. `followLocalRouting` 开启且 agent 显式设了 `model` 或 `env.ANTHROPIC_MODEL` —— 仍返回空串（开关权威，覆盖默认与显式）。
5. `followLocalRouting` 开启且同时有 Bedrock/Vertex 标志 —— 返回空串（不落入 provider 默认分支）。

---

### Task 1: `followLocalRouting` 透传开关

**Files:**
- Modify: `packages/adapters/claude-local/src/index.ts`（`resolveClaudeModel` 加第三参数 + 更新 doc）
- Modify: `packages/adapters/claude-local/src/server/config-schema.ts`（新增 `toggle` 字段）
- Modify: `packages/adapters/claude-local/src/ui/build-config.ts`（映射 `adapterSchemaValues.followLocalRouting`）
- Modify: `packages/adapters/claude-local/src/server/execute.ts`（约 516 行，传 `config.followLocalRouting`）
- Modify: `packages/adapters/claude-local/src/server/acp.ts`（约 143 行，传 `config.followLocalRouting`）
- Test: `packages/adapters/claude-local/src/index.test.ts`、`packages/adapters/claude-local/src/server/config-schema.test.ts`（若不存在则新建）、`packages/adapters/claude-local/src/ui/build-config.test.ts`

**Interfaces:**
- Produces: `resolveClaudeModel(model: unknown, env: Record<string, unknown> = {}, followLocalRouting = false): string` —— `followLocalRouting` 为 true 时立即返回 `""`。
- Produces: `adapterConfig.followLocalRouting: boolean`（经 `getConfigSchema` 的 `followLocalRouting` toggle 字段 + `buildClaudeLocalConfig` 写入）。
- Consumes: `ConfigFieldSchema.type` 支持 `"toggle"`（`packages/adapter-utils/src/types.ts:468`），无需改 adapter-utils。

- [ ] **Step 1: 写失败测试（`resolveClaudeModel`）**

在 `index.test.ts` 追加：

```ts
it("followLocalRouting returns empty model, overriding default and explicit", () => {
  expect(resolveClaudeModel(undefined, {}, true)).toBe("");
  expect(resolveClaudeModel("claude-sonnet-5-5", {}, true)).toBe("");
  expect(resolveClaudeModel(undefined, { ANTHROPIC_MODEL: "deepseek-chat" }, true)).toBe("");
  expect(resolveClaudeModel(undefined, { CLAUDE_CODE_USE_BEDROCK: "1" }, true)).toBe("");
});
```

- [ ] **Step 2: 运行确认失败**

Run: `pnpm --filter @paperclipai/adapter-claude-local exec vitest run src/index.test.ts`
Expected: FAIL —— 现在返回 `claude-opus-5-5` / 显式值 / provider 默认。

- [ ] **Step 3: 实现 `resolveClaudeModel` 第三参数**

在 `resolveClaudeModel` 函数体最前面（解析 configured 之前）加：

```ts
if (followLocalRouting) return "";
```

- [ ] **Step 4: 运行确认通过**

Run: `pnpm --filter @paperclipai/adapter-claude-local exec vitest run src/index.test.ts`
Expected: PASS。

- [ ] **Step 5: 写失败测试（schema + build-config）**

`config-schema.test.ts`：断言 `getConfigSchema().fields` 含 `{ key: "followLocalRouting", type: "toggle" }`。
`build-config.test.ts`：断言 `buildClaudeLocalConfig({ ...base, adapterSchemaValues: { followLocalRouting: true } })` 返回对象含 `followLocalRouting: true`；未设时为 `undefined`。

- [ ] **Step 6: 运行确认失败**

Run: `pnpm --filter @paperclipai/adapter-claude-local exec vitest run src/server/config-schema.test.ts src/ui/build-config.test.ts`
Expected: FAIL —— 字段/映射不存在。

- [ ] **Step 7: 实现字段 + 映射**

`config-schema.ts` 的 `fields` 数组加：

```ts
{
  key: "followLocalRouting",
  label: "Follow local Claude Code routing (ccSwitch)",
  type: "toggle",
  default: false,
  hint: "Do not inject a model; let Claude Code read its own ~/.claude/settings.json (e.g. ccSwitch's current routing).",
},
```

`buildClaudeLocalConfig` 里（`ac.timeoutSec = 0` 附近）加：

```ts
if (v.adapterSchemaValues?.followLocalRouting) ac.followLocalRouting = true;
```

- [ ] **Step 8: 运行确认通过**

Run: `pnpm --filter @paperclipai/adapter-claude-local exec vitest run src/server/config-schema.test.ts src/ui/build-config.test.ts`
Expected: PASS。

- [ ] **Step 9: 接线两处调用点**

`execute.ts`：`const model = resolveClaudeModel(config.model, modelEnv, config.followLocalRouting === true);`
`acp.ts`：`const model = resolveClaudeModel(config.model, { ...inheritedEnv, ...env }, config.followLocalRouting === true);`

- [ ] **Step 10: 运行全套 + typecheck**

Run: `pnpm --filter @paperclipai/adapter-claude-local exec vitest run && pnpm --filter @paperclipai/adapter-claude-local run typecheck`
Expected: 全绿。

- [ ] **Step 11: 提交**

```bash
git add packages/adapters/claude-local
git commit -m "feat(claude-local): add followLocalRouting passthrough for ccSwitch"
```

---

### Task 2: `detectModel` 自动感知

**Files:**
- Create: `packages/adapters/claude-local/src/server/detect-model.ts`
- Modify: `packages/adapters/claude-local/src/server/index.ts`（导出 `detectModel`）
- Modify: `server/src/adapters/registry.ts`（import + 给 `claudeLocalAdapter` 加 `detectModel`）
- Test: `packages/adapters/claude-local/src/server/detect-model.test.ts`、`server/src/adapters/registry.test.ts`（追加一条）

**Interfaces:**
- Produces: `detectModel(configPath?: string): Promise<{ model: string; provider: string; source: string; candidates?: string[] } | null>`（符合 `ServerAdapterModule.detectModel` 签名）。
- Consumes: `~/.claude/settings.json` 的 `env.ANTHROPIC_MODEL` / `ANTHROPIC_BASE_URL` / `ANTHROPIC_AUTH_TOKEN` / `ANTHROPIC_API_KEY`；provider 从 base URL 主机名推断，特判 ccSwitch 本地代理 `127.0.0.1:15721` 与 `api.anthropic.com`。

- [ ] **Step 1: 写失败测试（`parseClaudeModelFromConfig`）**

`detect-model.test.ts`，导出并测试一个纯函数 `parseClaudeModelFromConfig(content: string)`：

```ts
// 直连 Anthropic
parseClaudeModelFromConfig(JSON.stringify({ env: { ANTHROPIC_BASE_URL: "https://api.anthropic.com", ANTHROPIC_MODEL: "claude-sonnet-5-5" } }))
  // → { model: "claude-sonnet-5-5", provider: "anthropic", source: "~/.claude/settings.json" }

// ccSwitch 本地路由，无 model
parseClaudeModelFromConfig(JSON.stringify({ env: { ANTHROPIC_BASE_URL: "http://127.0.0.1:15721", ANTHROPIC_AUTH_TOKEN: "sk-x" } }))
  // → { model: "", provider: "ccSwitch (local routing)", source: "~/.claude/settings.json" }

// 无 env 块 / 非法 JSON / 无相关字段 → null
```

- [ ] **Step 2: 运行确认失败**

Run: `pnpm --filter @paperclipai/adapter-claude-local exec vitest run src/server/detect-model.test.ts`
Expected: FAIL —— 文件/函数不存在。

- [ ] **Step 3: 实现 `detect-model.ts`**

`detectModel(configPath?)` 用 `readFile(homedir()/.claude/settings.json)`，catch 返回 `null`；`parseClaudeModelFromConfig` 用 `JSON.parse`（catch 返回 `null`），抽 `env.ANTHROPIC_MODEL`（缺省空串）、`env.ANTHROPIC_BASE_URL`、auth token/key 存在性。provider 推断：base URL 含 `127.0.0.1:15721`/`localhost:15721` → `"ccSwitch (local routing)"`；含 `api.anthropic.com` → `"anthropic"`；否则取 base URL 的 hostname。无任何 `env` 字段时返回 `null`。

- [ ] **Step 4: 运行确认通过**

Run: `pnpm --filter @paperclipai/adapter-claude-local exec vitest run src/server/detect-model.test.ts`
Expected: PASS。

- [ ] **Step 5: 导出并接线 registry**

`server/index.ts` 加 `export { detectModel } from "./detect-model.js";`。
`registry.ts` import 后给 `claudeLocalAdapter`（约 323 行 `loginCapability` 附近）加 `detectModel: detectClaudeModel,`。

- [ ] **Step 6: 写失败测试（registry 接线）**

`registry.test.ts` 追加一条**结构性**断言：`type === "claude_local"` 的 module 暴露了 `detectModel` 函数（`typeof adapter.detectModel === "function"`）。不调用真实 `~/.claude/settings.json`（真实 home 读取由 adapter 包的 `detectModel(configPath)` 用临时文件覆盖，见 Task 2 Step 1/3）。

- [ ] **Step 7: 运行确认通过**

Run: `pnpm --filter @paperclipai/server exec vitest run src/adapters/registry.test.ts`
Expected: PASS。

- [ ] **Step 8: 运行两包全套 + typecheck**

Run: `pnpm --filter @paperclipai/adapter-claude-local exec vitest run && pnpm --filter @paperclipai/server exec vitest run src/adapters/registry.test.ts && pnpm --filter @paperclipai/adapter-claude-local run typecheck && pnpm --filter @paperclipai/server run typecheck`
Expected: 全绿。

- [ ] **Step 9: 提交**

```bash
git add packages/adapters/claude-local server/src/adapters/registry.ts
git commit -m "feat(claude-local): detect current model from ~/.claude/settings.json"
```
