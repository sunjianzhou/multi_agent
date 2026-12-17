import {
  AlertTriangle,
  BookOpen,
  Bot,
  CircleCheck,
  CircleDashed,
  CircleX,
  Box,
  Clock3,
  Database,
  FileCheck2,
  FilePenLine,
  FileText,
  Globe,
  Info,
  ListChecks,
  PackageCheck,
  Search,
  TerminalSquare,
  Users,
} from "lucide-react";
import type {
  TaskChatMaterializedResourceItem,
  TaskChatProtocolItem,
  TaskChatProviderActivityItem,
  TaskChatWorkspaceChangeItem,
  TaskChatWorkspaceFileItem,
} from "./task-chat-model";
import {
  humanizeToolName,
  isGenericToolName,
  retriedLabel,
  sentenceRowLabel,
  SUBJECT_FAMILIES,
  subjectRowLabel,
  toolActivityPresentation,
  type ToolIcon,
} from "./tool-taxonomy";
import { governancePresentation, type GovernanceTone } from "./governance-presentation";

export interface TaskChatActivityPresentation {
  icon: ToolIcon;
  runningLabel: string;
  completedLabel: string;
  failedLabel?: string;
  interruptedLabel?: string;
  detail?: string;
  /** Governance rows tint a stopped action and carry its reason as a note. */
  tone?: GovernanceTone;
  note?: string;
}

export function providerNoticeSeverity(item: TaskChatProviderActivityItem): "info" | "warning" | "error" {
  const severity = item.details.find((entry) => entry.label === "Severity")?.value;
  if (item.status === "failed" || severity === "error") return "error";
  return severity === "info" ? "info" : "warning";
}

function providerDetail(item: TaskChatProviderActivityItem, ...labels: string[]): string | undefined {
  return item.details.find((entry) => labels.includes(entry.label))?.value;
}

function meaningfulToolDetail(value: string | undefined): string | undefined {
  if (!value || isGenericToolName(value) || /^tool(?:\s+|_)call\b/i.test(value)) return undefined;
  return value;
}

/** Host and path without scheme or query, for one-line web activity. */
export function compactUrl(href: string): string {
  try {
    const url = new URL(href);
    const path = url.pathname === "/" ? "" : url.pathname.replace(/\/$/, "");
    return `${url.hostname.replace(/^www\./, "")}${path}`;
  } catch {
    return href;
  }
}

/** Whole-second duration such as "30s" or "2m 5s" from a millisecond detail. */
export function durationLabel(value: string | undefined): string | undefined {
  if (!value) return undefined;
  const ms = Number(value);
  if (!Number.isFinite(ms) || ms < 0) return undefined;
  const totalSeconds = Math.round(ms / 1000);
  if (totalSeconds < 60) return `${totalSeconds}s`;
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return seconds === 0 ? `${minutes}m` : `${minutes}m ${seconds}s`;
}

function modelRouteDetail(item: TaskChatProviderActivityItem): string | undefined {
  const from = providerDetail(item, "From Model") ?? providerDetail(item, "Requested Model");
  const to = providerDetail(item, "Effective Model");
  if (!to || to === "unknown") return undefined;
  const reason = providerDetail(item, "Reason");
  const route = from && from !== "unknown" && from !== to ? `${from} → ${to}` : to;
  return reason && reason !== "provider reroute" ? `${route} · ${reason}` : route;
}

export function providerActivityPresentation(item: TaskChatProviderActivityItem): TaskChatActivityPresentation {
  const detail = item.summary
    ?? providerDetail(item, "Query", "URL", "Target", "Name", "Reference", "Reason", "Summary");
  switch (item.family) {
    case "research": {
      const action = providerDetail(item, "Action")?.toLowerCase();
      const query = providerDetail(item, "Query");
      const url = providerDetail(item, "Url");
      if (action === "open_page") {
        return { icon: Globe, runningLabel: "正在打开网页", completedLabel: "已打开网页", failedLabel: "无法打开网页", interruptedLabel: "已停止打开网页", detail: url ? compactUrl(url) : detail };
      }
      if (action === "find_in_page") {
        const pattern = providerDetail(item, "Pattern");
        return { icon: Search, runningLabel: "正在搜索页面", completedLabel: "已搜索页面", failedLabel: "页面搜索失败", interruptedLabel: "页面搜索已停止", detail: [pattern ? `“${pattern}”` : undefined, url ? compactUrl(url) : undefined].filter(Boolean).join("，位于 ") || detail };
      }
      return { icon: Search, runningLabel: "正在搜索网页", completedLabel: "已搜索网页", failedLabel: "网络搜索失败", interruptedLabel: "网络搜索已停止", detail: query ? `“${query}”` : detail };
    }
    case "tool_execution": {
      const name = providerDetail(item, "Name");
      const target = providerDetail(item, "Target");
      const progress = providerDetail(item, "Progress");
      const tool = toolActivityPresentation({
        name,
        transport: providerDetail(item, "Transport"),
        namespace: providerDetail(item, "Namespace"),
        operation: providerDetail(item, "Operation"),
        target,
        progress,
      });
      const subject = meaningfulToolDetail(providerDetail(item, "Subject"));
      // The tool's own name repeated as its activity says nothing new.
      const describes = (value: string | undefined) =>
        value && !(name && humanizeToolName(value) === humanizeToolName(name)) ? value : undefined;
      const boundedActivity = describes(subject)
        ?? describes(meaningfulToolDetail(item.summary))
        ?? describes(meaningfulToolDetail(progress))
        ?? describes(meaningfulToolDetail(target));
      // People read what a tool did, never its technical name; another
      // server's tools still say where they came from.
      const source = tool.sourceLabel && tool.sourceLabel !== "Paperclip" ? tool.sourceLabel : undefined;
      // With a concrete subject the row reads like a settled one: "Read u1.txt",
      // "$ npm test" (TaskChatRunnerActivityGroup's tool rows).
      // Settled rows classify by the name alone (TaskChatRunnerActivityGroup).
      const settled = toolActivityPresentation({ name, target });
      if (settled.sentenceSubject && subject && boundedActivity === subject) {
        return {
          icon: settled.icon,
          runningLabel: sentenceRowLabel(settled.runningLabel),
          completedLabel: sentenceRowLabel(settled.completedLabel),
          failedLabel: sentenceRowLabel(settled.failedLabel),
          interruptedLabel: sentenceRowLabel(settled.interruptedLabel),
          detail: [subject, source].filter(Boolean).join(" · "),
        };
      }
      const concrete = Boolean(boundedActivity && (boundedActivity === subject || boundedActivity === meaningfulToolDetail(target)))
        && SUBJECT_FAMILIES.has(settled.family);
      if (concrete) {
        const terminal = settled.family === "terminal";
        return {
          icon: settled.icon,
          runningLabel: subjectRowLabel(settled.runningLabel, false),
          completedLabel: subjectRowLabel(settled.completedLabel, terminal),
          failedLabel: subjectRowLabel(settled.failedLabel, false),
          interruptedLabel: subjectRowLabel(settled.interruptedLabel, false),
          detail: [terminal ? `$ ${boundedActivity}` : boundedActivity, source].filter(Boolean).join(" · "),
        };
      }
      return {
        icon: tool.icon,
        runningLabel: tool.runningLabel,
        completedLabel: tool.completedLabel,
        failedLabel: tool.failedLabel,
        interruptedLabel: tool.interruptedLabel,
        detail: [boundedActivity, source].filter(Boolean).join(" · ") || undefined,
      };
    }
    case "plan_proposal":
      return { icon: FileText, runningLabel: "正在编写计划", completedLabel: "已提交计划", failedLabel: "提交计划失败", interruptedLabel: "提交计划已停止", detail };
    case "plan":
      return { icon: ListChecks, runningLabel: "正在更新计划", completedLabel: "已更新计划", failedLabel: "更新计划失败", interruptedLabel: "更新计划已停止", detail };
    case "delegation": {
      const action = providerDetail(item, "Action")?.toLowerCase();
      if (action === "message") return { icon: Users, runningLabel: "正在给子 Agent 发消息", completedLabel: "已给子 Agent 发消息", failedLabel: "子 Agent 消息发送失败", interruptedLabel: "子 Agent 消息发送已停止", detail };
      if (action === "resume") return { icon: Users, runningLabel: "正在恢复子 Agent", completedLabel: "已恢复子 Agent", failedLabel: "无法恢复子 Agent", interruptedLabel: "恢复子 Agent 已停止", detail };
      if (action === "close") return { icon: Users, runningLabel: "正在关闭子 Agent", completedLabel: "已关闭子 Agent", failedLabel: "无法关闭子 Agent", interruptedLabel: "关闭子 Agent 已停止", detail };
      if (action === "wait") return { icon: Users, runningLabel: "正在等待子 Agent", completedLabel: "已结束等待子 Agent", failedLabel: "等待子 Agent 失败", interruptedLabel: "已停止等待子 Agent", detail };
      return { icon: Users, runningLabel: "正在启动子 Agent", completedLabel: "已启动子 Agent", failedLabel: "启动子 Agent 失败", interruptedLabel: "启动子 Agent 已停止", detail };
    }
    case "model_identity":
      return item.eventType === "model.route.changed"
        ? { icon: Bot, runningLabel: "正在切换模型", completedLabel: "已切换模型", failedLabel: "切换模型失败", interruptedLabel: "切换模型已停止", detail: modelRouteDetail(item) ?? detail }
        : { icon: Bot, runningLabel: "正在验证模型", completedLabel: "已验证模型", failedLabel: "模型验证失败", interruptedLabel: "模型验证已停止", detail };
    case "context":
      return { icon: Database, runningLabel: "正在压缩上下文", completedLabel: "已压缩上下文", failedLabel: "上下文压缩失败", interruptedLabel: "上下文压缩已停止", detail };
    case "artifact": {
      const viewed = item.eventType === "artifact.viewed";
      return viewed
        ? { icon: Box, runningLabel: "正在查看产物", completedLabel: "已查看产物", failedLabel: "无法查看产物", interruptedLabel: "查看产物已停止", detail }
        : { icon: Box, runningLabel: "正在生成产物", completedLabel: "已生成产物", failedLabel: "生成产物失败", interruptedLabel: "生成产物已停止", detail };
    }
    case "review": {
      const state = providerDetail(item, "State")?.toLowerCase();
      return state === "exited"
        ? { icon: FileCheck2, runningLabel: "正在退出评审模式", completedLabel: "已退出评审模式", failedLabel: "无法退出评审模式", interruptedLabel: "评审模式切换已停止", detail }
        : { icon: FileCheck2, runningLabel: "正在进入评审模式", completedLabel: "已进入评审模式", failedLabel: "无法进入评审模式", interruptedLabel: "评审模式切换已停止", detail };
    }
    case "hook":
    case "safety": {
      const governance = governancePresentation(item)!;
      return {
        icon: governance.icon,
        runningLabel: governance.label,
        completedLabel: governance.label,
        failedLabel: governance.label,
        interruptedLabel: governance.label,
        detail: governance.detail,
        tone: governance.tone,
        note: governance.note,
      };
    }
    case "memory":
      return { icon: BookOpen, runningLabel: "正在检查记忆", completedLabel: "已引用记忆", failedLabel: "读取记忆失败", interruptedLabel: "读取记忆已停止", detail };
    case "terminal":
      return { icon: TerminalSquare, runningLabel: "正在发送终端输入", completedLabel: "已发送终端输入", failedLabel: "终端输入失败", interruptedLabel: "终端输入已停止", detail };
    case "wait": {
      const planned = durationLabel(providerDetail(item, "Planned Duration Ms"));
      const elapsed = durationLabel(providerDetail(item, "Elapsed Duration Ms"));
      return {
        icon: Clock3,
        runningLabel: planned ? `等待 ${planned}` : "等待中",
        completedLabel: elapsed ?? planned ? `已等待 ${elapsed ?? planned}` : "等待已结束",
        failedLabel: "等待失败",
        interruptedLabel: elapsed ? `等待 ${elapsed} 后停止` : "等待已停止",
      };
    }
    case "verification": {
      const status = providerDetail(item, "Status");
      return {
        icon: status === "passed" ? CircleCheck : status === "failed" ? CircleX : CircleDashed,
        runningLabel: "正在运行检查",
        completedLabel: status === "not_run" ? "未运行检查" : "检查已通过",
        failedLabel: "检查失败",
        interruptedLabel: "未运行检查",
        detail: item.summary,
      };
    }
    case "provider_notice":
      return { icon: providerNoticeSeverity(item) === "info" ? Info : AlertTriangle, runningLabel: "服务商通知", completedLabel: "服务商通知", failedLabel: "服务商错误", interruptedLabel: "服务商通知", detail };
  }
}

function workspaceChangePresentation(item: TaskChatWorkspaceChangeItem): TaskChatActivityPresentation {
  const count = item.totals.files || item.files.length;
  const detail = count > 0 ? `${count} 个文件` : undefined;
  return { icon: FilePenLine, runningLabel: "正在编辑文件", completedLabel: "已编辑文件", detail };
}

function workspaceFilePresentation(item: TaskChatWorkspaceFileItem): TaskChatActivityPresentation {
  return {
    icon: FileText,
    runningLabel: "正在引用文件",
    completedLabel: "已引用文件",
    detail: item.line == null ? item.path : `${item.path}:${item.line}`,
  };
}

function resourcePresentation(item: TaskChatMaterializedResourceItem): TaskChatActivityPresentation {
  return {
    icon: item.resourceKind === "document" ? FileText : PackageCheck,
    runningLabel: "正在保存资源",
    completedLabel: item.resourceKind === "document" ? "已添加文档" : "已添加交付物",
    detail: item.title,
  };
}

export function protocolActivityPresentation(item: TaskChatProtocolItem): TaskChatActivityPresentation | null {
  switch (item.surface) {
    case "provider_activity": return providerActivityPresentation(item);
    case "workspace_change": return workspaceChangePresentation(item);
    case "workspace_file": return workspaceFilePresentation(item);
    case "resource": return resourcePresentation(item);
    case "runtime_request":
    case "run_result":
    case "run_terminal":
      return null;
  }
}

export function protocolActivityIsRunning(item: TaskChatProtocolItem): boolean {
  if (item.surface === "provider_activity") return item.status === "running";
  if (item.surface === "workspace_change") return !item.complete;
  return false;
}

export function protocolActivityLabel(item: TaskChatProtocolItem, presentation: TaskChatActivityPresentation): string {
  if (item.surface !== "provider_activity") {
    return protocolActivityIsRunning(item) ? presentation.runningLabel : presentation.completedLabel;
  }
  if (item.status === "failed") {
    const failed = presentation.failedLabel ?? `${presentation.completedLabel} · 失败`;
    return item.retried ? retriedLabel(failed) : failed;
  }
  if (item.status === "interrupted") return presentation.interruptedLabel ?? `${presentation.completedLabel} · 已中断`;
  return item.status === "running" ? presentation.runningLabel : presentation.completedLabel;
}
