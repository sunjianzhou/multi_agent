import { describe, expect, it } from "vitest";
import {
  BookOpen,
  Brain,
  ChevronsLeftRightEllipsis,
  CircleHelp,
  FilePenLine,
  MessageSquareReply,
  Network,
  Search,
  SearchCode,
  Terminal,
  Wrench,
} from "lucide-react";
import { McpIcon } from "./McpIcon";
import {
  humanizeToolName,
  isGenericToolName,
  mcpToolIdentity,
  mcpToolSegment,
  statusLabelIcon,
  toolActivityPresentation,
  toolTaxonomy,
} from "./tool-taxonomy";

describe("tool activity vocabulary", () => {
  it("maps Claude, Codex, and Pi built-ins to action-specific copy and icons", () => {
    expect(toolTaxonomy("Bash")).toEqual({ family: "terminal", icon: Terminal, verbLabel: "正在运行命令" });
    expect(toolTaxonomy("exec_command")).toEqual({ family: "terminal", icon: Terminal, verbLabel: "正在运行命令" });
    expect(toolTaxonomy("Grep")).toEqual({ family: "grep", icon: SearchCode, verbLabel: "正在搜索文件内容" });
    expect(toolTaxonomy("Glob")).toEqual({ family: "search", icon: Search, verbLabel: "正在搜索文件" });
    expect(toolTaxonomy("Read")).toEqual({ family: "read", icon: BookOpen, verbLabel: "正在读取文件" });
    expect(toolTaxonomy("NotebookEdit")).toEqual({ family: "edit", icon: FilePenLine, verbLabel: "正在编辑笔记本" });
    expect(toolTaxonomy("WebFetch")).toEqual({ family: "web", icon: ChevronsLeftRightEllipsis, verbLabel: "正在获取网页" });
    expect(toolTaxonomy("Agent")).toEqual({ family: "agent", icon: Network, verbLabel: "正在启动子 Agent" });
    expect(toolTaxonomy("AskUserQuestion")).toEqual({ family: "question", icon: CircleHelp, verbLabel: "正在请求输入" });
  });

  it("normalizes camel, Pascal, snake, kebab, dotted, and both MCP formats", () => {
    for (const name of ["searchIssues", "SearchIssues", "search_issues", "search-issues", "search.issues"]) {
      expect(toolActivityPresentation({ name }).runningLabel).toBe("正在搜索 issues");
    }
    expect(mcpToolIdentity("mcp__linear-server__search_issues")).toEqual({ namespace: "linear-server", name: "search_issues" });
    expect(mcpToolIdentity("mcp.linear-server.search_issues")).toEqual({ namespace: "linear-server", name: "search_issues" });
    expect(mcpToolSegment("mcp__linear-server__search_issues")).toBe("Search issues");
    expect(mcpToolSegment("mcp.linear-server.search_issues")).toBe("Search issues");
    const mcp = toolActivityPresentation({ name: "mcp.paperclip.search_tasks" });
    expect(mcp).toMatchObject({
      family: "mcp",
      icon: McpIcon,
      runningLabel: "正在搜索任务",
      completedLabel: "已搜索任务",
      sourceLabel: "Paperclip",
      confidence: "exact",
    });
  });

  it("covers every ACP kind before falling back to a future extension name", () => {
    const expected: Record<string, string> = {
      read: "正在读取数据",
      edit: "正在更新数据",
      delete: "正在删除项目",
      move: "正在移动项目",
      search: "正在搜索",
      execute: "正在运行命令",
      think: "思考中",
      fetch: "正在获取数据",
      switch_mode: "正在切换模式",
      other: "正在运行 Custom extension",
    };
    for (const [operation, runningLabel] of Object.entries(expected)) {
      expect(toolActivityPresentation({ name: "custom_extension", operation }).runningLabel).toBe(runningLabel);
    }
    expect(toolActivityPresentation({ name: "Read file '/tmp/private.json'", operation: "read" }).runningLabel).toBe("正在读取数据");
  });

  it("covers every normalized verb-prefix family", () => {
    const cases: Array<[string, string]> = [
      ["get_record", "正在读取 record"], ["list_records", "正在列出 records"],
      ["lookup_record", "正在搜索 record"], ["fetch_record", "正在获取 record"],
      ["open_record", "正在打开 record"], ["patch_record", "正在更新 record"],
      ["register_record", "正在创建 record"], ["remove_record", "正在删除 record"],
      ["rename_record", "正在移动 record"], ["execute_record", "正在运行命令"],
      ["prompt_user", "正在请求 user"], ["comment_record", "正在发布 record"],
      ["delegate_record", "正在启动 record"], ["interrupt_record", "正在停止 record"],
      ["poll_record", "等待中"], ["complete_record", "正在报告完成"],
      ["block_record", "正在报告阻塞"],
    ];
    for (const [name, runningLabel] of cases) {
      expect(toolActivityPresentation({ name }).runningLabel).toBe(runningLabel);
    }
  });

  it("gives anticipated provider tools and Paperclip operations purpose-specific labels", () => {
    const anticipated = [
      "ToolSearch", "NotebookRead", "NotebookEdit", "TaskOutput", "TaskStop", "SendMessage",
      "EnterPlanMode", "ExitPlanMode", "LSP", "TodoWrite", "ReportFindings", "Skill",
      "view_image", "Image generation", "Compact conversation", "Guardian Review",
      "apply_patch", "multi_tool_use.parallel", "wait_agent", "interrupt_agent",
    ];
    const paperclip = [
      "get_task_context", "get_task_history", "list_documents", "read_document", "list_document_revisions",
      "report_progress", "answer_status_question", "write_document", "request_human_input",
      "register_deliverable", "finish_task", "paperclip_finish", "block_task", "paperclip_block",
      "request_review", "list_agents", "get_agent", "search_tasks", "list_approvals", "get_approval",
      "get_approval_context", "get_workspace_runtime", "control_workspace_service", "set_dependencies",
      "create_task", "request_approval", "decide_approval", "comment_on_approval", "schedule_wake",
      "generic_api_request",
    ];
    for (const name of [...anticipated, ...paperclip]) {
      const presentation = toolActivityPresentation({ name, namespace: paperclip.includes(name) ? "paperclip" : undefined });
      expect(presentation.confidence, name).toBe("exact");
      expect(presentation.runningLabel, name).not.toMatch(/running a tool|tool call/i);
      expect(presentation.completedLabel, name).not.toMatch(/ran a tool|tool call/i);
    }
    expect(toolActivityPresentation({ name: "report_progress", namespace: "paperclip" }).runningLabel).toBe("正在报告进度");
    expect(toolActivityPresentation({ name: "paperclip_block", namespace: "paperclip" }).completedLabel).toBe("已报告阻塞");
    expect(toolActivityPresentation({ name: "schedule_wake", namespace: "paperclip" }).runningLabel).toBe("正在安排唤醒");
  });

  it("humanizes unknown named extensions and reserves the unnamed copy for missing identity", () => {
    expect(toolActivityPresentation({ name: "CustomExtension" })).toMatchObject({
      icon: Wrench,
      runningLabel: "正在运行 Custom extension",
      completedLabel: "已运行 Custom extension",
      displayName: "Custom extension",
      confidence: "fallback",
    });
    for (const name of ["", undefined, null, "tool call"]) {
      expect(toolActivityPresentation({ name })).toMatchObject({
        runningLabel: "正在运行未命名工具",
        completedLabel: "已运行未命名工具",
        confidence: "unnamed",
      });
    }
    expect(humanizeToolName("someFuture-extension.v2")).toBe("Some future extension v2");
  });
});

describe("status and placeholder helpers", () => {
  it("gives tool-free informative statuses their glyphs", () => {
    expect(statusLabelIcon("Thinking")).toBe(Brain);
    expect(statusLabelIcon("Responding")).toBe(MessageSquareReply);
    expect(statusLabelIcon("Responding (streaming)")).toBe(MessageSquareReply);
    expect(statusLabelIcon("Working")).toBeNull();
  });

  it("recognizes ACPX placeholders but keeps real names", () => {
    for (const name of ["tool call", "tool call (completed)", "Tool Call (failed)", "acp_tool", "tool", ""]) {
      expect(isGenericToolName(name)).toBe(true);
    }
    expect(isGenericToolName("Terminal")).toBe(false);
    expect(isGenericToolName("mcp__linear__search_issues")).toBe(false);
  });
});

describe("subject rows", () => {
  it("keeps only the verb and outcome beside a subject, live and settled alike", async () => {
    const { subjectRowLabel } = await import("./tool-taxonomy");
    expect(subjectRowLabel("Read a file", false)).toBe("Read");
    expect(subjectRowLabel("Read a file · failed", false)).toBe("Read · failed");
    expect(subjectRowLabel("Read a file · retried", false)).toBe("Read · retried");
    expect(subjectRowLabel("Ran a command", true)).toBe("");
  });

  it("names a deleted or moved file as such, never as an edit", async () => {
    const { toolActivityPresentation } = await import("./tool-taxonomy");
    expect(toolActivityPresentation({ name: "delete_file" }).completedLabel).toBe("已删除 file");
    expect(toolActivityPresentation({ name: "move_file" }).completedLabel).toBe("已移动 file");
  });
});
