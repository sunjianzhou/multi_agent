# 决策路由核心（Phase 0 + Phase 1）实施计划

> **给执行者（agentic workers）：** 必用子技能：用 superpowers:subagent-driven-development（推荐）或 superpowers:executing-plans 来逐任务实现本计划。步骤用 `- [ ]` 复选框语法跟踪进度。

**目标：** 把 Paperclip fork 进本仓库，并实现"决策路由核心"后端——跑通「策划 / 开发 / 人」的闭环：冻结原型、同行评审（打回）、升级给人拍板——通过 REST 与 MCP 暴露。

**架构：** 复用 Paperclip 已有的 `coordination` 评审引擎（`requestRecordReview`/`decideRecordReview`、`record_requirements.reviewPhase`、`approvedSnapshot`）和 `decisions` 决策引擎（`decisionService.create/decide`、`continuationPolicy`、决策 effects）作为底座。在其上加一层薄薄的 `decision-routing`（一个 schema 模块、一个服务、一个路由文件、几个 MCP 工具），把三者接成「人最高 / agent 平级否决 / 有更好见解时升级给人」的流程；冻结原型存成"人类批准过的 issue 文档修订"。

**技术栈：** TypeScript、Node/Express 5、Drizzle ORM + PGlite/Postgres、pnpm monorepo、zod 校验、vitest、MCP SDK（`@modelcontextprotocol/sdk`）。

**规格：** `docs/superpowers/specs/2026-12-16-multi-agent-collaboration-platform-design.md`（第 5、6.2、7、9 节）。

## 全局约束

- Node 20+；pnpm 9.15+（见 Paperclip 根目录 `package.json`/`.nvmrc`）。
- TypeScript 严格模式；zod schema 沿用 `packages/shared/src/validators/*` 的既有写法，Drizzle 表沿用 `packages/db/src/schema/*` 的既有写法。
- 测试用 vitest，放在 `src/__tests__/*.test.ts`，沿用仓库既有测试风格（参见 `server/src/__tests__/adapter-registry.test.ts`、`packages/mcp-server/src/tools.test.ts`）。
- 冻结原型文档 key 默认 `frozen_spec`（可按策略配置）。
- 升级**绝不自动恢复**：创建升级 decision 时用 `continuationPolicy: "none"`、显式远期 `expiresAt`，且绝不把"过期"当成"释放"。释放只发生在 `decideEscalation` 里。
- 护栏是服务端强约束、不是只靠 prompt：agent 角色永远不能直接写冻结原型文档、也不能拍板升级；只有「升级→拍板」这条路径（人类）能改冻结原型。

## 评审关注点（Review Focus）

最容易咬到使用者的五类输入，各自配上钉死它的测试（加到对应任务里）：

1. **某个 agent 直接写了冻结原型文档。** 非人类角色走冻结原型写路径必须被 `forbidden` 拒绝。→ 任务 3 的测试「agent 不能直接写冻结原型」。
2. **选了某个升级选项，却没有真正冻结该选项的方案。** `decideEscalation` 之后，当前冻结原型必须等于所选选项的 `specText`。→ 任务 5 的测试「decideEscalation 冻结所选方案」。
3. **升级超时后静默按旧方案继续。** 过期的升级 decision 必须让 issue 保持 blocked、冻结原型不变。→ 任务 4 的测试「过期升级不释放、不改冻结原型」。
4. **被唤醒的是验收 agent（策划）而不是实现 agent（开发）。** `decideEscalation` 之后，唤醒要排给 `implementerAgentId`，不是 `reviewerAgentId`。→ 任务 5 的测试「decideEscalation 唤醒实现 agent」。
5. **非验收 agent 打回/通过了评审。** `request_changes`/`approve_review` 对非指定验收 agent（`reviewerAgentId`）以及自评都必须拒绝。→ 任务 7 的测试「非验收 agent 不能决定评审」。

---

## 文件结构

- 新建：`packages/db/src/schema/decision-routing.ts` —— `decisionRoutingPolicies` 与 `frozenSpecApprovals` 两张表。
- 新建：`packages/shared/src/types/decision-routing.ts` —— `DecisionRoutingPolicy`、`FrozenSpecOption`、`EscalateToHumanInput`、`DecideEscalationInput`、`FrozenSpecView`。
- 新建：`packages/shared/src/validators/decision-routing.ts` —— `escalateToHumanInputSchema`、`decideEscalationInputSchema`。
- 新建：`server/src/services/decision-routing.ts` —— `resolveDecisionRoutingPolicy`、`getCurrentFrozenSpec`、`assertFrozenSpecWritableByActor`、`escalateToHuman`、`decideEscalation`。
- 新建：`server/src/routes/decision-routing.ts` —— REST 端点；在 `server/src/app.ts` 里挂载。
- 修改：`packages/mcp-server/src/tools.ts` —— 新增 `submit_for_review`、`request_changes`、`approve_review`、`read_frozen_spec`、`escalate_to_human`、`decide_escalation`。
- 修改：`packages/shared/src/index.ts`、`packages/db/src/schema/index.ts` —— 导出新模块。

---

## 任务 0：把 Paperclip 基座 fork 进仓库

**文件：**
- 新建：仓库根目录下完整的 Paperclip 源码树（`paperclipai/paperclip` 的所有文件，除去 `.git`、`node_modules`、构建产物）。
- 保留：已有的 `readMe.md` 与 `docs/`。

**接口：**
- 产出：一个能构建的 monorepo，`pnpm install` 通过、`pnpm dev` 能起 API。

- [ ] **步骤 1：把 Paperclip 源码拷进仓库根目录，排除它的 `.git`**

克隆（或复用 `/tmp/paperclip-recon`），把所有文件拷进 `/Users/linmiao/work/multi-agent`，排除 `.git`、`node_modules`、`dist`/构建输出。除非有意，否则别覆盖已有 `readMe.md`；保留 `docs/`。

- [ ] **步骤 2：安装并确认基线可用**

运行：`pnpm install`
预期：无致命错误地完成。

- [ ] **步骤 3：跑一遍既有测试，记录绿色基线**

运行：`pnpm test`（或仓库文档里的测试命令；如果太慢，至少跑 `pnpm --filter @paperclipai/shared test` 和 `pnpm --filter @paperclipai/db test`）。
预期：所选测试套件通过（如有既存失败，在 commit message 里注明即可，这里不要去修）。

- [ ] **步骤 4：提交**

```bash
git add -A
git commit -m "chore: fork paperclip base for multi-agent collaboration platform"
```

---

## 任务 1：路由策略 + 冻结原型审批 的 schema 与迁移

**文件：**
- 新建：`packages/db/src/schema/decision-routing.ts`
- 修改：`packages/db/src/schema/index.ts`（导出新表）
- 新建：`packages/db/src/migrations/` 下的一条 Drizzle 迁移（用 `pnpm --filter @paperclipai/db db:generate` 或仓库的 drizzle-kit 命令生成）

**接口：**
- 产出：
  - `decisionRoutingPolicies` 表：`id`、`companyId`、`projectId?`、`issueId?`、`reviewerAgentId`（非空）、`implementerAgentId?`、`frozenSpecDocumentKey`（默认 `"frozen_spec"`）、`escalationAllowed`（默认 `true`）、`createdAt`、`updatedAt`。
  - `frozenSpecApprovals` 表：`id`、`companyId`、`issueId`、`documentKey`、`revisionId`、`approvedByUserId`、`source`（`"initial" | "escalation_decision"`）、`sourceDecisionId?`、`approvedAt`。

- [ ] **步骤 1：写失败的 schema 测试**

在 `packages/db/src/__tests__/decision-routing-schema.test.ts` 里断言两张表存在并暴露上述列（查询 Drizzle schema 对象的列名，或在测试 PGlite 实例上跑迁移后 `select` 它们）。

- [ ] **步骤 2：跑测试确认失败**

运行：`pnpm --filter @paperclipai/db test decision-routing-schema`
预期：FAIL（表未导出）。

- [ ] **步骤 3：在 `packages/db/src/schema/decision-routing.ts` 里实现这两张表**

沿用 `coordination.ts`/`decisions.ts` 的写法（`pgTable`、`uuid`、`text`、`boolean`、`timestamp`、`references`、`defaultRandom`、`defaultNow`）。给「每个 `issueId`/`projectId` 至多一条生效策略」加部分唯一索引，并给 `frozenSpecApprovals(issueId, documentKey, approvedAt desc)` 加索引，支撑"最新即当前"的查询。

- [ ] **步骤 4：生成迁移并重跑测试**

运行：drizzle-kit 生成命令，然后 `pnpm --filter @paperclipai/db test decision-routing-schema`
预期：PASS。

- [ ] **步骤 5：提交**

```bash
git add packages/db/src/schema/decision-routing.ts packages/db/src/schema/index.ts packages/db/src/migrations packages/db/src/__tests__/decision-routing-schema.test.ts
git commit -m "feat(db): add decision_routing_policies and frozen_spec_approvals tables"
```

---

## 任务 2：共享类型与校验器

**文件：**
- 新建：`packages/shared/src/types/decision-routing.ts`
- 新建：`packages/shared/src/validators/decision-routing.ts`
- 修改：`packages/shared/src/index.ts`（导出两者）

**接口：**
- 产出（精确名称/类型）：
  - `interface DecisionRoutingPolicy { id: string; companyId: string; projectId: string | null; issueId: string | null; reviewerAgentId: string; implementerAgentId: string | null; frozenSpecDocumentKey: string; escalationAllowed: boolean }`
  - `interface FrozenSpecOption { id: string; label: string; description?: string | null; specText: string }`
  - `interface EscalateToHumanInput { issueId: string; conflictSummary: string; options: FrozenSpecOption[]; reviewerAgentId: string; implementerAgentId: string }`
  - `interface DecideEscalationInput { decisionId: string; optionId: string }`
  - `interface FrozenSpecView { issueId: string; documentKey: string; revisionId: string; body: string; approvedByUserId: string; approvedAt: string; source: "initial" | "escalation_decision" }`
  - `const escalateToHumanInputSchema`、`const decideEscalationInputSchema`（zod；`options` 非空、每个 `specText` 非空）。

- [ ] **步骤 1：写失败测试** —— 断言 zod schema 拒绝空的 `options` 数组和空的 `specText`。

- [ ] **步骤 2：跑测试确认失败** —— `pnpm --filter @paperclipai/shared test decision-routing`
预期：FAIL。

- [ ] **步骤 3：实现类型与校验器。**

- [ ] **步骤 4：跑测试确认通过** —— 预期：PASS。

- [ ] **步骤 5：提交**

```bash
git add packages/shared/src/types/decision-routing.ts packages/shared/src/validators/decision-routing.ts packages/shared/src/index.ts
git commit -m "feat(shared): add decision-routing types and validators"
```

---

## 任务 3：策略解析 + 冻结原型访问 + 护栏

**文件：**
- 新建：`server/src/services/decision-routing.ts`

**接口：**
- 消费：`decisionRoutingPolicies`、`frozenSpecApprovals`、`documentRevisions`、`documents` 表；`DecisionRoutingPolicy`、`FrozenSpecView` 类型。
- 产出：
  - `resolveDecisionRoutingPolicy(db: Db, companyId: string, opts: { issueId?: string; projectId?: string }) => Promise<DecisionRoutingPolicy | null>` —— issue 级策略覆盖 project 级、再覆盖公司默认。
  - `getCurrentFrozenSpec(db: Db, companyId: string, issueId: string) => Promise<FrozenSpecView | null>` —— 该 issue 最新的 `frozenSpecApprovals` 行，联上其文档修订正文。
  - `assertFrozenSpecWritableByActor(db: Db, companyId: string, issueId: string, actor: { actorType: "user" | "agent" }) => Promise<void>` —— 当 `actorType === "agent"` 时抛 `forbidden("Frozen spec can only be changed by a human decision")`。

- [ ] **步骤 1：写失败测试**

在 `server/src/__tests__/decision-routing.test.ts`：
- `resolve policy prefers issue override over project over default`。
- `getCurrentFrozenSpec returns latest approved revision`。
- **评审关注点 #1：** `assertFrozenSpecWritableByActor` 对 `{ actorType: "agent" }` 抛 `forbidden`、对 `{ actorType: "user" }` 通过。

- [ ] **步骤 2：跑测试确认失败** —— `pnpm --filter @paperclipai/server test decision-routing`
预期：FAIL（函数未导出）。

- [ ] **步骤 3：实现这三个函数。**

- [ ] **步骤 4：跑测试确认通过** —— 预期：PASS。

- [ ] **步骤 5：提交**

```bash
git add server/src/services/decision-routing.ts server/src/__tests__/decision-routing.test.ts
git commit -m "feat(server): decision-routing policy + frozen-spec access + guardrail"
```

---

## 任务 4：`escalateToHuman` 服务

**文件：**
- 修改：`server/src/services/decision-routing.ts`

**接口：**
- 消费：`decisionService(db, { wakeOriginAgent }).create(...)`；`issueService(db)` 把 issue 状态置为 `"blocked"`；`EscalateToHumanInput`。
- 产出：
  - `escalateToHuman(db: Db, companyId: string, input: EscalateToHumanInput, actor: RecordServiceActor) => Promise<{ decisionId: string }>`
    - 构造 `DecisionOption[]`：每个选项 `{ id, label, description, effects: [{ type: "update_issue_status", targetIssueId: input.issueId, staleness: "strict", status: "todo" }, { type: "assign_issue", targetIssueId: input.issueId, staleness: "strict", assigneeAgentId: input.implementerAgentId }] }`（两个 effect 保证选任意选项都会释放 + 重新指派实现 issue）。
    - 把方案正文存进 `metadata: { decisionRouting: { optionSpecs: { [optionId]: { specText, frozenSpecDocumentKey } }, implementerAgentId, reviewerAgentId, issueId } }`。
    - 传 `continuationPolicy: "none"` 和显式远期 `expiresAt`（如 `Date.now() + 10 * 365 * DAY`）。
    - 把 issue 状态置为 `"blocked"`，并用 `decision.metadata` 记录升级关联（`frozenSpecApprovals` 在拍板时才写）。

- [ ] **步骤 1：写失败测试**

- `escalateToHuman creates an open decision with continuationPolicy none and far-future expiry`。
- `escalateToHuman blocks the issue`（issue 状态变为 `blocked`）。
- **评审关注点 #3：** `escalateToHuman has no expiry-driven release` —— 创建后，断言该 decision 的 `continuationPolicy === "none"`、且没有为验收 agent 排唤醒（通过 decision 行断言，不必真跑一次过期）。

- [ ] **步骤 2：跑测试确认失败** —— 预期：FAIL。

- [ ] **步骤 3：实现 `escalateToHuman`。**

- [ ] **步骤 4：跑测试确认通过** —— 预期：PASS。

- [ ] **步骤 5：提交**

```bash
git add server/src/services/decision-routing.ts server/src/__tests__/decision-routing.test.ts
git commit -m "feat(server): escalateToHuman creates decision and blocks issue"
```

---

## 任务 5：`decideEscalation` 服务

**文件：**
- 修改：`server/src/services/decision-routing.ts`

**接口：**
- 消费：`decisionService(db, ...).decide({ id, optionId, decidedByUserId, userActor })`；`PUT /issues/:issueId/documents/:key` 所用的文档 upsert 服务；`queueIssueAssignmentWakeup`。
- 产出：
  - `decideEscalation(db: Db, companyId: string, input: DecideEscalationInput, actor: { userId: string }) => Promise<FrozenSpecView>`
    - 要求 `actor` 必须是 user（否则抛 `forbidden`）。
    - 调 `decisionService.decide(...)`，传所选 `optionId` 与 `decidedByUserId`。
    - 从 decision 的 `metadata.decisionRouting.optionSpecs[optionId]` 读所选选项的 `specText`；把它写成冻结原型文档（新修订）；插入一条 `frozenSpecApprovals`（`source: "escalation_decision"`、`sourceDecisionId`）。
    - 释放 issue（状态 `"todo"`、指派 `implementerAgentId`），并用 `queueIssueAssignmentWakeup`（reason `"issue_assigned"`）排实现 agent 的唤醒。

- [ ] **步骤 1：写失败测试**

- **评审关注点 #2：** `decideEscalation freezes the chosen option's specText`（之后 `getCurrentFrozenSpec().body === 所选 specText`）。
- **评审关注点 #4：** `decideEscalation wakes the implementer, not the reviewer`（断言唤醒队列目标是 `implementerAgentId`）。
- `decideEscalation rejects an agent actor`（抛 `forbidden`）。

- [ ] **步骤 2：跑测试确认失败** —— 预期：FAIL。

- [ ] **步骤 3：实现 `decideEscalation`。**

- [ ] **步骤 4：跑测试确认通过** —— 预期：PASS。

- [ ] **步骤 5：提交**

```bash
git add server/src/services/decision-routing.ts server/src/__tests__/decision-routing.test.ts
git commit -m "feat(server): decideEscalation freezes chosen spec and wakes implementer"
```

---

## 任务 6：REST 路由

**文件：**
- 新建：`server/src/routes/decision-routing.ts`
- 修改：`server/src/app.ts`（挂载该 router；参照 `coordination.ts`/`decisions.ts` 的注册方式）

**接口：**
- 产出：
  - `GET /companies/:companyId/issues/:issueId/frozen-spec` → `getCurrentFrozenSpec`
  - `POST /companies/:companyId/issues/:issueId/escalate` → `escalateToHuman`
  - `POST /companies/:companyId/decisions/:decisionId/decide-escalation` → `decideEscalation`
  - 三个端点都用既有的 `validate` 中间件 + 任务 2 的 zod schema + 既有的 `authz` 帮助函数。

- [ ] **步骤 1：写失败路由测试**（放 `server/src/__tests__/decision-routing-routes.test.ts`，覆盖三个端点，断言状态码与响应体）。

- [ ] **步骤 2：跑测试确认失败** —— 预期：FAIL（404 / 未挂载）。

- [ ] **步骤 3：实现路由并挂载。**

- [ ] **步骤 4：跑测试确认通过** —— 预期：PASS。

- [ ] **步骤 5：提交**

```bash
git add server/src/routes/decision-routing.ts server/src/app.ts server/src/__tests__/decision-routing-routes.test.ts
git commit -m "feat(server): decision-routing REST endpoints"
```

---

## 任务 7：MCP 工具

**文件：**
- 修改：`packages/mcp-server/src/tools.ts`

**接口：**
- 消费：`PaperclipApiClient.requestJson`；既有 `makeTool`、`issueIdSchema`、`companyIdOptional`；共享 zod schema。
- 产出（工具名 + 映射端点）：
  - `submit_for_review({ companyId?, recordId, note?, requirementKeys? })` → `POST /companies/:companyId/records/:recordId/reviews/request`
  - `request_changes({ companyId?, recordRequirementId, note? })` → `POST /companies/:companyId/record-requirements/:recordRequirementId/review-decision`，body `{ decision: "changes_requested", note }`
  - `approve_review({ companyId?, recordRequirementId, note? })` → 同一端点，body `{ decision: "approved", note }`
  - `read_frozen_spec({ companyId?, issueId })` → `GET /companies/:companyId/issues/:issueId/frozen-spec`
  - `escalate_to_human({ companyId?, ...escalateToHumanInputSchema })` → `POST /companies/:companyId/issues/:issueId/escalate`
  - `decide_escalation({ companyId?, ...decideEscalationInputSchema })` → `POST /companies/:companyId/decisions/:decisionId/decide-escalation`

- [ ] **步骤 1：写失败测试**（放 `packages/mcp-server/src/tools.test.ts`）—— 断言六个工具定义存在、名称正确，且其 `execute` 命中正确端点（沿用既有 `mockJsonResponse` 帮助函数模式）。

- [ ] **步骤 2：跑测试确认失败** —— `pnpm --filter @paperclipai/mcp-server test`
预期：FAIL。

- [ ] **步骤 3：实现这六个 `makeTool(...)` 条目。**

- [ ] **步骤 4：跑测试确认通过** —— 预期：PASS。

- [ ] **步骤 5：提交**

```bash
git add packages/mcp-server/src/tools.ts packages/mcp-server/src/tools.test.ts
git commit -m "feat(mcp): add review and escalation tools"
```

---

## 自审笔记

- **规格覆盖：** G2（双层决策路由）对应任务 3–6；MCP 面（规格 §7）对应任务 7；冻结原型对应任务 1–5。G3/G4（蒸馏、可配置预设）与 Phase 2–4 有意留作后续独立计划，不在本计划内。G1 界面属 Phase 3。
- **类型一致性：** `EscalateToHumanInput`/`DecideEscalationInput`/`FrozenSpecView`/`DecisionRoutingPolicy` 在任务 2 定义一次，任务 3–7 用同一名称引用。
- **评审关注点：** 五条都在任务 3/4/5/7 各配了钉死它的测试。
- **比例：** 本计划比规格的 Phase 1 切片长，但每个步骤都带测试、签名或命令；没有把实现代码正文誊进来。
