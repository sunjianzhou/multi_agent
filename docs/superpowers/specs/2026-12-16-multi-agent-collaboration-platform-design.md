# 多 Agent 协作平台 — 设计文档

日期：2026-12-16
状态：待确认（设计文档，尚未批准）

## 1. 意图与为什么（Intent & Why）

要做一个**通用型多 Agent 协作平台**，作为使用者自己的工具：用它来编排多个 AI agent 干活，使用者可以随时在页面上看到每个 agent 在做什么、并直接和任意 agent 交互。工具本身**不运行大模型 agent**，只负责编排、可视化、人机交互；agent 与模型 API 由使用者自由组合（Claude CLI / Codex × DeepSeek / ChatGPT 等）。

核心痛点是"决策权"与"信息失真"：
1. 人应该是最高决策者，但不能事事都来拍板；普通任务里，负责验收的 agent 要有平级否决权。
2. 当子 agent 提出"推翻已敲定方案"的新见解时，必须升级给人，不能私自改；但也不能频繁打扰人。
3. 人和子 agent 的拉扯过程不能原样塞进主 agent 的上下文，否则会认知偏差/上下文爆炸——主 agent 只该看到"结构化结论"。

## 2. 目标 / 非目标 / 反目标

### 目标（Goals）
- **G1 可视化交互**：一张图看到各 agent 角色间的依赖与状态流转，当前卡在哪个节点；能与任意 agent 就某个议题直接交互。
- **G2 双层决策路由**：普通任务里验收 agent 可平级打回（changes requested）；当实现方提出更好的见解、验收方认为合理时，**必须升级给人**，由人拍板更新已冻结的方案，再释放任务继续。
- **G3 决策蒸馏**：每次"人↔子 agent 交互结束"或"审批门禁通过"时，强制生成固定 schema 的结构化纪要写回主任务板，主 agent 只订阅这些结论与状态变更事件。
- **G4 通用可配置**：策划/开发/人等具体角色不是写死的，而是"决策路由策略"的实例；平台默认提供"策划/开发/人"预设，使用者可另配别的角色与工作流。

### 非目标（Non-goals）
- 不在平台内实现大模型 agent 循环 / 不重新造 agent 运行时（agent 由外部 Claude Code/Codex 等提供）。
- 不做一个"聊天机器人"式的主 agent 对话界面。
- 不替代 Paperclip 已有的 org chart / ticket board / agent chat，而是扩展它们。
- 不追求跟随 Paperclip 上游迭代（只取基座，后续适配自身）。

### 反目标（Anti-goals）
- 不能变成"agent 频繁打扰人"或"agent 私自改已敲定方案"（否则即便功能齐全也算失败）。
- 不能把几十轮底层对话塞给主 agent（信息失真 = 失败）。

## 3. 约束（Constraints）

- 基座：`paperclipai/paperclip`（MIT），完整 fork 进 `sunjianzhou/multi_agent` 仓库；不改上游、只当基座。
- 技术栈跟随 Paperclip：TypeScript、Node/Express 5、React 19 + Vite + Tailwind 4 + Radix、pnpm monorepo、PGlite/Postgres + Drizzle、Better Auth、TanStack Query。
- 外部 agent 回调平台的方式：MCP（Paperclip 已有 `@paperclipai/mcp-server`，Claude Code 与 Codex 都原生支持 MCP）。
- 使用者为单人/自助部署；保留 Paperclip 现有的 auth / 多公司能力，但不以多租户为第一目标。

## 4. 方案选择（Approaches）

在对话中已选定 **方案 A：完整 fork，在核心里扩展**。备选：

- 方案 B（只做插件层，核心不动）：升级容易，但状态机与界面改动太深，插件 API 撑不住，最终还是在跟框架较劲。放弃。
- 方案 C（旁边另挂独立服务 + 独立界面）：完全不碰 Paperclip，但两套系统、两条 UI、一条同步缝，割裂"随时与任意 agent 交互"。放弃。

选定 A 的理由：要的是一台连贯的工具，不追上游，改动会深到 schema / 服务层 / 界面，插件与旁挂都不成立。

## 5. 复用哪些已有子系统（不重建）

这是本设计的关键：Paperclip 已有一等公民子系统，正好对应三件事，**本设计是"接线"而非"新建状态机"**。

- **评审/验收引擎**：`coordination` 服务 + `requirements` / `recordRequirements` 表。已有 record-review 阶段 `not_requested → pending_review → changes_requested → approved`，以及 `requestRecordReview` / `DecideRecordReview`。→ 对应"冻结原型 + 验收 + 平级打回(changes_requested)"。
- **升级/拍板引擎**：`decisions` / `decisionBundles` / `decision_models` / `decision_queues` / `decisionInvocations` 表 + `decisions` 路由。`decisions` 已有 `options`（A/B）、`chosenOptionId`、`decidedByUserId`（人拍板）、`continuationPolicy = wake_origin_agent`（拍板后唤醒原 agent）、`signedSpec`、`targetSnapshots`。→ 对应"升级给人 → A/B 对比卡 → 人决定 → 释放任务"。
- **冻结原型快照**：`documents` + `document_revisions`（版本化）。→ 对应"人类已确认的原型快照"。
- **审批门禁**：`approvals` / `issue_approvals` / `approval_comments`。
- **角色/职责**：`responsibilities`（及 `responsibility-*` 服务）。→ 对应"策划/开发/人"作为可配置角色。
- **蒸馏/纪要**：`summary_slots`、`records`、`agent_commentary`、`agent_instruction_revisions`。
- **agent 回调面**：`packages/mcp-server`（对 REST API 的薄封装）+ `server/src/services/public-mcp`。
- **界面基座**：org chart、ticket board、agent chat、trace；`ui/src/components/decision-models/`（DecisionHistory、DecisionModelSettings）、`ui/src/components/coordination/`。

## 6. 三个能力的落地机制

### 能力一：可视化交互
- 复用：org chart、ticket board、agent chat、trace/audit。
- 新增视图：
  - **角色依赖与状态流转拓扑图**：有向图展示"策划 → 人拍板 → 开发 → 策划验收"等链路，实时标注每个节点当前状态（评审阶段 / decision 状态 / 卡在哪）。数据源 = `coordination` 的 review 阶段 + `decisions` 的 status + `issues` 状态。
  - **升级收件箱（Escalation Inbox）**：置顶展示"等待人拍板的 decision"与"被 changes_requested 打回的任务"。
- 与任意 agent 直接交互：沿用既有 issue 线程 + agent chat；确保交互入口在产生结论时触发能力三的蒸馏。

### 能力二：双层决策路由（核心）
- **冻结原型（Frozen Spec）** = 一份人类批准的版本化快照（`document_revisions` 的某个 revision，或 `records` 的 approved snapshot），绑定到任务。
- **平级打回（不找人）**：开发提交产物 → 走 `requestRecordReview`，验收 agent（如策划）依"冻结原型"验收；不符则置为 `changes_requested` 打回，无需经过人。
- **突破性见解升级（必须找人）**：开发在评论里提出"改动原方案"的建议，验收 agent 评估合理时，**禁止其单方面修改冻结原型**，必须调用 `escalate_to_human(conflict_summary, option_a, option_b)`：
  - 服务端创建一个 `decision`（`status=open`、`decidedByUserId` 待定、`continuationPolicy=wake_origin_agent`），并把该任务挂起（approval gate）。升级选项**自带具体的新原型/差异文本**，人选择即原子冻结该版本。
  - 人在升级收件箱看到 A/B 对比卡，拍板 → `decidedByUserId` + `chosenOptionId` 落库 → 冻结原型升级为新版本 → 任务释放、**实现 agent（而非验收 agent）被唤醒继续**。
- **护栏（服务端强约束，而非仅 prompt）**："冻结原型"只能由人类决定修改，任何 agent 不可直接改。在 review/decision 服务层强制执行。

### 能力三：决策蒸馏
- 挂一个"结论蒸馏钩子（Decision Distillation Hook）"：每当"人↔子 agent 交互结束"或"审批门禁通过"，**平台用一次轻量模型调用（复用 Paperclip 已有 decision-model 能力）草拟**一条固定 schema 的结构化结论，**人确认/修改后才发布**，落到 `decisions`/`summary_slots`/`records` 的结论记录，例如：
  ```json
  {
    "topic": "背包系统交互原型修改",
    "disagreement": "开发认为拖拽方案移动端性能差，建议点击+快捷栏",
    "human_decision": "采纳开发建议，放弃拖拽",
    "final_conclusion": "原型 V1.2 更新为点击交互，按新规范执行，无需重走商业评估"
  }
  ```
- **主 agent 订阅**：主 agent = 专门的"项目经理/主控"协调 agent，负责拆任务、派给策划/开发；平台在状态/结论事件时唤醒它，并**服务端硬隔离**——只投喂结构化结论 + 状态变更事件，不读原始聊天线程，避免认知偏差与上下文爆炸。人在主 agent 之上，随时通过页面看全貌。
- **子 agent 主动反馈（闭环补充，Phase 2）**：除"人↔子 agent 交互结束"与"审批门禁通过"外，子 agent 需能**主动**调用一个反馈工具（如 `push_conclusion`），把与人单聊后产生、可能与主 agent 原理解不一致的新结论主动推送给主 agent。触发后同样走"平台草拟 + 人确认"的蒸馏流程再推送。

### 通用可配置（G4）
- 引入"决策路由策略（decision-routing policy）"：声明每个工作流里谁是 `reviewer`、谁是 `implementer`、什么构成 `frozen_spec`、"平级打回 vs 升级"的边界、蒸馏 schema。"策划/开发/人"是默认预设，非硬编码。

## 7. 新增 MCP 工具面（agent 回调）

在现有 MCP server 上新增（或映射）工具：
- `submit_for_review({issueId, workProduct})` → `requestRecordReview`
- `request_changes({reason})` → 置 `changes_requested`（平级打回）
- `read_frozen_spec({issueId})` → 返回当前人类批准的冻结快照
- `escalate_to_human({conflict_summary, options: [{label, spec_text_or_diff}], reviewer_agent_id, implementer_agent_id})` → 创建 open decision（选项自带具体方案）+ 挂起任务；拍板后唤醒 implementer
- `record_decision({topic, disagreement, human_decision, final_conclusion})` → 写蒸馏结论

## 8. 分阶段范围（提议，供确认）

- **Phase 0**：fork Paperclip 进仓库，跑通 `pnpm install && pnpm dev`。
- **Phase 1**：决策路由状态机 + 冻结原型 + "平级打回 vs 升级" + MCP 工具面（后端优先）。
- **Phase 2**：决策蒸馏钩子 + 结构化结论 + 主 agent 订阅。
- **Phase 3**：界面视图（升级收件箱、状态流转拓扑、A/B 对比卡）+ 交互入口接蒸馏。
- **Phase 4**：可配置预设（策划/开发/人默认）+ 用模拟/echo agent 端到端验证三条链路。
- **Phase 5（可延后）**：真实 agent 接线（Claude Code/Codex × DeepSeek/ChatGPT）+ 文档。

## 9. 已确认的产品决策（builder check 后）

审核者（builder check）提出 8 个问题；其中 4 个由使用者拍板，4 个由设计者定为技术调用。

**使用者拍板（2026-12-16）：**
1. **Agent 接入 = 平台托管（心跳模型）**：平台按每个 agent 配置的运行时（Claude Code/Codex）与模型 API（DeepSeek/ChatGPT 等）负责调度/唤醒/续跑，给每个 agent 独立身份。护栏在服务端可做实。
2. **主 agent = 专门协调 agent**：设"项目经理/主控"agent 负责拆任务、派给策划/开发；平台在状态/结论事件时唤醒它，并服务端硬隔离（只投喂结构化结论 + 状态事件，不读原始线程）。
3. **拍板后原型 = 选项自带方案**：每个升级选项附带具体的新原型/差异文本，人选择即原子冻结该版本。
4. **结论生成 = 平台草拟 + 人确认**：平台用一次轻量模型调用（复用 Paperclip 已有 decision-model 能力）草拟结论，人确认/修改后才发布给主 agent。

**设计者技术调用（已定，使用者可核对）：**
1. **评审对象与冻结原型建模**：被评审对象 = issue 的工作产物（`issue_work_products`/`records`）；冻结原型 = 绑定到 issue/任务树的版本化 `document`（或 approved record snapshot）；代码/PR 等非 record 产物若需进入该评审引擎则镜像为 record。
2. **升级永不自动放行**：升级挂起任务后**不设自动过期**，绝不"超时后按旧方案继续"；取消 = 保留旧冻结原型；只有人显式拍板才释放任务。
3. **拍板后唤醒实现 agent**：`escalate_to_human` 同时携带 `reviewerAgentId`（谁升级）与 `implementerAgentId`（谁续跑）；人拍板后平台唤醒的是**实现 agent**，而非验收 agent。扩展既有 `wake_origin_agent` 的"继续目标"。
4. **角色按任务绑定 + 策略作用域**：策划/开发等角色按任务绑定到具体 agent（或指派槽），同一 agent 可在此任务做实现、彼任务做验收；决策路由策略在 company/project 作用域选择、issue 级可覆盖；"平级打回 vs 升级"由验收 agent 判断，但"冻结原型不可被 agent 修改"由服务端强约束。

## 10. 留给实现者（Builder）自行取舍
- 新增表的粒度：优先复用 `coordination`/`decisions`/`documents`，仅在必要时新增 `decision_routing_policy` 与"结论/蒸馏记录"表。
- MCP 工具命名与参数 schema。
- 界面实现细节（组件拆分、布局、Tailwind 风格沿用既有设计系统）。
- 分阶段切分与每阶段可验收标准。
