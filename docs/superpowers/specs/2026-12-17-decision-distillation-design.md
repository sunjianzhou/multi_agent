# 决策蒸馏（Phase 2）— 设计文档

日期：2026-12-17
状态：已确认（2026-12-17）

本文件是整体设计 `2026-12-16-multi-agent-collaboration-platform-design.md` 的 Phase 2 子设计，只细化「决策蒸馏」这一段的实现；G1/G2 已在 Phase 1 落地，其余背景见整体设计。

## 1. 意图

实现 G3：把「人↔子 agent 交互结束」或「审批门禁通过」或「子 agent 主动反馈」产生的决策，提炼成固定 schema 的结构化结论，**人确认后**推送给主 agent，主 agent 只订阅这些结论与状态变更事件，**服务端硬隔离**——不读原始聊天线程，避免认知偏差与上下文爆炸。

## 2. 目标 / 非目标 / 反目标

### 目标
- 固定 schema 的结构化结论（`topic` / `disagreement` / `human_decision` / `final_conclusion`）落库，可溯源（谁推的、谁确认的、何时发布）。
- 三处触发：升级拍板（Phase 1 的 `decideEscalation`）、审批通过（`decideRecordReview` approved）、子 agent 主动 `push_conclusion`。
- 结论发布时唤醒主 agent，且只投喂结构化结论 + 状态事件。

### 非目标
- 不在 Phase 2 做「平台模型调用草拟」——见 §3 已确认决策。
- 不做主 agent 的对话界面（Phase 3+）。
- 不接真实 agent 运行时（Phase 5）。

### 反目标
- 不能把原始聊天线程塞给主 agent。
- 不能让子 agent 未经人确认就改写主 agent 的认知（必须走 draft → confirmed → published）。

## 3. 已确认决策（使用者拍板 2026-12-17）

1. **草拟方式 = 结构化推导**：升级决策 / 审批通过 / `push_conclusion` 三个来源都自带结构化字段，直接推导出四字段，**不需要模型 API**。「平台用一次模型调用草拟非结构化交互」留到 Phase 4/5 接真实模型时再做。
2. **主 agent 指定 = agent metadata 标记**：`agents.metadata.isMainCoordinator: true` 标识主 agent，蒸馏服务据此查找；可配置，符合 G4，零新表。

## 4. 具体设计

### 4.1 新表 `distilled_conclusions`

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| id | uuid pk | |
| companyId | uuid notNull FK companies | |
| issueId | uuid nullable FK issues | 结论归属的任务（可空，允许跨任务/无任务的全局结论） |
| projectId | uuid nullable FK projects | 归属项目 |
| topic | text notNull | 议题 |
| disagreement | text notNull | 分歧点 |
| humanDecision | text nullable | 人的决定（draft 阶段可空，确认时必填） |
| finalConclusion | text notNull | 最终结论 |
| source | text notNull | `escalation_decision` \| `review_approval` \| `push_conclusion` \| `manual` |
| sourceAgentId | uuid nullable FK agents | 主动推送的子 agent（push_conclusion） |
| sourceDecisionId | uuid nullable | 来源升级决策（escalation_decision） |
| sourceRecordRequirementId | uuid nullable | 来源审批项（review_approval） |
| status | text notNull default `draft` | `draft` → `confirmed` → `published` |
| confirmedByUserId | text nullable | 确认人 |
| confirmedAt | timestamptz nullable | |
| publishedAt | timestamptz nullable | 发布（推主 agent）时间 |
| mainAgentNotifiedAt | timestamptz nullable | 主 agent 唤醒入队时间 |
| createdAt / updatedAt | timestamptz notNull | |

索引：`(companyId, status)`、`(companyId, issueId)`、`(companyId, publishedAt)`。

### 4.2 服务 `server/src/services/distillation.ts`

- `recordConclusion(db, companyId, input, opts?)` → 写一条 `draft`（幂等：同一 source + sourceId 去重）。
- `confirmAndPublishConclusion(db, companyId, conclusionId, actor, input)` → 人（board actor）确认/修改四字段 → `status=confirmed` → 立刻发布（`published`）并唤醒主 agent。
- `deriveFromEscalation(...)` / `deriveFromReviewApproval(...)`：结构化推导辅助（内部）。
- `findMainAgent(db, companyId)`：查 `agents.metadata->>'isMainCoordinator' = 'true'` 的 agent。
- `publishConclusion` 内部：`status=published` + `heartbeatService(db).wakeup(mainAgentId, ...)`，唤醒上下文只含结论字段 + 状态事件，不含原始线程。

### 4.3 触发钩子（三处）

1. **升级拍板**：在 `decideEscalation`（Phase 1 已实现）冻结 spec 成功后，自动 `recordConclusion` 一条 `escalation_decision`，四字段直接由决策推导：`topic`=conflictSummary、`disagreement`=冲突摘要、`humanDecision`=所选 option label、`finalConclusion`=冻结 spec 正文；因人已拍板，直接 `confirmed + published`。
2. **审批通过**：在 `decideRecordReview`（`server/src/services/coordination/reviews.ts`）approve 分支，写一条 `review_approval` 结论（`topic`=requirement/record 主题、`humanDecision`=approved、`finalConclusion`=审批快照摘要）。
3. **子 agent 主动反馈**：MCP `push_conclusion` → 写 `draft`，等人经确认端点发布。

### 4.4 路由 `server/src/routes/distillation.ts`

- `GET /companies/:companyId/conclusions` — 列结论（filter by issue/status）。
- `POST /companies/:companyId/conclusions/:id/confirm` — 人确认/修改并发布（`assertBoard`）。
- `GET /companies/:companyId/issues/:issueId/conclusions` — 任务维度结论。

### 4.5 MCP 工具（`packages/mcp-server/src/tools.ts`）

- `push_conclusion({companyId?, issueId?, topic, disagreement, humanDecision?, finalConclusion})` → `recordConclusion`（source=`push_conclusion`）。
- `record_decision` 作为 `push_conclusion` 的别名工具（对应设计 §7 命名）。

### 4.6 主 agent 订阅 + 硬隔离

- 主 agent = `metadata.isMainCoordinator` 标记的 agent。
- 发布结论时：`heartbeatService(db).wakeup(mainAgentId, { source:"on_demand", reason:"distilled_conclusion", payload:{ conclusionId, topic, humanDecision, finalConclusion }, contextSnapshot:{ source:"distilled_conclusion" } })`。
- 硬隔离：该 wake 的 context 仅由 `distilled_conclusions` 行构造，**不读取 issue 的评论/聊天线程**。这是一条服务端强约束（代码路径上不 join 原始线程），而非仅 prompt 约定。

## 5. 留给实现者

- `heartbeatService.wakeup` 的精确参数与「结论上下文」如何进入 agent 心跳的精确接线（plan 阶段核对）。
- 幂等键取值（`source + sourceId`）。
- `decideRecordReview` 审批结论的确切字段来源（requirement 主题 / 审批快照）。
- 确认端点的 HTTP 状态码与错误语义。

## 6. 可验收标准（Phase 2 done）

1. `distilled_conclusions` 迁移 + 类型/校验器同步（db/shared/server）。
2. 三处触发均生成结构化结论，四字段完整、来源正确、可溯源。
3. `push_conclusion` / `record_decision` MCP 工具写 draft；人经确认端点发布。
4. 发布时唤醒主 agent（`mainAgentNotifiedAt` 落库），唤醒上下文不含原始线程。
5. 单测 + 一条真实引擎 E2E（升级拍板 → 结论自动生成 → 主 agent 唤醒）通过。
