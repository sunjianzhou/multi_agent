import { Brain, CirclePause, Gauge, Layers3 } from "lucide-react";
import type { TaskChatActivityPhaseItem } from "./task-chat-model";
import {
  toolActivityPresentation,
  type ToolFamily,
  type ToolIcon,
} from "./tool-taxonomy";
import { protocolActivityPresentation, providerNoticeSeverity } from "./task-chat-activity-presentation";

type Activity = TaskChatActivityPhaseItem["items"][number];
const labels: Record<ToolFamily, string> = {
  terminal: "执行了命令",
  grep: "搜索了文件",
  search: "搜索了文件",
  read: "读取了文件",
  edit: "编辑了文件",
  web: "搜索了网页",
  plan: "处理了计划",
  question: "请求了输入",
  agent: "与子 Agent 协作",
  safety: "审查了安全性",
  image: "处理了图片",
  wait: "等待过",
  mcp: "使用了已连接的工具",
  other: "使用了工具",
};

/** Describe observed activities, never infer success from a finished group. */
export function completedActivitySummary(items: Activity[]) {
  const categories = new Map<
    string,
    { label: string; icon: ToolIcon; order: number }
  >();
  const add = (label: string, icon: ToolIcon, order = 0) => {
    const existing = categories.get(label);
    if (!existing || order < existing.order)
      categories.set(label, { label, icon, order });
  };
  const tools: Array<{
    family: ToolFamily;
    icon: ToolIcon;
    completed: boolean;
    order: number;
  }> = [];
  const quietGovernance: Array<{ label: string; single: string; icon: ToolIcon; order: number }> = [];
  const notices: Array<{
    summary: string | undefined;
    severity: "info" | "warning" | "error";
    icon: ToolIcon;
    order: number;
  }> = [];
  for (const [order, item] of items.entries()) {
    if (item.kind === "tool") {
      const p = toolActivityPresentation({
        name: item.rawName ?? item.name,
        target: item.target,
      });
      tools.push({ ...p, order, completed: item.status === "completed" });
    } else if (item.kind === "protocol") {
      if (
        item.surface === "provider_activity" &&
        item.family === "tool_execution"
      ) {
        const value = (label: string) =>
          item.details.find((d) => d.label === label)?.value;
        const p = toolActivityPresentation({
          name: value("Name"),
          operation: value("Operation"),
          transport: value("Transport"),
          namespace: value("Namespace"),
          target: value("Target"),
        });
        tools.push({ ...p, order, completed: item.status === "completed" });
      } else {
        const p = protocolActivityPresentation(item);
        if (!p) continue;
        if (item.surface === "provider_activity" && item.family === "provider_notice") {
          // Reuse only the normalized notice text already available in the row.
          const summary = item.summary?.trim()
            || item.details.find((entry) => entry.label === "Summary")?.value.trim();
          notices.push({ summary, severity: providerNoticeSeverity(item), icon: p.icon, order });
          continue;
        }
        if (item.surface === "provider_activity" && (item.family === "hook" || item.family === "safety")) {
          // A hook or reviewer that stopped an action is the headline of the
          // group; routine passes only describe a group with nothing else.
          if (p.tone === "blocked" || p.tone === "failed") add(p.completedLabel, p.icon, -1);
          else quietGovernance.push({ label: item.family === "hook" ? "运行了钩子" : "自动评审了操作", single: p.completedLabel, icon: p.icon, order });
          continue;
        }
        if (item.surface === "provider_activity" && item.family === "verification") {
          // A failed check stays visible even when the compact label truncates.
          if (item.status === "failed") add("检查失败", p.icon, -1);
          else if (item.details.find((entry) => entry.label === "Status")?.value === "not_run") {
            const check = item.summary?.trim();
            const named = check && !/^verification-\d+$/.test(check);
            const label = named ? `未运行检查：${check}` : "未运行检查";
            const detail = item.details.find(entry => entry.label === "Detail")?.value.trim();
            const reason = item.details.find(entry => entry.label === "Reason Code")?.value;
            const why = detail || (reason && reason !== "other" ? reason.replaceAll("_", " ") : null);
            add(why ? `${label} — ${why}` : label, p.icon, order);
          } else add("运行了检查", p.icon, order);
          continue;
        }
        if (item.surface === "provider_activity" && item.eventType === "model.route.changed") {
          add("切换了模型", p.icon, order);
          continue;
        }
        const family =
          item.surface === "provider_activity" ? item.family : item.surface;
        const label =
          (
            {
              research: "搜索了网页",
              plan: "处理了计划",
              delegation: "与子 Agent 协作",
              artifact: "处理了产物",
              context: "管理了上下文",
              memory: "检查了记忆",
              model_identity: "检查了模型设置",
              review: "在评审模式下工作",
              hook: "运行了钩子",
              safety: "审查了安全性",
              terminal: "执行了命令",
              wait: "等待过",
              verification: "运行了检查",
              workspace_change: "处理了文件",
              workspace_file: "引用了文件",
              resource: "添加了资源",
            } as Record<string, string>
          )[family] ?? "使用了工具";
        add(label, p.icon, order);
      }
    }
  }
  if (notices.length) {
    const strongest = notices.find((notice) => notice.severity === "error")
      ?? notices.find((notice) => notice.severity === "warning")
      ?? notices[0]!;
    const label = notices.length === 1
      ? strongest.summary || "收到服务商更新"
      : strongest.severity === "error"
        ? "服务商报告错误"
        : strongest.severity === "warning"
          ? "服务商报告警告"
          : "收到服务商更新";
    // One notice category leaves room for actual work. Keep warnings and errors
    // visible when the compact label truncates other activity categories.
    add(label, strongest.icon, strongest.severity === "info" ? notices[0]!.order : -1);
  }
  const completedFamilies = new Set(
    tools.filter((tool) => tool.completed).map((tool) => tool.family),
  );
  // Merge repeated families and retries. Terminal is an action, not an exit-status claim.
  for (const tool of tools) {
    const succeeded = completedFamilies.has(tool.family);
    const label =
      tool.family === "read" && !succeeded
        ? "检查了文件"
        : tool.family === "edit" && !succeeded
          ? "处理了文件"
          : labels[tool.family];
    add(label, tool.icon, tool.order);
  }
  if (!categories.size) {
    // One quiet hook or review names itself; several share a category label.
    if (quietGovernance.length === 1) add(quietGovernance[0]!.single, quietGovernance[0]!.icon, quietGovernance[0]!.order);
    else for (const quiet of quietGovernance) add(quiet.label, quiet.icon, quiet.order);
  }
  if (!categories.size) {
    if (items.some((item) => item.kind === "thinking"))
      add("思考了任务", Brain);
    else if (items.some((item) => item.kind === "marker"))
      add("活动已停止", CirclePause);
    else add("记录了用量", Gauge);
  }
  const values = [...categories.values()].sort((a, b) => a.order - b.order);
  const join = (parts: string[]) =>
    parts
      .map((p, i) => (i ? p.charAt(0).toLowerCase() + p.slice(1) : p))
      .join(", ");
  const fullLabel = join(values.map((v) => v.label));
  return {
    label:
      values.length > 3
        ? `${join(values.slice(0, 2).map((v) => v.label))} 等`
        : fullLabel,
    fullLabel,
    icon: values.length === 1 ? values[0].icon : Layers3,
  };
}
