import type { Agent } from "@paperclipai/shared";
import { describe, expect, it } from "vitest";
import {
  formatActivityEntityLabel,
  formatActivityOutcome,
  formatActivityVerb,
  formatIssueActivityAction,
} from "./activity-format";

describe("activity formatting", () => {
  const agentMap = new Map<string, Agent>([
    ["agent-reviewer", { id: "agent-reviewer", name: "Reviewer Bot" } as Agent],
    ["agent-approver", { id: "agent-approver", name: "Approver Bot" } as Agent],
  ]);

  it("labels a Slack settlement as idle while retaining actual review wording", () => {
    const details = { status: "in_review", externalConversationState: "waiting" };
    expect(formatActivityVerb("issue.updated", details)).toBe("将状态改为 idle");
    expect(formatIssueActivityAction("issue.updated", details)).toBe("将状态改为 idle");
    expect(formatActivityVerb("issue.updated", { status: "in_review" })).toBe("将状态改为 in review");
  });

  it("uses readable verbs for task read-state changes", () => {
    expect(formatActivityVerb("issue.read_marked")).toBe("已读");
    expect(formatActivityVerb("issue.read_unmarked")).toBe("标为未读");
  });

  it("formats blocker activity using linked issue identifiers", () => {
    const details = {
      addedBlockedByIssues: [
        { id: "issue-2", identifier: "PAP-22", title: "Blocked task" },
      ],
      removedBlockedByIssues: [],
    };

    expect(formatActivityVerb("issue.blockers_updated", details)).toBe("添加了阻塞项 PAP-22");
    expect(formatIssueActivityAction("issue.blockers_updated", details)).toBe("添加了阻塞项 PAP-22");
  });

  it("formats reviewer activity using agent names", () => {
    const details = {
      addedParticipants: [
        { type: "agent", agentId: "agent-reviewer", userId: null },
      ],
      removedParticipants: [],
    };

    expect(formatActivityVerb("issue.reviewers_updated", details, { agentMap })).toBe("添加了评审人 Reviewer Bot");
    expect(formatIssueActivityAction("issue.reviewers_updated", details, { agentMap })).toBe("添加了评审人 Reviewer Bot");
  });

  it("formats approver removals using user-aware labels", () => {
    const details = {
      addedParticipants: [],
      removedParticipants: [
        { type: "user", agentId: null, userId: "local-board" },
      ],
    };

    expect(formatActivityVerb("issue.approvers_updated", details)).toBe("移除了审批人 本地用户");
    expect(formatIssueActivityAction("issue.approvers_updated", details)).toBe("移除了审批人 本地用户");
  });

  it("falls back to updated wording when reviewers are both added and removed", () => {
    const details = {
      addedParticipants: [
        { type: "agent", agentId: "agent-reviewer", userId: null },
      ],
      removedParticipants: [
        { type: "agent", agentId: "agent-approver", userId: null },
      ],
    };

    expect(formatActivityVerb("issue.reviewers_updated", details, { agentMap })).toBe("更新了评审人");
    expect(formatIssueActivityAction("issue.reviewers_updated", details, { agentMap })).toBe("更新了评审人");
  });

  it("formats monitor activity with direct verbs", () => {
    expect(formatActivityVerb("issue.monitor_scheduled")).toBe("安排了监控");
    expect(formatActivityVerb("issue.monitor_exhausted")).toBe("耗尽了监控");
    expect(formatIssueActivityAction("issue.monitor_triggered")).toBe("触发了监控");
    expect(formatIssueActivityAction("issue.monitor_cleared")).toBe("清除了监控");
    expect(formatIssueActivityAction("issue.monitor_recovery_issue_created")).toBe("创建了监控恢复任务");
  });

  it("labels each queued-comment queue mutation", () => {
    expect(formatActivityVerb("issue.queued_comment_edited")).toBe("编辑了排队中的评论");
    expect(formatActivityVerb("issue.queued_comments_reordered")).toBe("调整了排队评论的顺序");
    expect(formatActivityVerb("issue.queued_comment_discarded")).toBe("丢弃了排队中的评论");
    expect(formatIssueActivityAction("issue.queued_comment_edited")).toBe("编辑了排队中的评论");
    expect(formatIssueActivityAction("issue.queued_comments_reordered")).toBe("调整了排队评论的顺序");
    expect(formatIssueActivityAction("issue.queued_comment_discarded")).toBe("丢弃了排队中的评论");
  });

  // PAP-16506 P4: agents can now resolve an interaction, including a review of
  // their own work, so an outcome has to read as an outcome in the timeline
  // instead of leaking the raw action id.
  it("reads an interaction outcome as an outcome, whoever gave it", () => {
    expect(formatIssueActivityAction("issue.thread_interaction_accepted")).toBe("接受了请求");
    expect(formatIssueActivityAction("issue.thread_interaction_rejected")).toBe("拒绝了请求");
    expect(formatIssueActivityAction("issue.thread_interaction_withdrawn")).toBe("撤回了请求");
    expect(formatIssueActivityAction("issue.thread_interaction_expired")).toBe("请求已过期");
    expect(formatActivityVerb("issue.thread_interaction_accepted")).toBe("接受了请求");
    expect(formatActivityVerb("issue.thread_interaction_rejected")).toBe("拒绝了请求");
  });

  // The accepted/rejected actions fire for every interaction kind, so only a
  // confirmation may read as an approval.
  it("says 'approved' only for a confirmation, never for a suggestion or a question", () => {
    expect(formatIssueActivityAction("issue.thread_interaction_accepted", { interactionKind: "request_confirmation" }))
      .toBe("批准了请求");
    expect(formatIssueActivityAction("issue.thread_interaction_accepted", { interactionKind: "request_checkbox_confirmation" }))
      .toBe("批准了请求");
    expect(formatIssueActivityAction("issue.thread_interaction_accepted", { interactionKind: "suggest_tasks" }))
      .toBe("接受了任务建议");
    expect(formatIssueActivityAction("issue.thread_interaction_accepted", { interactionKind: "ask_user_questions" }))
      .toBe("接受了回答");
    expect(formatIssueActivityAction("issue.thread_interaction_rejected", { interactionKind: "request_confirmation" }))
      .toBe("拒绝了请求");
    expect(formatIssueActivityAction("issue.thread_interaction_rejected", { interactionKind: "suggest_tasks" }))
      .toBe("拒绝了任务建议");
    expect(formatActivityVerb("issue.thread_interaction_accepted", { interactionKind: "suggest_tasks" }))
      .toBe("接受了任务建议");
  });

  it("keeps the neutral wording for a kind it does not know", () => {
    expect(formatIssueActivityAction("issue.thread_interaction_accepted", { interactionKind: "request_item_verdicts" }))
      .toBe("接受了请求");
    expect(formatIssueActivityAction("issue.thread_interaction_accepted", { interactionKind: "future_kind" }))
      .toBe("接受了请求");
    expect(formatIssueActivityAction("issue.thread_interaction_accepted", { interactionKind: 7 }))
      .toBe("接受了请求");
  });

  it("names the verb an actor chose on a stalled review", () => {
    expect(formatIssueActivityAction("issue.stalled_review_decided", { action: "approve" }))
      .toBe("批准了评审");
    expect(formatIssueActivityAction("issue.stalled_review_decided", { action: "request_changes" }))
      .toBe("要求修改评审");
    expect(formatIssueActivityAction("issue.stalled_review_decided", { action: "send_back" }))
      .toBe("将评审退回处理");
    expect(formatActivityVerb("issue.stalled_review_decided", { action: "approve" }))
      .toBe("批准了评审");
  });

  it("falls back to a generic verdict line when the decision verb is missing", () => {
    expect(formatIssueActivityAction("issue.stalled_review_decided")).toBe("记录了评审结论");
    expect(formatIssueActivityAction("issue.stalled_review_decided", { action: "shrug" }))
      .toBe("记录了评审结论");
  });

  it("describes a review-policy change without calling the default 'none'", () => {
    expect(formatIssueActivityAction("issue.updated", { reviewPolicy: null }))
      .toBe("将可审批人改为 任何人");
    expect(formatIssueActivityAction("issue.updated", { reviewPolicy: "human_only" }))
      .toBe("将可审批人改为 仅限人工");
    expect(formatIssueActivityAction("issue.updated", { reviewPolicy: "not_creator" }))
      .toBe("将可审批人改为 其他人");
  });

  it("uses plain next-step copy for successful-run handoff activity", () => {
    expect(formatActivityVerb("issue.successful_run_handoff_required")).toBe("标记了缺少下一步");
    expect(formatIssueActivityAction("issue.successful_run_handoff_required")).toBe("运行已结束，但没有明确的下一步");
    expect(formatIssueActivityAction("issue.successful_run_handoff_resolved")).toBe("已选择下一步");
    expect(formatIssueActivityAction("issue.successful_run_handoff_escalated")).toBe(
      "运行已结束但没有下一步 - 已升级为恢复处理",
    );
  });
  describe("connected app activity", () => {
    const connectionId = "7f3c2a10-5b4e-4d2a-9c1f-0e8d6b5a4c3d";
    const gatewayName = "mcp.google-workspace-7f3c2a10:gmail-get-message";
    const internalName = /__|[a-z]_[a-z]|[0-9a-f]{8}-[0-9a-f]{4}|7f3c2a10/i;

    it("names Google Workspace actions with the same label as the Permissions page", () => {
      const details = { tool: gatewayName, upstreamToolName: "gmail__get_message", connectionId };
      expect(formatActivityVerb("tool_gateway.call_completed", details)).toBe("使用了 Gmail: Get message");
      expect(formatActivityVerb("tool_gateway.call_completed", { ...details, source: "test" })).toBe("测试了 Gmail: Get message");
      expect(formatActivityVerb("tool_gateway.call_denied", details)).toBe("被阻止使用 Gmail: Get message");
      expect(formatActivityVerb("tool_gateway.approval_requested", details)).toBe("请求使用 Gmail: Get message");
      expect(formatActivityVerb("tool_gateway.call_completed", { ...details, toolTitle: "Read a message" }))
        .toBe("使用了 Gmail: Read a message");
      for (const action of [
        "tool_gateway.call_completed", "tool_gateway.call_allowed", "tool_gateway.call_denied",
        "tool_gateway.approval_requested", "tool_gateway.call_failed", "tool_gateway.call_deferred",
      ]) {
        expect(formatActivityVerb(action, details)).not.toMatch(internalName);
      }
    });

    it("keeps a readable name for other tools", () => {
      expect(formatActivityVerb("tool_gateway.call_completed", { tool: "get_repository" })).toBe("使用了 get repository");
      expect(formatActivityVerb("tool_gateway.call_completed", { tool: "create_issue", toolTitle: "Create issue" }))
        .toBe("使用了 Create issue");
      expect(formatActivityVerb("tool_gateway.call_denied", {})).toBe("被阻止使用 一个应用操作");
    });

    it("describes failed and delayed calls in words", () => {
      const details = { upstreamToolName: "calendar__list_events" };
      expect(formatActivityVerb("tool_gateway.call_failed", details)).toBe("无法使用 Calendar: List events");
      expect(formatActivityVerb("tool_gateway.call_deferred", details)).toBe("未能完成使用 Calendar: List events");
      expect(formatActivityVerb("tool_gateway.call_deferred", { ...details, source: "test" })).toBe("未能完成测试 Calendar: List events");
    });

    it("drops the connection namespace when a row has only the gateway tool name", () => {
      const verb = formatActivityVerb("tool_gateway.call_failed", { tool: gatewayName, connectionId });
      expect(verb).toBe("无法使用 gmail get message");
      expect(verb).not.toMatch(internalName);
    });

    it("drops the length-bound hash from a long gateway tool name", () => {
      const verb = formatActivityVerb("tool_gateway.call_failed", {
        tool: "mcp.app-gallery-github-connection:create-repository-0123456789abcdef",
        connectionId,
      });
      expect(verb).toBe("无法使用 create repository");
    });

    it("names a Google connection when its removal reports Google access", () => {
      const providerAccess = { provider: "google", result: "ended", outcomes: [] };
      expect(formatActivityVerb("tool_connection.archived", { transport: "remote_http", providerAccess })).toBe("移除了");
      expect(formatActivityEntityLabel("tool_connection", { providerAccess })).toBe("Google Workspace 连接");
      expect(formatActivityEntityLabel("tool_connection", { transport: "remote_http" })).toBe("该连接");
      expect(formatActivityOutcome("tool_connection.archived", { providerAccess })).toBeNull();
    });

    it("reads app removal as a sentence with the app's name", () => {
      const details = { type: "mcp", name: "Google Workspace", reason: "last_connection_removed" };
      expect(formatActivityVerb("tool_application.archived", details)).toBe("移除了");
      expect(formatActivityEntityLabel("tool_application", details)).toBe("Google Workspace");
      expect(formatActivityOutcome("tool_application.archived", details)).toBe("它的最后一个连接已被移除。");
      expect(formatActivityEntityLabel("tool_application", {})).toBe("该应用");
      expect(formatActivityEntityLabel("heartbeat_run", {})).toBe("一次运行");
      expect(formatActivityEntityLabel("company", {})).toBe("该组织");
    });

    it("describes stored content deletion in words", () => {
      expect(formatActivityVerb("tool_connection.content_deletion_requested")).toBe("请求删除已存储的内容");
      expect(formatActivityVerb("tool_connection.content_deleted")).toBe("删除了已存储的内容");
      expect(formatActivityVerb("issue.connection_content_deleted")).toBe("删除了已连接应用的内容");
      expect(formatActivityVerb("issue.connection_content_deletion_incomplete")).toBe("部分删除了已连接应用的内容");
      expect(formatIssueActivityAction("issue.connection_content_deleted")).toBe("删除了已连接应用的内容");
      expect(formatIssueActivityAction("issue.connection_content_deletion_incomplete"))
        .toBe("部分删除了已连接应用的内容；部分仍在使用中");
    });

    it("reads connect and reconnect rows without internal names", () => {
      expect(formatActivityVerb("tool_app.connected", { galleryKey: "google_workspace", applicationId: connectionId })).toBe("连接了");
      expect(formatActivityVerb("tool_app.reconnected", { healthStatus: "healthy" })).toBe("重新连接了");
    });
  });
});
