# UI 中文为主（高频界面就地翻译）实施计划

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 把 `ui/src` 里 Tier 1 高频界面的硬编码英文文案就地替换为中文，使默认体验以中文为主，专有名词/技术缩写保留英文。

**Architecture:** 纯文案替换，不引入 `t()` 间接层。按「区域」拆任务，每个任务只改该区域的展示字符串，并修受影响的测试断言。逻辑标识（路由、id、testid、枚举值）不动。

**Tech Stack:** React + TypeScript + vitest（`pnpm --filter @paperclipai/ui exec vitest run <file>`）。

**Spec:** `docs/superpowers/specs/2026-12-17-ui-chinese-localization-design.md`

## Global Constraints

- 只改展示文案；若某字符串同时参与逻辑比较（key / 枚举 / 匹配），改成「逻辑值不变 + 展示时映射」，不改逻辑值。
- 变量插值（`${...}`、模板拼接）保持原样；只翻译人类可读文本。
- 保留英文：Agent、品牌/厂商名、技术缩写（API/URL/ID/JSON/CLI/MCP/SDK/Token/Markdown/Git/PR/HTTP…）、用户/项目/Agent 的实际名称。
- 统一译法遵循设计文档的术语约定（Tasks→任务，Inbox→收件箱，Dashboard→仪表盘，Projects→项目，Routines→例行任务，Goals→目标，Approvals→审批，Decisions→决策，Activity/Audit→活动/审计，Skills→技能，Plugins→插件，Settings→设置，Chats→对话，Search→搜索，New task→新建任务，Archive→归档，Priority→优先级，Assignee→负责人）。
- 改动后运行该区域相关 UI 测试 + `pnpm --filter @paperclipai/ui typecheck`。
- 提交信息以 `Co-Authored-By: Claude Opus 5 <noreply@anthropic.com>` 结尾。

## Review Focus

1. 文案同时被用作逻辑键（例如 `label` 参与 `===` 比较、对象 key、测试选择器）时，翻译后逻辑不能变——需要先查引用再改。
2. 测试断言里的英文标签（`getByText` / `getByRole(...{ name })` / `aria-label="Recents"` 等）——改文案后测试必须同步更新且通过。
3. 插值/模板字符串（`${count}`、`{{n}}`、条件拼接）翻译后占位符不丢、语法合法。
4. 无障碍标签（`aria-label`、`title`、`placeholder`、`alt`）也要翻译，不能只改可见文本。
5. 没被 Tier 1 覆盖的页面仍能正常渲染（不因共享组件改动而报错）——跑 UI typecheck + 相关测试。

---

### Task 1: 全局外壳与导航

**Files:**
- Modify: `ui/src/components/CoordinatorSidebar.tsx`
- Modify: `ui/src/components/Sidebar.tsx`
- Modify: `ui/src/components/SidebarAccountMenu.tsx`
- Modify: `ui/src/components/SidebarCompanyMenu.tsx`
- Modify: `ui/src/components/SidebarConnectApps.tsx`
- Modify: `ui/src/components/Layout.tsx`
- Modify: `ui/src/components/CommandPalette.tsx`
- Test: `ui/src/components/CoordinatorSidebar.test.tsx` 等引用英文标签的测试

- [ ] **Step 1:** 逐个文件把可见文案 / `label` / `aria-label` / `title` / tooltip / placeholder / toast 改成中文（保留 Agent、品牌名、缩写）。
- [ ] **Step 2:** 运行相关测试：`pnpm --filter @paperclipai/ui exec vitest run src/components/CoordinatorSidebar.test.tsx src/components/Layout.mobile.test.tsx src/components/SidebarConnectApps.test.tsx`，更新因文案改变而失败的断言。
- [ ] **Step 3:** Commit。

### Task 2: 首页 Dashboard

**Files:**
- Modify: `ui/src/pages/Dashboard.tsx`
- Modify: `ui/src/components/ActiveAgentsPanel.tsx`、`ActivityCharts.tsx`、`ActivityList.tsx`、`ActivityRow.tsx`、`MetricCard.tsx`、`TaskSummaryList.tsx`

- [ ] **Step 1:** 翻译可见文案（标题、卡片标签、空状态、按钮、tooltip）。
- [ ] **Step 2:** 运行相关测试：`pnpm --filter @paperclipai/ui exec vitest run src/pages/Dashboard.performance.test.tsx`（以及 grep 到的其它 Dashboard 测试）。
- [ ] **Step 3:** Commit。

### Task 3: 任务列表与收件箱

**Files:**
- Modify: `ui/src/pages/Issues.tsx`、`ui/src/components/IssuesList.tsx`、`ui/src/components/TaskViewsMenu.tsx`、`ui/src/components/IssueRow.tsx`、`ui/src/components/IssueGroupHeader.tsx`、`ui/src/components/IssueFiltersPopover.tsx`、`ui/src/components/CollectionToolbar.tsx`、`ui/src/components/PageTabBar.tsx`
- Modify: `ui/src/pages/Inbox.tsx`

- [ ] **Step 1:** 翻译可见文案；状态/优先级展示名从 `lib/task-status-presentation` 等映射处改（不动枚举值）。
- [ ] **Step 2:** 运行相关测试：`pnpm --filter @paperclipai/ui exec vitest run src/pages/Issues.test.tsx src/pages/InboxPageContentReady.test.tsx` 及 grep 到的相关测试。
- [ ] **Step 3:** Commit。

### Task 4: 任务详情与新建任务

**Files:**
- Modify: `ui/src/pages/IssueDetail.tsx`
- Modify: `ui/src/components/IssueProperties.tsx`、`IssueChatThread.tsx`、`IssueMonitorBanner.tsx`、`IssueSiblingNavigation.tsx`、`IssueRunLedger.tsx`、`IssueDocumentsSection.tsx`、`IssueRelatedWorkPanel.tsx`
- Modify: `ui/src/components/task-chat/*`
- Modify: `ui/src/components/NewIssueDialog.tsx`

- [ ] **Step 1:** 翻译可见文案（标题、标签页、按钮、空状态、tooltip、placeholder）。
- [ ] **Step 2:** 运行相关测试：`pnpm --filter @paperclipai/ui exec vitest run src/pages/IssueDetail.agentChatPanel.test.tsx src/pages/IssueDetail.mobile.test.tsx src/pages/IssueDetail.requestBudget.test.tsx src/components/IssueMonitorBanner.test.tsx` 等。
- [ ] **Step 3:** Commit。

### Task 5: Agent 列表 / 详情 / 新建

**Files:**
- Modify: `ui/src/pages/Agents.tsx`、`ui/src/pages/AgentDetail.tsx`、`ui/src/pages/NewAgent.tsx`
- Modify: `ui/src/components/AgentConfigForm.tsx`、`agent-config-primitives.tsx`、`NewAgentDialog.tsx`、`AgentActionButtons.tsx`、`agent-detail/AgentPanels.tsx`、`AgentLifecycleStatus.tsx`

- [ ] **Step 1:** 翻译可见文案。
- [ ] **Step 2:** 运行相关测试（grep `pages/Agents` / `AgentDetail` / `AgentConfigForm` 对应测试文件）。
- [ ] **Step 3:** Commit。

### Task 6: 对话

**Files:**
- Modify: `ui/src/pages/AgentChat.tsx`、`ui/src/pages/AgentChats.tsx`、`ui/src/components/AgentConversationsSidebar.tsx`、`ui/src/components/AgentChatSidebar.tsx`

- [ ] **Step 1:** 翻译可见文案。
- [ ] **Step 2:** 运行相关测试。
- [ ] **Step 3:** Commit。

### Task 7: 决策与审批

**Files:**
- Modify: `ui/src/pages/WhatNeedsMe.tsx`、`ui/src/pages/DecisionQueuePage.tsx`
- Modify: `ui/src/components/DecisionCard.tsx`、`DecisionResolver.tsx`、`DecisionQueueRail.tsx`、`DecisionsToolbar.tsx`、`DecisionShelf.tsx`、`DecisionDateChips.tsx`、`DecisionTriageStrip.tsx`、`DecisionHistoryPanel.tsx`、`AttentionViews.tsx`、`AttentionQueueRow.tsx`
- Modify: `ui/src/components/ApprovalCard.tsx`、`ui/src/pages/Approvals.tsx`、`ui/src/pages/ApprovalDetail.tsx`

- [ ] **Step 1:** 翻译可见文案。
- [ ] **Step 2:** 运行相关测试：`src/components/DecisionCard.test.tsx`、`DecisionResolver.test.tsx`、`TaskDecisionRecord.test.tsx` 等。
- [ ] **Step 3:** Commit。

### Task 8: 设置 / 认证 / 404 / 引导

**Files:**
- Modify: `ui/src/pages/CompanySettings.tsx`、`ui/src/components/CompanySettingsSidebar.tsx`
- Modify: `ui/src/pages/Auth.tsx`、`ui/src/pages/NotFound.tsx`
- Modify: `ui/src/components/OnboardingWizard.tsx`、`ui/src/components/OnboardingChat.tsx`

- [ ] **Step 1:** 翻译可见文案。
- [ ] **Step 2:** 运行相关测试（OnboardingWizard.*.test.tsx、Auth.test.tsx 等）。
- [ ] **Step 3:** Commit。

### Task 9: 全量验证

- [ ] **Step 1:** `pnpm --filter @paperclipai/ui typecheck`
- [ ] **Step 2:** 跑改动文件相关的 UI 测试集合（按变更文件选择）。
- [ ] **Step 3:** 更新文档 / 收尾。
