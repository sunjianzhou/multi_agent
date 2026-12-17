# 决策蒸馏（Phase 2）实现计划

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 实现 G3 决策蒸馏：把升级拍板、审批通过、子 agent 主动反馈三类来源提炼成固定 schema 的结构化结论，人确认后推送给主 agent（`metadata.isMainCoordinator`），并服务端硬隔离（主 agent 唤醒上下文只含结论，不读原始线程）。

**Architecture:** 新增 `distilled_conclusions` 表 + `distillation` 服务（record/confirm/publish/findMainAgent/derive）；钩进 Phase 1 的 `decideEscalation` 与审批路由；新增 `push_conclusion`/`record_decision` MCP 工具与 `distillation` 路由。草拟用结构化推导（无需模型 API）。

**Tech Stack:** TypeScript + Drizzle + Express 5 + vitest（沿用 Paperclip monorepo 既有约定）。

**Spec:** `docs/superpowers/specs/2026-12-17-decision-distillation-design.md`

## Global Constraints

- 所有结论记录 company-scoped；路由按 `rules/api-route-expectations.mdc` 校验 company 访问 + actor 权限 + 活动日志。
- 变更 schema/API 时同步 `packages/db`、`packages/shared`、`server`、`packages/mcp-server` 四层。
- 真实 `heartbeatService` 走懒加载 `await import()`（避免未构建的 `@paperclipai/plugin-sdk` 拖垮测试）。
- git 提交信息末尾带 `Co-Authored-By: Claude Opus 5 <noreply@anthropic.com>`。
- TDD：先写失败测试，再看它失败，再最小实现转绿。

## Review Focus

1. 发布结论时公司没有主 agent（`findMainAgent` 返回 null）——应跳过唤醒、不抛错。
2. 同一来源（source + sourceId）重复 `recordConclusion`——幂等，不重复写。
3. 确认一条已 published 的结论——幂等返回或冲突，不重复唤醒。
4. 跨公司确认（actor 无该公司权限）——被拒。
5. `confirmConclusion` 传空 `finalConclusion`——校验拒绝。

---

### Task 1: `distilled_conclusions` 表 + 迁移 + 共享类型/校验器

**Files:**
- Create: `packages/db/src/schema/distilled-conclusions.ts`
- Modify: `packages/db/src/schema/index.ts`（导出新表）
- Modify: `packages/shared/src/types/distillation.ts`（新建）
- Modify: `packages/shared/src/validators/distillation.ts`（新建）
- Modify: `packages/shared/src/index.ts`（导出类型 + 校验器）
- Test: `packages/db/src/distilled-conclusions-schema.test.ts`
- Test: `packages/shared/src/distillation.test.ts`

**Interfaces:**
- Produces: 表 `distilledConclusions`；类型 `DistilledConclusionSource`/`DistilledConclusionStatus`/`DistilledConclusion`/`RecordConclusionInput`/`ConfirmConclusionInput`；校验器 `recordConclusionInputSchema`/`confirmConclusionInputSchema`。

- [ ] **Step 1: 写失败测试** — db schema 测试断言 `distilled_conclusions` 表存在且关键列/索引就位；shared 测试断言 `recordConclusionInputSchema` 拒绝空 `topic`/空 `finalConclusion`、允许空 `disagreement`/`humanDecision`。

- [ ] **Step 2: 运行确认失败**（表不存在 / schema 未导出）。

- [ ] **Step 3: 实现** — 表结构（字段见设计 §4.1，`disagreement`/`humanDecision` 为 nullable，`sourceDecisionId`/`sourceRecordRequirementId` 为普通 nullable uuid 无 FK，`issueId`/`projectId`/`sourceAgentId` 带 FK set null）。类型与校验器同步。

- [ ] **Step 4: `pnpm db:generate`** 生成迁移 + 运行测试转绿。

- [ ] **Step 5: Commit**

---

### Task 2: `distillation` 服务核心

**Files:**
- Create: `server/src/services/distillation.ts`
- Test: `server/src/__tests__/distillation.test.ts`

**Interfaces:**
- Produces:
  - `findMainAgent(db, companyId): Promise<{ id: string } | null>` — 查 `agents.metadata->>'isMainCoordinator' = 'true'`。
  - `recordConclusion(db, companyId, input: RecordConclusionInput & { source: DistilledConclusionSource; projectId?: string | null; sourceAgentId?: string | null; sourceDecisionId?: string | null; sourceRecordRequirementId?: string | null }, opts?: { autoPublish?: boolean; confirmedByUserId?: string | null }): Promise<DistilledConclusion>` — 写行；`autoPublish` 时置 `confirmed+published` 并唤醒主 agent（无主 agent 则跳过）。
  - `confirmAndPublishConclusion(db, companyId, conclusionId, input: ConfirmConclusionInput, actor: { userId: string }, deps?: { wakeMainAgent?: (args) => Promise<unknown> }): Promise<DistilledConclusion>` — 人确认/修改四字段 → published → 唤醒主 agent。
  - `deriveEscalationConclusion(decision: { title; body; options: Array<{id;label}> }, optionId: string, specBody: string): RecordConclusionInput`。
  - `deriveReviewApprovalConclusion(item: RecordRequirementDto): RecordConclusionInput`。
- Consumes: Task 1 的表/类型/校验器。

- [ ] **Step 1: 写失败测试** — 用真实 embedded Postgres + 注入 `wakeMainAgent` spy：① `recordConclusion`（draft）落库四字段 + 溯源字段；② `confirmAndPublishConclusion` 由人确认后 published 且 spy 收到主 agent id；③ 无主 agent 时发布不抛错、`mainAgentNotifiedAt` 保持 null；④ 同 source+sourceId 重复 record 幂等；⑤ 已 published 再 confirm 幂等（不二次唤醒）；⑥ 空 `finalConclusion` 被拒。

- [ ] **Step 2: 运行确认失败**（模块不存在）。

- [ ] **Step 3: 实现** — 懒加载 `heartbeatService`；`wakeMainAgent` 默认 = `heartbeatService(db).wakeup(mainAgentId, { source:"on_demand", triggerDetail:"system", reason:"distilled_conclusion", payload:{ conclusionId, topic, humanDecision, finalConclusion }, contextSnapshot:{ source:"distilled_conclusion" } })`。

- [ ] **Step 4: 运行测试转绿**。

- [ ] **Step 5: Commit**

---

### Task 3: 钩进 `decideEscalation`（升级拍板 → 结论）

**Files:**
- Modify: `server/src/services/decision-routing.ts`
- Test: `server/src/__tests__/decision-routing.test.ts`（扩展）

**Interfaces:**
- Consumes: Task 2 的 `recordConclusion`/`deriveEscalationConclusion`。

- [ ] **Step 1: 写失败测试** — 在现有 `decideEscalation freezes...` 测试末尾断言：调用后 `distilled_conclusions` 出现一条 `source="escalation_decision"`、`status="published"` 的结论，四字段正确（topic=decision title、humanDecision=所选 option label、finalConclusion=spec body、sourceDecisionId=decisionId）。

- [ ] **Step 2: 运行确认失败**（无结论行）。

- [ ] **Step 3: 实现** — `decideEscalation` 在 release/wake 之后调用 `deriveEscalationConclusion` + `recordConclusion(..., { autoPublish: true, confirmedByUserId: approvedByUserId, sourceDecisionId })`。

- [ ] **Step 4: 运行测试转绿（decision-routing 全文件）**。

- [ ] **Step 5: Commit**

---

### Task 4: `distillation` 路由

**Files:**
- Create: `server/src/routes/distillation.ts`
- Modify: `server/src/app.ts`（注册 `distillationRoutes(db)`）
- Test: `server/src/__tests__/distillation-routes.test.ts`

**Interfaces:**
- Consumes: Task 2 服务；`assertBoard`/`assertCompanyAccess`（`./authz.js`）。

- [ ] **Step 1: 写失败测试** — 用 mock 服务注入：① `GET /companies/:companyId/conclusions` 转发 + 200；② `POST /companies/:companyId/conclusions/:id/confirm` 仅 board、转发 `{...body}` + actor；agent 调 confirm → 403；③ `GET /companies/:companyId/issues/:issueId/conclusions` 转发。

- [ ] **Step 2: 运行确认失败**（路由不存在）。

- [ ] **Step 3: 实现** — body schema 用 `confirmConclusionInputSchema`；confirm 端点 `assertBoard`；list 端点 company access + 分页/过滤（issue/status）。

- [ ] **Step 4: 运行测试转绿**。

- [ ] **Step 5: Commit**

---

### Task 5: 钩进审批路由（审批通过 → 结论）

**Files:**
- Modify: `server/src/routes/coordination.ts`（`review-decision` 端点）
- Modify: `server/src/services/distillation.ts`（如需 `recordReviewApprovalConclusion` 辅助）
- Test: `server/src/__tests__/coordination-distillation.test.ts`

**Interfaces:**
- Consumes: Task 2 的 `recordConclusion`/`deriveReviewApprovalConclusion`。

- [ ] **Step 1: 写失败测试** — 断言：`decideRecordReview` 返回 `reviewPhase==="approved"` 且 `lastReviewedByUserId` 非空时，路由写一条 `source="review_approval"` 且 published 的结论；`lastReviewedByAgentId` 时写 draft（不自动发布）。用 mock 服务 `decideRecordReview` + 真实 `recordConclusion`（或 spy）。

- [ ] **Step 2: 运行确认失败**。

- [ ] **Step 3: 实现** — 在 `coordination.ts` review-decision 端点 `decideRecordReview` 返回后、`res.json` 前，条件调用蒸馏记录；agent reviewer 时 draft、human reviewer 时 autoPublish。

- [ ] **Step 4: 运行测试转绿**。

- [ ] **Step 5: Commit**

---

### Task 6: MCP 工具 `push_conclusion` + `record_decision`

**Files:**
- Modify: `packages/mcp-server/src/tools.ts`
- Test: `packages/mcp-server/src/distillation-tools.test.ts`

**Interfaces:**
- Consumes: Task 1 的 `recordConclusionInputSchema`。

- [ ] **Step 1: 写失败测试** — 断言两个工具注册且：`push_conclusion({companyId, issueId?, topic, disagreement?, humanDecision?, finalConclusion})` 打 `POST /companies/:companyId/conclusions`（或约定的记录端点）；`record_decision` 是别名（同 body）。

- [ ] **Step 2: 运行确认失败**（工具未注册）。

- [ ] **Step 3: 实现** — 用 `makeTool` 注册，body 走 `recordConclusionInputSchema`；`record_decision` 复用同一 handler。

- [ ] **Step 4: 运行测试转绿 + mcp-server `tsc --noEmit`**。

- [ ] **Step 5: Commit**

---

### Task 7: 真实引擎 E2E（升级拍板 → 结论 → 主 agent 唤醒）

**Files:**
- Create: `server/src/__tests__/distillation-e2e.test.ts`

**Interfaces:**
- Consumes: Task 3（`decideEscalation` 自动蒸馏）+ Task 2（`findMainAgent` + 唤醒）。

- [ ] **Step 1: 写失败测试** — 镜像 `decision-routing-e2e.test.ts` 种子，额外给主 agent 打 `metadata.isMainCoordinator=true` 并配实现 agent。真实 `escalateToHuman` + `decideEscalation`（注入 `wakeImplementer` spy）；断言：升级拍板后 `distilled_conclusions` 出现一条 published 结论，且 `mainAgentNotifiedAt` 非空、`findMainAgent` 命中主 agent（唤醒 spy 或 `agent_wakeup_requests` 行）。

- [ ] **Step 2: 运行确认失败**。

- [ ] **Step 3: 实现**（若 Task 3 已覆盖则主要补 E2E 断言 + 主 agent 唤醒的集成验证）。

- [ ] **Step 4: 运行测试转绿 + server `typecheck`**。

- [ ] **Step 5: Commit**

---

## Self-Review

- **Spec 覆盖**：设计 §4.1（表）→ Task 1；§4.2（服务）→ Task 2；§4.3 触发 ① 升级 → Task 3、② 审批 → Task 5、③ 主动反馈 → Task 6；§4.4（路由）→ Task 4；§4.5（MCP）→ Task 6；§4.6（主 agent 订阅 + 硬隔离）→ Task 2/7。全覆盖。
- **类型一致性**：`DistilledConclusionSource`/`Status`、`RecordConclusionInput`/`ConfirmConclusionInput` 在 Task 1 定义，Task 2/3/4/5/6 复用，命名一致。
- **Review Focus 落点**：#1（无主 agent）→ Task 2 测试③；#2（幂等）→ Task 2 测试④；#3（重复 publish）→ Task 2 测试⑤；#4（跨公司）→ Task 4 测试；#5（空 finalConclusion）→ Task 1 + Task 2 测试⑥。
