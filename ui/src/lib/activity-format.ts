import { googleWorkspaceToolTitle, type Agent } from "@paperclipai/shared";
import type { CompanyUserProfile } from "./company-members";
import { formatReviewPolicyValue } from "./review-policy";

type ActivityDetails = Record<string, unknown> | null | undefined;

type ActivityParticipant = {
  type: "agent" | "user";
  agentId?: string | null;
  userId?: string | null;
};

type ActivityIssueReference = {
  id?: string | null;
  identifier?: string | null;
  title?: string | null;
};

interface ActivityFormatOptions {
  agentMap?: Map<string, Agent>;
  userProfileMap?: Map<string, CompanyUserProfile>;
  currentUserId?: string | null;
}

const ACTIVITY_ROW_VERBS: Record<string, string> = {
  "issue.created": "创建了",
  "issue.updated": "更新了",
  "issue.read_marked": "已读",
  "issue.read_unmarked": "标为未读",
  "issue.checked_out": "认领了",
  "issue.released": "释放了",
  "issue.comment_added": "评论了",
  "issue.comment_cancelled": "取消了排队中的评论",
  "issue.queued_comment_edited": "编辑了排队中的评论",
  "issue.queued_comments_reordered": "调整了排队评论的顺序",
  "issue.queued_comment_discarded": "丢弃了排队中的评论",
  "issue.comment_deleted": "删除了一条评论",
  "issue.attachment_added": "添加了附件",
  "issue.attachment_removed": "移除了附件",
  "issue.document_created": "创建了文档",
  "issue.document_updated": "更新了文档",
  "issue.document_locked": "锁定了文档",
  "issue.document_unlocked": "解锁了文档",
  "issue.document_deleted": "删除了文档",
  "issue.monitor_scheduled": "安排了监控",
  "issue.monitor_triggered": "触发了监控",
  "issue.monitor_cleared": "清除了监控",
  "issue.monitor_skipped": "跳过了监控",
  "issue.monitor_exhausted": "耗尽了监控",
  "issue.monitor_recovery_wake_queued": "排队了监控恢复",
  "issue.monitor_recovery_issue_created": "创建了监控恢复任务",
  "issue.monitor_escalated_to_board": "升级了监控",
  "issue.commented": "评论了",
  "issue.deleted": "删除了",
  "issue.successful_run_handoff_required": "标记了缺少下一步",
  "issue.successful_run_handoff_resolved": "记录了已选的下一步",
  "issue.successful_run_handoff_escalated": "升级了缺少下一步",
  "issue.accepted_plan_decomposition_updated": "更新了已接受计划的拆分",
  "issue.recovery_action_opened": "发起了恢复操作",
  "issue.workspace_recovered": "恢复了已保存的工作",
  "issue.retry_continued_from_saved_work": "从已保存的工作继续",
  "issue.workspace_recovery_requested": "请求了工作区恢复",
  "issue.previous_run_files_waiting": "仍在保存上次运行的文件",
  "issue.previous_run_files_lost": "从上次保存处继续",
  "issue.recovery_action_resolved": "解决了恢复操作",
  "issue.recovery_action_escalated": "升级了恢复操作",
  "agent.created": "创建了",
  "agent.updated": "更新了",
  "agent.paused": "暂停了",
  "agent.resumed": "恢复了",
  "agent.error_cleared": "清除了错误",
  "agent.terminated": "终止了",
  "agent.key_created": "创建了 API key",
  "agent.budget_updated": "更新了预算",
  "agent.runtime_session_reset": "重置了会话",
  "heartbeat.invoked": "触发了心跳",
  "heartbeat.cancelled": "取消了心跳",
  "heartbeat.output_stale_source_resolved": "系统折叠了过期运行",
  "heartbeat.output_stale_recovery_recursion_refused": "拒绝了递归恢复",
  "approval.created": "请求了审批",
  "approval.approved": "批准了",
  "approval.rejected": "拒绝了",
  // Interaction outcomes (PAP-16506). An agent may now resolve one — including a
  // review of its own work — so these must read as outcomes in the feed instead
  // of falling through to the raw "issue thread interaction accepted" action id.
  // `details.interactionKind` sharpens the wording; see INTERACTION_OUTCOME_LABELS.
  "issue.thread_interaction_created": "请求了决策",
  "issue.thread_interaction_accepted": "接受了请求",
  "issue.thread_interaction_rejected": "拒绝了请求",
  "issue.thread_interaction_answered": "回答了请求",
  "issue.thread_interaction_withdrawn": "撤回了请求",
  "issue.thread_interaction_cancelled": "取消了请求",
  "issue.thread_interaction_skipped": "跳过了请求",
  "issue.thread_interaction_dismissed": "暂缓了请求",
  "issue.thread_interaction_expired": "请求已过期",
  "issue.thread_interaction_item_verdicts_submitted": "提交了裁决",
  "issue.stalled_review_decided": "记录了评审结论",
  "project.created": "创建了",
  "project.updated": "更新了",
  "project.deleted": "删除了",
  "goal.created": "创建了",
  "goal.updated": "更新了",
  "goal.deleted": "删除了",
  "cost.reported": "上报了成本",
  "cost.recorded": "记录了成本",
  "company.created": "创建了组织",
  "company.updated": "更新了组织",
  "company.archived": "归档了",
  "company.reactivated": "重新激活了",
  "company.budget_updated": "更新了预算",
  "audit.exported": "导出了 Agent 审计日志",
  "tool_app.connected": "连接了",
  "tool_app.oauth_connected": "连接了凭据",
  "tool_app.oauth_failed": "连接凭据失败",
  "tool_app.oauth_access_finalized": "完成了凭据授权",
  "tool_app.finished": "完成了设置",
  "tool_app.reconnected": "重新连接了",
  "tool_application.archived": "移除了",
  "tool_connection.created": "创建了",
  "tool_connection.updated": "更新了",
  "tool_connection.archived": "移除了",
  "tool_connection.sign_in_cancelled": "取消了登录",
  "tool_connection.catalog_refresh": "刷新了操作",
  "tool_connection.installs_synced": "变更了 Agent 安装",
  "tool_connection.install_access_extended": "扩展了 Agent 访问",
  "tool_connection.grant_audience_replaced": "变更了人工访问",
  "tool_connection.grant_added": "添加了凭据",
  "tool_connection.grant_revoked": "撤销了凭据",
  "tool_connection.google_access_ended": "确认了 Google 访问已结束",
  "tool_connection.google_access_not_ended": "停止尝试结束 Google 访问",
  "tool_connection.grant_delegated": "委托了凭据",
  "tool_connection.grant_delegation_revoked": "撤销了凭据委托",
  "tool_connection.content_deletion_requested": "请求删除已存储的内容",
  "tool_connection.content_deletion_started": "开始删除已存储的内容",
  "tool_connection.content_deleted": "删除了已存储的内容",
  "issue.connection_content_deleted": "删除了已连接应用的内容",
  "issue.connection_content_deletion_incomplete": "部分删除了已连接应用的内容",
};

const ISSUE_ACTIVITY_LABELS: Record<string, string> = {
  "issue.created": "创建了任务",
  "issue.updated": "更新了任务",
  "issue.checked_out": "认领了任务",
  "issue.released": "释放了任务",
  "issue.comment_added": "添加了评论",
  "issue.comment_cancelled": "取消了排队中的评论",
  "issue.queued_comment_edited": "编辑了排队中的评论",
  "issue.queued_comments_reordered": "调整了排队评论的顺序",
  "issue.queued_comment_discarded": "丢弃了排队中的评论",
  "issue.comment_deleted": "删除了一条评论",
  "issue.feedback_vote_saved": "保存了对 AI 输出的反馈",
  "issue.attachment_added": "添加了附件",
  "issue.attachment_removed": "移除了附件",
  "issue.document_created": "创建了文档",
  "issue.document_updated": "更新了文档",
  "issue.document_locked": "锁定了文档",
  "issue.document_unlocked": "解锁了文档",
  "issue.document_deleted": "删除了文档",
  "issue.monitor_scheduled": "安排了监控",
  "issue.monitor_triggered": "触发了监控",
  "issue.monitor_cleared": "清除了监控",
  "issue.monitor_skipped": "跳过了监控",
  "issue.monitor_exhausted": "耗尽了监控",
  "issue.monitor_recovery_wake_queued": "排队了监控恢复唤醒",
  "issue.monitor_recovery_issue_created": "创建了监控恢复任务",
  "issue.monitor_escalated_to_board": "就监控请求用户输入",
  "issue.deleted": "删除了任务",
  "issue.successful_run_handoff_required": "运行已结束，但没有明确的下一步",
  "issue.successful_run_handoff_resolved": "已选择下一步",
  "issue.successful_run_handoff_escalated": "运行已结束但没有下一步 - 已升级为恢复处理",
  "issue.cross_issue_influence_cap_rejected": "达到了单次运行的跨任务写入上限",
  "issue.cross_issue_influence_observed": "执行了一次跨任务写入",
  "issue.attribution_spoof_rejected": "试图自行指定负责人",
  "issue.recovery_action_opened": "发起了限定范围的恢复操作",
  "issue.workspace_recovered": "已恢复保存的工作。",
  "issue.retry_continued_from_saved_work": "重试从已保存的工作继续。",
  "issue.workspace_recovery_requested": "请求了工作区恢复",
  "issue.previous_run_files_waiting": "仍在尝试保存上次运行未保存的文件。保存完成后才会启动新的运行。Paperclip 会持续自动尝试。",
  "issue.previous_run_files_lost": "无法保存上次运行未保存的文件，因为它们已经不存在。此任务将从上次保存处继续。",
  "issue.recovery_action_resolved": "解决了恢复操作",
  "issue.recovery_action_escalated": "升级了恢复操作",
  "issue.accepted_plan_decomposition_updated": "更新了已接受计划的拆分",
  "agent.created": "创建了 Agent",
  "agent.updated": "更新了 Agent",
  "agent.paused": "暂停了 Agent",
  "agent.resumed": "恢复了 Agent",
  "agent.error_cleared": "清除了 Agent 错误",
  "agent.terminated": "终止了 Agent",
  "heartbeat.invoked": "触发了心跳",
  "heartbeat.cancelled": "取消了心跳",
  "heartbeat.output_stale_source_resolved": "系统折叠了过期运行",
  "heartbeat.output_stale_recovery_recursion_refused": "拒绝了递归恢复升级",
  "approval.created": "请求了审批",
  "approval.approved": "批准了审批",
  "approval.rejected": "拒绝了审批",
  "issue.thread_interaction_created": "请求了决策",
  "issue.thread_interaction_accepted": "接受了请求",
  "issue.thread_interaction_rejected": "拒绝了请求",
  "issue.thread_interaction_answered": "回答了请求",
  "issue.thread_interaction_withdrawn": "撤回了请求",
  "issue.thread_interaction_cancelled": "取消了请求",
  "issue.thread_interaction_skipped": "跳过了请求",
  "issue.thread_interaction_dismissed": "暂缓了请求",
  "issue.thread_interaction_expired": "请求已过期",
  "issue.thread_interaction_item_verdicts_submitted": "提交了对请求的裁决",
  "issue.stalled_review_decided": "记录了评审结论",
  "issue.connection_content_deleted": "删除了已连接应用的内容",
  "issue.connection_content_deletion_incomplete": "部分删除了已连接应用的内容；部分仍在使用中",
};

const ENTITY_LABELS: Record<string, string> = {
  company: "该组织",
  agent: "一个 Agent",
  goal: "一个目标",
  project: "一个项目",
  routine: "一个例行任务",
  heartbeat_run: "一次运行",
  approval: "一项审批",
  tool_connection: "该连接",
  tool_application: "该应用",
};

function readText(value: unknown): string | null {
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

function googleProviderAccessResult(details: ActivityDetails): string | null {
  const access = asRecord(details?.providerAccess);
  return access?.provider === "google" ? readText(access.result) : null;
}

function formatToolLabel(details: ActivityDetails): string {
  const name = readText(details?.upstreamToolName)
    ?? readText(details?.tool)?.replace(/^(?:mcp|app)\.[^:]*:|^(?:mcp|app)\.[a-z0-9-]*-[0-9a-f]{8}\./, "").replace(/-[0-9a-f]{16}$/, "");
  const title = readText(details?.toolTitle);
  if (!name) return title ?? "一个应用操作";
  return googleWorkspaceToolTitle(name, title) ?? name.replace(/[._-]+/g, " ");
}

export function formatActivityEntityLabel(entityType: string, details?: Record<string, unknown> | null): string {
  const name = readText(details?.name);
  if (entityType === "tool_application" && name) return name;
  if (entityType === "tool_connection" && googleProviderAccessResult(details)) return "Google Workspace 连接";
  return ENTITY_LABELS[entityType] ?? entityType.replace(/[._]+/g, " ");
}

export function formatActivityOutcome(action: string, details?: Record<string, unknown> | null): string | null {
  if (action === "tool_application.archived" && details?.reason === "last_connection_removed") {
    return "它的最后一个连接已被移除。";
  }
  return null;
}

/**
 * `issue.stalled_review_decided` carries the verb the actor chose, so the line
 * names the verdict ("approved the review") rather than the generic action.
 * Mirrors `StalledReviewDecisionAction` in shared.
 */
const STALLED_REVIEW_DECISION_LABELS: Record<string, string> = {
  approve: "批准了评审",
  request_changes: "要求修改评审",
  send_back: "将评审退回处理",
};

/**
 * `issue.thread_interaction_accepted` / `_rejected` fire for *every* interaction
 * kind, not only for a review. A task suggestion or a question is accepted, not
 * approved, so the kind on the event picks the verb. Kinds absent from a map
 * keep the neutral "accepted the request" wording from the tables above, which
 * is also the fallback for an event that carries no kind.
 */
const INTERACTION_ACCEPTED_LABELS: Record<string, string> = {
  request_confirmation: "批准了请求",
  request_checkbox_confirmation: "批准了请求",
  suggest_tasks: "接受了任务建议",
  ask_user_questions: "接受了回答",
};

const INTERACTION_REJECTED_LABELS: Record<string, string> = {
  request_confirmation: "拒绝了请求",
  request_checkbox_confirmation: "拒绝了请求",
  suggest_tasks: "拒绝了任务建议",
  ask_user_questions: "拒绝了问题",
};

/**
 * Kind-aware wording for an interaction outcome, or `null` when the tables
 * above already say it well enough.
 */
function formatInteractionOutcomeLabel(action: string, details: ActivityDetails): string | null {
  const table = action === "issue.thread_interaction_accepted"
    ? INTERACTION_ACCEPTED_LABELS
    : action === "issue.thread_interaction_rejected"
      ? INTERACTION_REJECTED_LABELS
      : null;
  if (!table) return null;
  const kind = typeof details?.interactionKind === "string" ? details.interactionKind : null;
  return kind ? table[kind] ?? null : null;
}

function asRecord(value: unknown): Record<string, unknown> | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  return value as Record<string, unknown>;
}

function humanizeValue(value: unknown): string {
  if (typeof value !== "string") return String(value ?? "none");
  return value.replace(/_/g, " ");
}

function isActivityParticipant(value: unknown): value is ActivityParticipant {
  const record = asRecord(value);
  if (!record) return false;
  return record.type === "agent" || record.type === "user";
}

function isActivityIssueReference(value: unknown): value is ActivityIssueReference {
  return asRecord(value) !== null;
}

function readParticipants(details: ActivityDetails, key: string): ActivityParticipant[] {
  const value = details?.[key];
  if (!Array.isArray(value)) return [];
  return value.filter(isActivityParticipant);
}

function readIssueReferences(details: ActivityDetails, key: string): ActivityIssueReference[] {
  const value = details?.[key];
  if (!Array.isArray(value)) return [];
  return value.filter(isActivityIssueReference);
}

function formatUserLabel(userId: string | null | undefined, options: ActivityFormatOptions = {}): string {
  if (!userId) return "用户";
  if (userId === "local-board") return options.userProfileMap?.get(userId)?.label ?? "本地用户";
  if (options.currentUserId && userId === options.currentUserId) return "你";
  const profile = options.userProfileMap?.get(userId);
  if (profile) return profile.label;
  return `用户 ${userId.slice(0, 5)}`;
}

function formatParticipantLabel(participant: ActivityParticipant, options: ActivityFormatOptions): string {
  if (participant.type === "agent") {
    const agentId = participant.agentId ?? "";
    return options.agentMap?.get(agentId)?.name ?? "Agent";
  }
  return formatUserLabel(participant.userId, options);
}

function formatIssueReferenceLabel(reference: ActivityIssueReference): string {
  if (reference.identifier) return reference.identifier;
  if (reference.title) return reference.title;
  if (reference.id) return reference.id.slice(0, 8);
  return "任务";
}

function formatChangedEntityLabel(
  singular: string,
  plural: string,
  labels: string[],
): string {
  if (labels.length <= 0) return plural;
  if (labels.length === 1) return `${singular} ${labels[0]}`;
  return `${labels.length} 个${plural}`;
}

function readNumber(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  return null;
}

function readStringArrayLength(value: unknown): number {
  if (!Array.isArray(value)) return 0;
  return value.filter((entry) => typeof entry === "string" && entry.length > 0).length;
}

function formatAcceptedPlanDecompositionDetail(details: ActivityDetails): string | null {
  if (!details) return null;
  const status = typeof details.status === "string" ? details.status : null;
  const requested = readNumber(details.requestedChildCount);
  const totalChildren = readStringArrayLength(details.childIssueIds);
  const newlyCreated = readStringArrayLength(details.newlyCreatedChildIssueIds);
  const reused = Math.max(0, totalChildren - newlyCreated);
  const parts: string[] = [];
  if (newlyCreated > 0) parts.push(`新建了 ${newlyCreated} 个`);
  if (reused > 0) parts.push(`复用了 ${reused} 个已有`);
  if (parts.length === 0 && requested !== null) parts.push(`请求了 ${requested} 个`);
  const summary = parts.length > 0 ? parts.join(", ") : null;
  if (status === "completed" && summary) return `拆分已完成（${summary}）`;
  if (status === "completed") return "拆分已完成";
  if (status === "in_flight" && summary) return `拆分进行中（${summary}）`;
  return summary;
}

function formatIssueUpdatedVerb(details: ActivityDetails): string | null {
  if (!details) return null;
  const previous = asRecord(details._previous) ?? {};
  if (details.status !== undefined) {
    const from = previous.status;
    const to = humanizeValue(details.status === "in_review" && details.externalConversationState === "waiting" ? "idle" : details.status);
    return from
      ? `将状态从 ${humanizeValue(from)} 改为 ${to}`
      : `将状态改为 ${to}`;
  }
  if (details.priority !== undefined) {
    const from = previous.priority;
    return from
      ? `将优先级从 ${humanizeValue(from)} 改为 ${humanizeValue(details.priority)}`
      : `将优先级改为 ${humanizeValue(details.priority)}`;
  }
  return null;
}

function formatAssigneeName(details: ActivityDetails, options: ActivityFormatOptions): string | null {
  if (!details) return null;
  const agentId = details.assigneeAgentId;
  const userId = details.assigneeUserId;
  if (typeof agentId === "string" && agentId) {
    return options.agentMap?.get(agentId)?.name ?? "Agent";
  }
  if (typeof userId === "string" && userId) {
    return formatUserLabel(userId, options);
  }
  return null;
}

function formatIssueUpdatedAction(details: ActivityDetails, options: ActivityFormatOptions = {}): string | null {
  if (!details) return null;
  const previous = asRecord(details._previous) ?? {};
  const parts: string[] = [];

  if (details.status !== undefined) {
    const from = previous.status;
    const to = humanizeValue(details.status === "in_review" && details.externalConversationState === "waiting" ? "idle" : details.status);
    parts.push(
      from
        ? `将状态从 ${humanizeValue(from)} 改为 ${to}`
        : `将状态改为 ${to}`,
    );
  }
  if (details.priority !== undefined) {
    const from = previous.priority;
    parts.push(
      from
        ? `将优先级从 ${humanizeValue(from)} 改为 ${humanizeValue(details.priority)}`
        : `将优先级改为 ${humanizeValue(details.priority)}`,
    );
  }
  if (details.assigneeAgentId !== undefined || details.assigneeUserId !== undefined) {
    const assigneeName = formatAssigneeName(details, options);
    parts.push(assigneeName ? `将负责人设为 ${assigneeName}` : "清除了负责人");
  }
  if (details.reviewPolicy !== undefined) {
    // `null` is the default ("anyone can approve"), so it must not read as
    // "changed the review policy to none" (PAP-16506).
    parts.push(`将可审批人改为 ${formatReviewPolicyValue(details.reviewPolicy)}`);
  }
  if (details.title !== undefined) parts.push("更新了标题");
  if (details.description !== undefined) parts.push("更新了描述");

  return parts.length > 0 ? parts.join(", ") : null;
}

function formatStructuredIssueChange(input: {
  action: string;
  details: ActivityDetails;
  options: ActivityFormatOptions;
  forIssueDetail: boolean;
}): string | null {
  const details = input.details;
  if (!details) return null;

  if (input.action === "issue.blockers_updated") {
    const added = readIssueReferences(details, "addedBlockedByIssues").map(formatIssueReferenceLabel);
    const removed = readIssueReferences(details, "removedBlockedByIssues").map(formatIssueReferenceLabel);
    if (added.length > 0 && removed.length === 0) {
      const changed = formatChangedEntityLabel("阻塞项", "阻塞项", added);
      return `添加了${changed}`;
    }
    if (removed.length > 0 && added.length === 0) {
      const changed = formatChangedEntityLabel("阻塞项", "阻塞项", removed);
      return `移除了${changed}`;
    }
    return "更新了阻塞项";
  }

  if (input.action === "issue.reviewers_updated" || input.action === "issue.approvers_updated") {
    const added = readParticipants(details, "addedParticipants").map((participant) => formatParticipantLabel(participant, input.options));
    const removed = readParticipants(details, "removedParticipants").map((participant) => formatParticipantLabel(participant, input.options));
    const singular = input.action === "issue.reviewers_updated" ? "评审人" : "审批人";
    const plural = singular;
    if (added.length > 0 && removed.length === 0) {
      const changed = formatChangedEntityLabel(singular, plural, added);
      return `添加了${changed}`;
    }
    if (removed.length > 0 && added.length === 0) {
      const changed = formatChangedEntityLabel(singular, plural, removed);
      return `移除了${changed}`;
    }
    return `更新了${plural}`;
  }

  return null;
}

export function formatActivityVerb(
  action: string,
  details?: Record<string, unknown> | null,
  options: ActivityFormatOptions = {},
): string {
  if (action.startsWith("tool_gateway.")) {
    const tool = formatToolLabel(details);
    const isTest = details?.source === "test";
    if (action === "tool_gateway.call_completed") return `${isTest ? "测试了" : "使用了"} ${tool}`;
    if (action === "tool_gateway.call_allowed") return `${isTest ? "开始测试" : "获准使用"} ${tool}`;
    if (action === "tool_gateway.call_denied") return `被阻止使用 ${tool}`;
    if (action === "tool_gateway.approval_requested") return `请求使用 ${tool}`;
    if (action === "tool_gateway.call_failed") return `无法${isTest ? "测试" : "使用"} ${tool}`;
    if (action === "tool_gateway.call_deferred") return `未能完成${isTest ? "测试" : "使用"} ${tool}`;
    if (action === "tool_gateway.session_created") return "打开了一个应用会话";
    if (action === "tool_gateway.session_rejected") return "被阻止打开应用会话";
    if (action === "tool_gateway.discovery") return "发现了应用操作";
  }

  if (action === "issue.updated") {
    const issueUpdatedVerb = formatIssueUpdatedVerb(details);
    if (issueUpdatedVerb) return issueUpdatedVerb;
  }

  if (action === "issue.stalled_review_decided") {
    const decision = typeof details?.action === "string" ? details.action : null;
    const label = decision ? STALLED_REVIEW_DECISION_LABELS[decision] : null;
    if (label) return label;
  }

  const outcomeLabel = formatInteractionOutcomeLabel(action, details);
  if (outcomeLabel) return outcomeLabel;

  const structuredChange = formatStructuredIssueChange({
    action,
    details,
    options,
    forIssueDetail: false,
  });
  if (structuredChange) return structuredChange;

  return ACTIVITY_ROW_VERBS[action] ?? action.replace(/[._]/g, " ");
}

export function formatIssueActivityAction(
  action: string,
  details?: Record<string, unknown> | null,
  options: ActivityFormatOptions = {},
): string {
  if (action === "issue.updated") {
    const issueUpdatedAction = formatIssueUpdatedAction(details, options);
    if (issueUpdatedAction) return issueUpdatedAction;
  }

  const structuredChange = formatStructuredIssueChange({
    action,
    details,
    options,
    forIssueDetail: true,
  });
  if (structuredChange) return structuredChange;

  if (action === "issue.accepted_plan_decomposition_updated") {
    const detail = formatAcceptedPlanDecompositionDetail(details);
    if (detail) return detail;
  }

  if (action === "issue.stalled_review_decided") {
    const decision = typeof details?.action === "string" ? details.action : null;
    const label = decision ? STALLED_REVIEW_DECISION_LABELS[decision] : null;
    if (label) return label;
  }

  const outcomeLabel = formatInteractionOutcomeLabel(action, details);
  if (outcomeLabel) return outcomeLabel;

  if (action.startsWith("issue.monitor_") && details) {
    const serviceName = typeof details.serviceName === "string" && details.serviceName.trim()
      ? details.serviceName.trim()
      : null;
    const base = ISSUE_ACTIVITY_LABELS[action] ?? action.replace(/[._]/g, " ");
    return serviceName ? `${base}（${serviceName}）` : base;
  }

  if (
    (
      action === "issue.document_created" ||
      action === "issue.document_updated" ||
      action === "issue.document_locked" ||
      action === "issue.document_unlocked" ||
      action === "issue.document_deleted"
    ) &&
    details
  ) {
    const key = typeof details.key === "string" ? details.key : "文档";
    const title = typeof details.title === "string" && details.title ? ` (${details.title})` : "";
    return `${ISSUE_ACTIVITY_LABELS[action] ?? action} ${key}${title}`;
  }

  return ISSUE_ACTIVITY_LABELS[action] ?? action.replace(/[._]/g, " ");
}
