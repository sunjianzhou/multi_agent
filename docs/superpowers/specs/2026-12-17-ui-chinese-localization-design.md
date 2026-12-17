# UI 中文为主（高频界面就地翻译）设计

**意图**：用户通过 `pnpm paperclipai run` 启动后看到的 UI 全是英文。希望**主语言是中文**，少数必要术语保留英文。

**现状**
- `ui/src/i18n/` 有一套 i18next + react-i18next 骨架（40 个 locale JSON，含 `zh-CN.json`），但只有 `App.tsx` 一处真正接入，`en.json` 只有 3 条 key。其余文案全是硬编码英文（约 2700 个 ts/tsx 文件、17 万行）。
- 默认壳：Coordinator 工作区（`useCoordinatorWorkspaceEnabled` 默认开）+ streamlined UI（默认开），所以**默认侧边栏是 `CoordinatorSidebar.tsx`**，`Sidebar.tsx`（经典壳）是后备。
- 背景任务（如 `combinedInboxTasksEnabled`）默认关。
- 735 个 UI 测试里，只有少数用英文标签字面量断言（如 `aria-label="Recents"`），需要随文案一起更新。

**方案（已确认）**
- **方案 B：高频界面就地翻译**。直接替换 `ui/src` 中高频界面的英文文案为中文，不引入 `t("key")` 间接层。
- 备选 A（全量 i18n 化）不采用：要动上千个字符串并维护词典，性价比低、风险高。
- 备选 C（运行时机器翻译）不采用：需联网 + 密钥，术语易翻坏。

**非目标**
- 不补全 i18n 词典 / 不加语言切换器（`i18n/` 骨架保持原样）。
- 不翻译服务端返回的报错/日志文案。
- 不翻译 Tier 2 低频页面（见下）。
- 不改路由、id、`data-testid`、事件名等逻辑标识；不改样式（仍遵守 DESIGN.md token-only 规则）。

**范围（Tier 1 高频界面）**

| 区域 | 主要文件 |
| --- | --- |
| 全局外壳 | `components/CoordinatorSidebar.tsx`、`components/Sidebar.tsx`、`components/SidebarAccountMenu.tsx`、`components/SidebarCompanyMenu.tsx`、`components/SidebarConnectApps.tsx`、`components/Layout.tsx`、`components/CommandPalette.tsx` |
| 首页 | `pages/Dashboard.tsx` + `components/ActiveAgentsPanel.tsx`、`ActivityCharts.tsx`、`ActivityList.tsx`、`ActivityRow.tsx`、`MetricCard.tsx`、`TaskSummaryList.tsx` |
| 任务主流程 | `pages/Issues.tsx`、`components/IssuesList.tsx`、`components/TaskViewsMenu.tsx`、`components/IssueRow.tsx`、`components/IssueProperties.tsx`、`components/NewIssueDialog.tsx`、`pages/IssueDetail.tsx`、`components/IssueChatThread.tsx`、`components/task-chat/*` |
| 收件箱 | `pages/Inbox.tsx`、`components/CollectionToolbar.tsx`、`components/IssueFiltersPopover.tsx`、`components/IssueGroupHeader.tsx`、`components/PageTabBar.tsx` |
| Agent | `pages/Agents.tsx`、`pages/AgentDetail.tsx`、`pages/NewAgent.tsx`、`components/AgentConfigForm.tsx`、`components/agent-config-primitives.tsx`、`components/NewAgentDialog.tsx`、`components/AgentActionButtons.tsx` |
| 对话 | `pages/AgentChat.tsx`、`pages/AgentChats.tsx`、`components/AgentConversationsSidebar.tsx`、`components/AgentChatSidebar.tsx` |
| 决策与审批 | `pages/WhatNeedsMe.tsx`、`pages/DecisionQueuePage.tsx`、`components/DecisionCard.tsx`、`DecisionResolver.tsx`、`DecisionQueueRail.tsx`、`DecisionsToolbar.tsx`、`components/AttentionViews.tsx`、`components/ApprovalCard.tsx`、`pages/Approvals.tsx`、`pages/ApprovalDetail.tsx` |
| 设置与引导 | `pages/CompanySettings.tsx`、`components/CompanySettingsSidebar.tsx`、`pages/Auth.tsx`、`pages/NotFound.tsx`、`components/OnboardingWizard.tsx`、`components/OnboardingChat.tsx` |

**暂缓（Tier 2，本次不做）**
- 项目 / 工作区（Projects、ProjectDetail、Workspaces、ExecutionWorkspaceDetail）
- Routines、Goals、Artifacts、Skills、Apps/Plugins、Costs、Activity/Audit 整页
- 深度面板（Run log / Run details、ExecutionStage、实验性页面、ux-lab 调试页）
- 服务端返回文案

**术语约定**
- 保留英文：`Agent`（沿用用户日常说法）、品牌 / 厂商名（Paperclip、Claude、Codex、Anthropic、ccSwitch 等）、技术缩写（API、URL、ID、JSON、CLI、MCP、SDK、Token、Markdown、Git、PR、HTTP 等）、用户 / 项目 / Agent 的实际名称与内容。
- 统一译法：Tasks → 任务，Inbox → 收件箱，Dashboard → 仪表盘，Projects → 项目，Routines → 例行任务，Goals → 目标，Approvals → 审批，Decisions → 决策，Activity/Audit → 活动 / 审计，Skills → 技能，Plugins → 插件，Settings → 设置，Chats → 对话，Search → 搜索，New task → 新建任务，Archive → 归档，Status → 状态，Priority → 优先级，Assignee → 负责人，Runs → 运行记录。

**约束**
- 只改展示文案；若某字符串同时被逻辑比较（如作为 key/枚举），改成展示映射而不是改逻辑值。
- 变量插值保持原样（`${...}`、`{name}` 等）。
- 改动后更新受影响的测试断言，并跑相关 UI 测试 + UI typecheck。

**留给实现者**
- 每条文案的具体中文译法（按上下文意译，不逐字直译）。
- 遇到不确定的专有名词按术语约定取舍。
