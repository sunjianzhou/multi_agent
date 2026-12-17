import { AlertTriangle, Info } from "lucide-react";
import { describe, expect, it } from "vitest";
import { completedActivitySummary } from "./completed-activity-summary";
import type {
  TaskChatActivityPhaseItem,
  TaskChatProviderActivityItem,
  TaskChatToolItem,
} from "./task-chat-model";

type Activity = TaskChatActivityPhaseItem["items"][number];
const tool = (
  name: string,
  status: TaskChatToolItem["status"] = "completed",
): TaskChatToolItem => ({
  id: name,
  kind: "tool",
  name,
  status,
  target: "private-command-or-path",
  detail: "private-output",
});
const provider = (
  family: TaskChatProviderActivityItem["family"],
  status: TaskChatProviderActivityItem["status"] = "completed",
): TaskChatProviderActivityItem => ({
  id: family,
  kind: "protocol",
  surface: "provider_activity",
  family,
  status,
  title: "provider internal title",
  eventType: "activity",
  details: [],
  steps: [],
  links: [],
  children: [],
});
const thought: Activity = {
  id: "thought",
  kind: "thinking",
  lines: ["Reasoning text"],
};

describe("completedActivitySummary", () => {
  it.each([
    "completed",
    "failed",
    "interrupted",
    "pending",
    "in_progress",
  ] as const)(
    "describes command attempts without claiming success (%s)",
    (status) => {
      expect(
        completedActivitySummary([
          tool("exec_command", status),
          tool("bash", status),
        ]).label,
      ).toBe("执行了命令");
    },
  );
  it("merges retries and hides reasoning, raw targets and output from the summary", () => {
    const summary = completedActivitySummary([
      thought,
      tool("read"),
      tool("exec_command", "failed"),
      tool("exec_command"),
    ]);
    expect(summary.label).toBe("读取了文件, 执行了命令");
    expect(summary.fullLabel).not.toMatch(/private|Reasoning|failed/);
  });
  it.each([
    ["read", "failed", "检查了文件"],
    ["read", "interrupted", "检查了文件"],
    ["apply_patch", "failed", "处理了文件"],
    ["apply_patch", "interrupted", "处理了文件"],
    ["read", "completed", "读取了文件"],
    ["apply_patch", "completed", "编辑了文件"],
  ] as const)(
    "does not claim an unsuccessful %s completed",
    (name, status, expected) => {
      expect(completedActivitySummary([tool(name, status)]).label).toBe(
        expected,
      );
    },
  );
  it("uses completed work once when a read or edit retry succeeds", () => {
    expect(
      completedActivitySummary([
        tool("read", "failed"),
        tool("apply_patch", "failed"),
        tool("read"),
        tool("apply_patch"),
      ]).label,
    ).toBe("读取了文件, 编辑了文件");
  });
  it("classifies native provider tools through the same taxonomy and keeps encounter order", () => {
    const native = {
      ...provider("tool_execution", "failed"),
      details: [{ label: "Name", value: "exec_command" }],
    };
    expect(
      completedActivitySummary([
        tool("read"),
        provider("research"),
        native,
        tool("bash"),
      ]).label,
    ).toBe("读取了文件, 搜索了网页, 执行了命令");
  });
  it("supports canonical operation identity when a native tool has no useful name", () => {
    const native = {
      ...provider("tool_execution"),
      details: [
        { label: "Name", value: "tool" },
        { label: "Operation", value: "execute" },
      ],
    };
    expect(completedActivitySummary([native]).label).toBe("执行了命令");
  });
  it("bounds many categories while keeping the complete accessible description", () => {
    const summary = completedActivitySummary([
      tool("read"),
      tool("exec_command"),
      tool("grep"),
      tool("apply_patch"),
      provider("research"),
    ]);
    expect(summary.label).toBe("读取了文件, 执行了命令 等");
    expect(summary.fullLabel).toBe(
      "读取了文件, 执行了命令, 搜索了文件, 编辑了文件, 搜索了网页",
    );
  });
  it("does not invent tool activity for thoughts-only groups or expose unknown identifiers", () => {
    expect(completedActivitySummary([thought]).label).toBe(
      "思考了任务",
    );
    expect(completedActivitySummary([tool("opaque_8792")]).label).toBe(
      "使用了工具",
    );
    expect(
      completedActivitySummary([tool("mcp__github__get_pull_request")]).label,
    ).toBe("使用了已连接的工具");
  });
  it("shows the preserved pricing estimate as informational, not a billing receipt", () => {
    const summary = "Pi estimates this turn at $0.000617 from its model prices. Billing cost is unverified.";
    expect(completedActivitySummary([{
      ...provider("provider_notice", "informational"), summary,
      details: [{ label: "Severity", value: "info" }],
    }])).toEqual({ label: summary, fullLabel: summary, icon: Info });
  });
  it.each(["warning", "error", undefined])("retains warning/error icons and safe notice text (%s)", (severity) => {
    const summary = "Provider request needs attention.";
    const result = completedActivitySummary([{
      ...provider("provider_notice", severity === "error" ? "failed" : "informational"),
      details: [
        { label: "Summary", value: summary },
        ...(severity ? [{ label: "Severity", value: severity }] : []),
      ],
    }]);
    expect(result).toEqual({ label: summary, fullLabel: summary, icon: AlertTriangle });
  });
  it("uses a generic fallback without promoting arbitrary detail fields", () => {
    expect(completedActivitySummary([{
      ...provider("provider_notice", "informational"), summary: "  ",
      details: [{ label: "Raw input", value: "private-command-or-path" }],
    }]).label).toBe("收到服务商更新");
  });
  it("does not hide a failed notice behind informational metadata", () => {
    expect(completedActivitySummary([{
      ...provider("provider_notice", "failed"), summary: "Provider failed.",
      details: [{ label: "Severity", value: "info" }],
    }]).icon).toBe(AlertTriangle);
  });

  it("groups distinct notices and keeps a later error visible beside actual work", () => {
    const notices = ["info", "info", "warning", "error"].map((severity, index) => ({
      ...provider("provider_notice", "informational"),
      id: `notice-${index}`,
      summary: `Distinct provider message ${index}`,
      details: [{ label: "Severity", value: severity }],
    }));
    const result = completedActivitySummary([tool("bash"), ...notices]);
    expect(result.label).toBe("服务商报告错误, 执行了命令");
    expect(result.fullLabel).toBe(result.label);
    expect(result.label).not.toContain("Distinct provider message");
  });

  it("leads with a failed check and names model switches", () => {
    const route = { ...provider("model_identity"), eventType: "model.route.changed" };
    const passed = { ...provider("verification"), id: "check-1" };
    const failed = { ...provider("verification", "failed"), id: "check-2" };
    expect(completedActivitySummary([route, passed]).fullLabel).toBe("切换了模型, 运行了检查");
    expect(completedActivitySummary([route, passed, failed]).fullLabel).toBe("检查失败, 切换了模型, 运行了检查");
    const skipped = { ...provider("verification", "informational"), id: "check-3", details: [{ label: "Status", value: "not_run" }] };
    expect(completedActivitySummary([skipped]).fullLabel).toBe("未运行检查");
    const blocked = { ...skipped, summary: "pnpm test", details: [...skipped.details,
      { label: "Detail", value: "Test database unavailable" }] };
    expect(completedActivitySummary([blocked]).label).toBe("未运行检查：pnpm test — Test database unavailable");
  });
});

describe("completedActivitySummary governance", () => {
  const hook = (outcome: string, status: TaskChatProviderActivityItem["status"] = "completed"): TaskChatProviderActivityItem => ({
    ...provider("hook", status),
    id: `hook-${outcome}`,
    details: [
      { label: "Event", value: "preToolUse" },
      { label: "Outcome", value: outcome },
    ],
  });

  it("leads with a hook that blocked an action", () => {
    expect(completedActivitySummary([tool("Bash"), hook("passed"), hook("blocked")]).label)
      .toBe("PreToolUse 钩子已阻止工具调用, 执行了命令");
  });

  it("keeps routine hook passes out of a summary that has other work", () => {
    expect(completedActivitySummary([hook("passed"), tool("Bash"), hook("passed")]).label).toBe("执行了命令");
    expect(completedActivitySummary([hook("passed")]).label).toBe("PreToolUse 钩子已运行");
    expect(completedActivitySummary([hook("passed"), hook("context")]).label).toBe("运行了钩子");
  });
});
