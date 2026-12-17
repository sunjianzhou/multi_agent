import { describe, expect, it } from "vitest";
import { resolveTaskStatusPresentation } from "./task-status-presentation";

describe("execution-backed task status", () => {
  it.each([
    ["todo", "待办"],
    ["in_review", "评审中"],
    ["blocked", "已阻塞"],
    ["monitoring", "监控中"],
    ["in_progress", "进行中"],
  ])("uses server presentation %s for a task whose lifecycle is in_progress", (displayStatus, label) => {
    expect(resolveTaskStatusPresentation({ status: "in_progress", displayStatus })).toEqual({
      glyphStatus: displayStatus, label, ariaLabel: label,
    });
  });

  it("keeps external conversation waits idle after projection", () => {
    expect(resolveTaskStatusPresentation({ status: "in_progress", displayStatus: "in_review", externalConversationState: "waiting" }))
      .toEqual({ glyphStatus: "idle", label: "空闲", ariaLabel: "空闲" });
  });

  it.each(["done", "cancelled", "blocked", "in_review", "todo"])("preserves an optimistic %s transition over a stale display status", (status) => {
    expect(resolveTaskStatusPresentation({ status, displayStatus: "in_progress" }).glyphStatus).toBe(status);
  });

  it("preserves status when the server did not send a projection", () => {
    expect(resolveTaskStatusPresentation({ status: "in_progress" }).label).toBe("进行中");
    expect(resolveTaskStatusPresentation({ status: "done" }).label).toBe("已完成");
  });
});
