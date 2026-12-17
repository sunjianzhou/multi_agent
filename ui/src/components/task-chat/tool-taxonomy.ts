/**
 * Provider-neutral tool vocabulary shared by live status, transcript rows,
 * and canonical provider activity. Exact semantic tools get purpose-specific
 * copy; ACP kinds and normalized name prefixes cover future adapters.
 */
import {
  BookOpen,
  Brain,
  ChevronsLeftRightEllipsis,
  CircleHelp,
  Clock3,
  FilePenLine,
  Image,
  ListChecks,
  MessageSquareReply,
  Network,
  Search,
  SearchCode,
  ShieldCheck,
  Terminal,
  Wrench,
} from "lucide-react";
import type { ComponentType, SVGProps } from "react";
import { McpIcon } from "./McpIcon";

/** Lucide icons and hand-rolled SVGs (the MCP logo) share this shape. */
export type ToolIcon = ComponentType<SVGProps<SVGSVGElement>>;

export type ToolFamily =
  | "terminal"
  | "grep"
  | "search"
  | "read"
  | "edit"
  | "web"
  | "plan"
  | "question"
  | "agent"
  | "safety"
  | "image"
  | "wait"
  | "mcp"
  | "other";

export interface ToolTaxonomyEntry {
  family: ToolFamily;
  icon: ToolIcon;
  /** Progressive verb for the status pill, without the trailing ellipsis. */
  verbLabel: string;
}

export type ToolClassificationConfidence = "exact" | "kind" | "inferred" | "fallback" | "unnamed";

export interface ToolActivityPresentationInput {
  name?: string | null;
  transport?: string | null;
  namespace?: string | null;
  /** ACP kind or canonical operation. */
  operation?: string | null;
  target?: string | null;
  progress?: string | null;
}

export interface ToolSummaryGroup {
  key: string;
  singular: string;
  plural: string;
}

export interface ToolActivityPresentation {
  icon: ToolIcon;
  family: ToolFamily;
  runningLabel: string;
  completedLabel: string;
  failedLabel: string;
  interruptedLabel: string;
  displayName: string;
  sourceLabel?: string;
  technicalName?: string;
  confidence: ToolClassificationConfidence;
  summaryGroup: ToolSummaryGroup;
  sentenceSubject?: boolean;
}

/** Families whose rows read as "<verb> <subject>", for example "Read README.md". */
export const SUBJECT_FAMILIES: ReadonlySet<ToolFamily> = new Set(["terminal", "read", "edit", "grep", "search", "web"]);

/**
 * The label of a row that shows a concrete subject, for live and settled rows
 * alike: only the verb and any outcome ("Read · failed" beside "u1.txt"), or
 * nothing for a settled command, whose "$ " subject says it ran.
 */
export function subjectRowLabel(label: string, settledCommand: boolean): string {
  if (settledCommand) return "";
  const [action, marker] = label.split(" · ");
  return `${action!.split(" ")[0]}${marker ? ` · ${marker}` : ""}`;
}

export function sentenceRowLabel(label: string): string {
  return label.includes(" · ") ? label : "";
}

/** "Read · failed" → "Read · retried", for a failure a later call of the same tool recovered. */
export function retriedLabel(failedLabel: string): string {
  return failedLabel.replace(/ · 失败$/, " · 已重试");
}

/** ACPX's placeholder title must never displace real lifecycle identity. */
const GENERIC_TOOL_NAMES = new Set(["tool", "tool call", "tool_call", "acp_tool"]);

export function isGenericToolName(name: string | undefined | null): boolean {
  const raw = (name ?? "")
    .trim()
    .toLowerCase()
    .replace(/\s*\((?:pending|in[_ -]?progress|completed|failed|cancelled|canceled)\)$/, "");
  return !raw || GENERIC_TOOL_NAMES.has(raw);
}

interface McpIdentity {
  namespace: string;
  name: string;
}

export function mcpToolIdentity(name: string): McpIdentity | null {
  const doubleUnderscore = name.match(/^mcp__(.+?)__(.+)$/i);
  if (doubleUnderscore) return { namespace: doubleUnderscore[1], name: doubleUnderscore[2] };
  const dotted = name.match(/^mcp\.([^.]+)\.(.+)$/i);
  return dotted ? { namespace: dotted[1], name: dotted[2] } : null;
}

function identifierWords(value: string): string[] {
  return value
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .replace(/([A-Z]+)([A-Z][a-z])/g, "$1 $2")
    .replace(/[^A-Za-z0-9]+/g, " ")
    .trim()
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean);
}

function sentenceCase(words: readonly string[]): string {
  if (words.length === 0) return "";
  const text = words.map((word) => {
    if (["api", "id", "lsp", "mcp", "pr", "url"].includes(word)) return word.toUpperCase();
    return word;
  }).join(" ");
  return text.charAt(0).toUpperCase() + text.slice(1);
}

export function humanizeToolName(name: string | undefined | null): string {
  const raw = (name ?? "").trim();
  if (isGenericToolName(raw)) return "未命名工具";
  const mcp = mcpToolIdentity(raw);
  return sentenceCase(identifierWords(mcp?.name ?? raw));
}

/** Humanized MCP tool segment for both mcp__server__tool and mcp.server.tool. */
export function mcpToolSegment(name: string): string | null {
  const identity = mcpToolIdentity(name);
  return identity ? humanizeToolName(identity.name) : null;
}

type Action =
  | "read" | "list" | "search" | "fetch" | "open" | "update" | "create"
  | "delete" | "move" | "run" | "request" | "post" | "start" | "stop"
  | "wait" | "finish" | "block" | "think" | "switch" | "other";

interface ExactAction {
  action: Action;
  running?: string;
  completed?: string;
  group?: ToolSummaryGroup;
  family?: ToolFamily;
  sentence?: boolean;
}

const group =(key: string, singular: string, plural: string): ToolSummaryGroup => ({ key, singular, plural });

const EXACT_ACTIONS: Record<string, ExactAction> = {
  bash: { action: "run" },
  terminal: { action: "run" },
  shell: { action: "run" },
  command: { action: "run" },
  run: { action: "run" },
  execute: { action: "run" },
  exec_command: { action: "run" },
  apply_patch: { action: "update", running: "正在应用补丁", completed: "已应用补丁" },
  read: { action: "read", running: "正在读取文件", completed: "已读取文件" },
  write: { action: "update", running: "正在写入文件", completed: "已写入文件" },
  edit: { action: "update", running: "正在编辑文件", completed: "已编辑文件" },
  notebook_read: { action: "read", running: "正在读取笔记本", completed: "已读取笔记本" },
  notebook_edit: { action: "update", running: "正在编辑笔记本", completed: "已编辑笔记本" },
  glob: { action: "search", running: "正在搜索文件", completed: "已搜索文件" },
  grep: { action: "search", running: "正在搜索文件内容", completed: "已搜索文件内容", family: "grep" },
  tool_search: { action: "search", running: "正在搜索可用工具", completed: "已搜索可用工具", group: group("tool_search", "tool search", "tool searches") },
  web_search: { action: "search", running: "正在搜索网页", completed: "已搜索网页", family: "web" },
  web_fetch: { action: "fetch", running: "正在获取网页", completed: "已获取网页", family: "web" },
  todo_write: { action: "update", running: "正在更新任务列表", completed: "已更新任务列表", family: "plan", group: group("task_operation", "task operation", "task operations") },
  task_create: { action: "create", running: "正在创建任务", completed: "已创建任务", family: "plan", group: group("task_operation", "task operation", "task operations") },
  task_update: { action: "update", running: "正在更新任务", completed: "已更新任务", family: "plan", group: group("task_operation", "task operation", "task operations") },
  task_list: { action: "list", running: "正在列出任务", completed: "已列出任务", family: "plan", group: group("task_operation", "task operation", "task operations") },
  task_get: { action: "read", running: "正在读取任务", completed: "已读取任务", family: "plan", group: group("task_operation", "task operation", "task operations") },
  enter_plan_mode: { action: "switch", running: "正在进入计划模式", completed: "已进入计划模式", family: "plan" },
  exit_plan_mode: { action: "switch", running: "正在退出计划模式", completed: "已退出计划模式", family: "plan" },
  skill: { action: "read", running: "正在加载技能", completed: "已加载技能" },
  ask_user_question: { action: "request", running: "正在请求输入", completed: "已请求输入", family: "question" },
  request_human_input: { action: "request", running: "正在请求输入", completed: "已请求输入", family: "question", group: group("task_operation", "task operation", "task operations") },
  agent: { action: "start", running: "正在启动子 Agent", completed: "已启动子 Agent", family: "agent" },
  task: { action: "start", running: "正在启动子 Agent", completed: "已启动子 Agent", family: "agent" },
  task_output: { action: "read", running: "正在查看子 Agent 进度", completed: "已查看子 Agent 进度", family: "agent" },
  task_stop: { action: "stop", running: "正在停止子 Agent", completed: "已停止子 Agent", family: "agent" },
  send_message: { action: "post", running: "正在给子 Agent 发消息", completed: "已给子 Agent 发消息", family: "agent" },
  spawn_agent: { action: "start", running: "正在启动子 Agent", completed: "已启动子 Agent", family: "agent" },
  wait_agent: { action: "wait", running: "正在查看子 Agent 进度", completed: "已查看子 Agent 进度", family: "agent" },
  wait_threads: { action: "wait", running: "正在查看任务进度", completed: "已查看任务进度", family: "agent" },
  interrupt_agent: { action: "stop", running: "正在中断子 Agent", completed: "已中断子 Agent", family: "agent" },
  report_findings: { action: "post", running: "正在报告发现", completed: "已报告发现", family: "safety" },
  guardian_review: { action: "think", running: "正在审查安全性", completed: "已审查安全性", family: "safety" },
  lsp: { action: "read", running: "正在检查代码智能", completed: "已检查代码智能" },
  compact_conversation: { action: "think", running: "正在压缩上下文", completed: "已压缩上下文" },
  image_generation: { action: "create", running: "正在生成图片", completed: "已生成图片", family: "image" },
  view_image: { action: "read", running: "正在查看图片", completed: "已查看图片", family: "image" },
  multi_tool_use_parallel: { action: "run", running: "正在并行运行工具", completed: "已并行运行工具" },
  get_task_context: { action: "read", running: "正在读取任务上下文", completed: "已读取任务上下文" },
  get_task_history: { action: "read", running: "正在读取任务历史", completed: "已读取任务历史" },
  list_documents: { action: "list", running: "正在列出文档", completed: "已列出文档" },
  read_document: { action: "read", running: "正在读取文档", completed: "已读取文档" },
  list_document_revisions: { action: "list", running: "正在列出文档版本", completed: "已列出文档版本" },
  report_progress: { action: "post", running: "正在报告进度", completed: "已报告进度" },
  answer_status_question: { action: "post", running: "正在回答状态问题", completed: "已回答状态问题" },
  write_document: { action: "update", running: "正在写入文档", completed: "已写入文档" },
  // With the file as its subject the row reads "Attached u1.txt".
  register_deliverable: { action: "create", running: "正在附加文件", completed: "已附加文件" },
  // Antigravity's swarm progress lines; the subject is the whole plain sentence.
  swarm_update: { action: "other", running: "Swarm", completed: "Swarm", family: "agent", sentence: true, group: group("swarm_update", "swarm update", "swarm updates") },
  finish_task: { action: "finish", running: "正在报告完成", completed: "已报告完成" },
  paperclip_finish: { action: "finish", running: "正在报告完成", completed: "已报告完成" },
  block_task: { action: "block", running: "正在报告阻塞", completed: "已报告阻塞" },
  paperclip_block: { action: "block", running: "正在报告阻塞", completed: "已报告阻塞" },
  request_review: { action: "request", running: "正在请求评审", completed: "已请求评审" },
  list_agents: { action: "list", running: "正在列出 Agent", completed: "已列出 Agent" },
  get_agent: { action: "read", running: "正在读取 Agent 详情", completed: "已读取 Agent 详情" },
  search_tasks: { action: "search", running: "正在搜索任务", completed: "已搜索任务" },
  list_approvals: { action: "list", running: "正在列出审批", completed: "已列出审批" },
  get_approval: { action: "read", running: "正在读取审批", completed: "已读取审批" },
  get_approval_context: { action: "read", running: "正在读取审批上下文", completed: "已读取审批上下文" },
  get_workspace_runtime: { action: "read", running: "正在读取工作区状态", completed: "已读取工作区状态" },
  control_workspace_service: { action: "run", running: "正在控制工作区服务", completed: "已控制工作区服务" },
  set_dependencies: { action: "update", running: "正在更新任务依赖", completed: "已更新任务依赖" },
  set_task_title: { action: "update", running: "正在命名任务", completed: "已命名任务" },
  create_task: { action: "create", running: "正在创建任务", completed: "已创建任务" },
  request_approval: { action: "request", running: "正在请求审批", completed: "已请求审批" },
  decide_approval: { action: "update", running: "正在处理审批", completed: "已处理审批" },
  comment_on_approval: { action: "post", running: "正在评论审批", completed: "已评论审批" },
  schedule_wake: { action: "create", running: "正在安排唤醒", completed: "已安排唤醒", family: "wait" },
  generic_api_request: { action: "request", running: "正在调用 Paperclip API", completed: "已调用 Paperclip API" },
};

const ACTION_PREFIXES: Record<Action, readonly string[]> = {
  read: ["get", "read", "inspect", "view"],
  list: ["list", "glob"],
  search: ["find", "search", "grep", "query", "lookup"],
  fetch: ["fetch", "browse"],
  open: ["open"],
  update: ["write", "edit", "update", "set", "patch", "upsert", "sync"],
  create: ["create", "add", "register", "upload"],
  delete: ["delete", "remove"],
  move: ["move", "rename"],
  run: ["run", "execute", "bash", "shell", "command"],
  request: ["request", "ask", "prompt"],
  post: ["send", "message", "comment", "report", "answer"],
  start: ["start", "spawn", "delegate"],
  stop: ["stop", "cancel", "interrupt"],
  wait: ["wait", "sleep", "poll"],
  finish: ["finish", "complete"],
  block: ["block"],
  think: ["think", "reason", "compact", "review"],
  switch: ["switch", "enter", "exit"],
  other: [],
};

const OPERATION_ACTIONS: Record<string, Action> = {
  read: "read",
  edit: "update",
  delete: "delete",
  move: "move",
  search: "search",
  list: "list",
  execute: "run",
  think: "think",
  fetch: "fetch",
  switch_mode: "switch",
};

function normalizedKey(name: string): string {
  return identifierWords(name).join("_");
}

function inferredAction(words: readonly string[]): Action | null {
  const first = words[0];
  if (!first) return null;
  for (const [action, prefixes] of Object.entries(ACTION_PREFIXES) as Array<[Action, readonly string[]]>) {
    if (prefixes.includes(first)) return action;
  }
  return null;
}

function actionFamily(action: Action): ToolFamily {
  if (action === "run") return "terminal";
  if (action === "read" || action === "list") return "read";
  if (action === "search") return "search";
  if (action === "fetch" || action === "open") return "web";
  if (["update", "create", "delete", "move"].includes(action)) return "edit";
  if (action === "request") return "question";
  if (action === "start" || action === "stop") return "agent";
  if (action === "wait") return "wait";
  return "other";
}

const FAMILY_ICONS: Record<ToolFamily, ToolIcon> = {
  terminal: Terminal,
  grep: SearchCode,
  search: Search,
  read: BookOpen,
  edit: FilePenLine,
  web: ChevronsLeftRightEllipsis,
  plan: ListChecks,
  question: CircleHelp,
  agent: Network,
  safety: ShieldCheck,
  image: Image,
  wait: Clock3,
  mcp: McpIcon,
  other: Wrench,
};

function actionCopy(action: Action, object: string | undefined): { running: string; completed: string } {
  const suffix = object ? ` ${object}` : "";
  switch (action) {
    case "read": return { running: `正在读取${suffix || "数据"}`, completed: `已读取${suffix || "数据"}` };
    case "list": return { running: `正在列出${suffix || "项目"}`, completed: `已列出${suffix || "项目"}` };
    case "search": return { running: `正在搜索${suffix}`, completed: `已搜索${suffix}` };
    case "fetch": return { running: `正在获取${suffix || "数据"}`, completed: `已获取${suffix || "数据"}` };
    case "open": return { running: `正在打开${suffix || "项目"}`, completed: `已打开${suffix || "项目"}` };
    case "update": return { running: `正在更新${suffix || "数据"}`, completed: `已更新${suffix || "数据"}` };
    case "create": return { running: `正在创建${suffix || "项目"}`, completed: `已创建${suffix || "项目"}` };
    case "delete": return { running: `正在删除${suffix || "项目"}`, completed: `已删除${suffix || "项目"}` };
    case "move": return { running: `正在移动${suffix || "项目"}`, completed: `已移动${suffix || "项目"}` };
    case "run": return { running: "正在运行命令", completed: "已运行命令" };
    case "request": return { running: `正在请求${suffix || "输入"}`, completed: `已请求${suffix || "输入"}` };
    case "post": return { running: `正在发布${suffix || "更新"}`, completed: `已发布${suffix || "更新"}` };
    case "start": return { running: `正在启动${suffix || "操作"}`, completed: `已启动${suffix || "操作"}` };
    case "stop": return { running: `正在停止${suffix || "操作"}`, completed: `已停止${suffix || "操作"}` };
    case "wait": return { running: "等待中", completed: "等待已结束" };
    case "finish": return { running: "正在报告完成", completed: "已报告完成" };
    case "block": return { running: "正在报告阻塞", completed: "已报告阻塞" };
    case "think": return { running: "思考中", completed: "思考完成" };
    case "switch": return { running: `正在切换${suffix || "模式"}`, completed: `已切换${suffix || "模式"}` };
    case "other": return { running: "运行中", completed: "已运行" };
  }
}
function defaultSummaryGroup(action: Action): ToolSummaryGroup {
  switch (action) {
    case "run": return group("command", "command", "commands");
    case "read":
    case "list": return group("read", "read", "reads");
    case "search": return group("search", "search", "searches");
    case "update":
    case "create":
    case "delete":
    case "move": return group("file_change", "file change", "file changes");
    case "start":
    case "stop": return group("delegation", "delegation", "delegations");
    case "wait": return group("wait", "wait", "waits");
    default: return group("tool_action", "tool action", "tool actions");
  }
}

function paperclipSummaryGroup(action: Action): ToolSummaryGroup {
  if (action === "read" || action === "list") return group("paperclip_read", "Paperclip read", "Paperclip reads");
  return group("task_operation", "task operation", "task operations");
}

/**
 * Resolve one tool into status-specific copy and iconography. Precedence is:
 * exact aliases, canonical ACP operation/kind, normalized verb, then a named
 * fallback. MCP remains visible as the source icon without losing semantics.
 */
export function toolActivityPresentation(input: ToolActivityPresentationInput): ToolActivityPresentation {
  const rawName = (input.name ?? "").trim();
  const parsedMcp = mcpToolIdentity(rawName);
  const namespace = (input.namespace ?? parsedMcp?.namespace ?? "").trim();
  // The name itself is authoritative for historical ACPX records that were
  // persisted as builtin before MCP transport normalization existed.
  const transport = (parsedMcp ? "mcp" : input.transport ?? "builtin").toLowerCase();
  const semanticName = (parsedMcp?.name ?? rawName).trim();
  const words = identifierWords(semanticName);
  const key = normalizedKey(semanticName);
  const exact = EXACT_ACTIONS[key];
  const operationAction = OPERATION_ACTIONS[(input.operation ?? "").trim().toLowerCase()];
  const inferred = inferredAction(words);
  const action = exact?.action ?? operationAction ?? inferred ?? "other";
  const confidence: ToolClassificationConfidence = exact
    ? "exact"
    : operationAction
      ? "kind"
      : inferred
        ? "inferred"
        : isGenericToolName(semanticName)
          ? "unnamed"
          : "fallback";
  const displayName = isGenericToolName(semanticName) ? "未命名工具" : humanizeToolName(semanticName);
  const identifierLikeName = /^[A-Za-z][A-Za-z0-9_.:-]*$/.test(semanticName);
  const objectWords = inferred && identifierLikeName && words.length > 1 ? words.slice(1) : [];
  const object = objectWords.length ? sentenceCase(objectWords).replace(/^./, (letter) => letter.toLowerCase()) : undefined;
  const copy = exact?.running && exact.completed
    ? { running: exact.running, completed: exact.completed }
    : action === "other"
      ? isGenericToolName(semanticName)
        ? { running: "正在运行未命名工具", completed: "已运行未命名工具" }
        : { running: `正在运行 ${displayName}`, completed: `已运行 ${displayName}` }
      : actionCopy(action, exact ? undefined : object);
  const semanticFamily = exact?.family ?? actionFamily(action);
  const family = transport === "mcp" ? "mcp" : semanticFamily;
  const sourceLabel = namespace
    ? humanizeToolName(namespace)
    : transport === "mcp"
      ? "MCP"
      : undefined;
  const summaryGroup = namespace.toLowerCase() === "paperclip"
    ? paperclipSummaryGroup(action)
    : exact?.group ?? defaultSummaryGroup(action);

  return {
    icon: FAMILY_ICONS[family],
    family,
    runningLabel: copy.running,
    completedLabel: copy.completed,
    failedLabel: `${copy.completed} · 失败`,
    interruptedLabel: `${copy.running} · 已停止`,
    displayName,
    sourceLabel,
    technicalName: rawName || undefined,
    confidence,
    summaryGroup,
    ...(exact?.sentence ? { sentenceSubject: true } : {}),
  };
}

/** Compact compatibility mapping used by legacy tool rows and live pills. */
export function toolTaxonomy(name: string | undefined | null): ToolTaxonomyEntry {
  const presentation = toolActivityPresentation({ name });
  return {
    family: presentation.family,
    icon: presentation.icon,
    verbLabel: presentation.runningLabel,
  };
}

/** Icons for tool-free informative statuses. */
export function statusLabelIcon(label: string | undefined | null): ToolIcon | null {
  const raw = (label ?? "").trim().toLowerCase();
  if (raw === "thinking" || raw === "思考中" || raw === "思考") return Brain;
  if (raw === "responding" || raw.startsWith("responding (") || raw === "回复中" || raw.startsWith("回复中（")) return MessageSquareReply;
  return null;
}
