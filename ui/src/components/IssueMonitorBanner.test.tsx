// @vitest-environment jsdom
import type { ReactElement } from "react";
import { flushSync } from "react-dom";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { Issue, IssueWorkProduct } from "@paperclipai/shared";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import { ToastProvider } from "../context/ToastContext";
import {
  hasVisibleMonitorSurface,
  IssueMonitorBanner,
  IssueMonitorComposerStrip,
} from "./IssueMonitorBanner";
import { IssueScheduledRetryCard } from "./IssueScheduledRetryCard";

vi.mock("@/lib/router", async () => ({ Link: (await import("react-router-dom")).Link }));

const mounted: Array<{ root: Root; container: HTMLDivElement }> = [];

beforeEach(() => {
  vi.useFakeTimers({ now: new Date("2099-01-01T12:00:00Z") });
});

afterEach(() => {
  while (mounted.length > 0) {
    const entry = mounted.pop()!;
    flushSync(() => entry.root.unmount());
    entry.container.remove();
  }
  vi.useRealTimers();
});

function render(element: ReactElement): HTMLDivElement {
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  flushSync(() => root.render(element));
  mounted.push({ root, container });
  return container;
}

function rerender(container: HTMLDivElement, element: ReactElement) {
  const entry = mounted.find((item) => item.container === container)!;
  flushSync(() => entry.root.render(element));
}

function findButton(container: HTMLElement, label: string): HTMLButtonElement | undefined {
  return Array.from(container.querySelectorAll("button")).find(
    (button) => button.textContent?.trim() === label,
  );
}

function findCheckNowButton(container: HTMLElement): HTMLButtonElement | undefined {
  return findButton(container, "立即检查");
}

function waitingIssue(scheduledRetryReason: string) {
  return {
    id: "issue-1",
    status: "todo",
    scheduledRetry: {
      status: "scheduled_retry",
      scheduledRetryAt: new Date(Date.now() + 24 * 60 * 60_000).toISOString(),
      scheduledRetryAttempt: 1,
      scheduledRetryReason,
    },
  } as unknown as Issue;
}

function monitoredIssue(serviceName = "github_pr_checks") {
  return {
    id: "issue-2",
    status: "in_progress",
    executionState: {
      monitor: {
        status: "scheduled",
        nextCheckAt: new Date(Date.now() + 3 * 60_000).toISOString(),
        attemptCount: 1,
        serviceName,
      },
    },
  } as unknown as Issue;
}

function pendingPullRequestWorkProduct(): IssueWorkProduct {
  return {
    id: "wp-pr-1",
    type: "pull_request",
    title: "PR #23763",
    status: "open",
    reviewState: "needs_board_review",
    url: "https://github.com/paperclipai/paperclip/pull/23763",
    isPrimary: true,
    updatedAt: new Date().toISOString(),
  } as unknown as IssueWorkProduct;
}

it("tells a user that a reply rechecks usage and keeps Check now vertically centered alongside the hint", () => {
  const container = render(
    <IssueMonitorComposerStrip issue={waitingIssue("ai_connection_pool_wait")} onCheckNow={() => {}} />,
  );
  const strip = container.querySelector('[data-testid="issue-monitor-composer-strip"]');
  expect(strip?.textContent).toContain("连接池已耗尽");
  expect(strip?.textContent).not.toContain("wakes the agent now");

  const hint = Array.from(container.querySelectorAll("p")).find((node) =>
    node.textContent?.includes("发送回复会立即重新检查用量，用量可用后 Agent 会立即开始。"),
  );
  const button = findCheckNowButton(container);
  expect(hint).toBeDefined();
  expect(button).toBeDefined();

  const row = button!.parentElement;
  const leftColumn = hint!.parentElement;
  expect(row).not.toBeNull();
  expect(row!.classList.contains("sm:flex-row")).toBe(true);
  expect(row!.classList.contains("sm:items-center")).toBe(true);
  expect(leftColumn).not.toBeNull();
  expect(leftColumn).not.toBe(row);
  expect(leftColumn!.parentElement).toBe(row);
  expect(leftColumn!.textContent).toContain("连接池已耗尽");
  expect(leftColumn!.contains(hint!)).toBe(true);
  expect(leftColumn!.contains(button!)).toBe(false);
  expect(row!.contains(hint!)).toBe(true);
  expect(row!.contains(button!)).toBe(true);
});

it("omits the reply wake copy for an ordinary scheduled retry", () => {
  const checkNow = vi.fn();
  const container = render(
    <IssueMonitorComposerStrip issue={waitingIssue("transient_failure")} onCheckNow={checkNow} />,
  );
  expect(container.textContent).not.toContain("wakes the agent now");
  expect(container.textContent).not.toContain("before the scheduled check");
  expect(container.querySelector("p")).toBeNull();

  const button = findCheckNowButton(container);
  expect(button).toBeDefined();
  button!.click();
  expect(checkNow).toHaveBeenCalledWith("scheduled-retry");
  expect(button!.parentElement?.classList.contains("sm:flex-row")).toBe(true);
  expect(button!.parentElement?.classList.contains("sm:items-center")).toBe(true);
});

it("omits the reply wake copy and centers Check now for a scheduled monitor", () => {
  const stripContainer = render(
    <IssueMonitorComposerStrip issue={monitoredIssue()} onCheckNow={() => {}} />,
  );
  expect(stripContainer.textContent).toContain("正在监控：github_pr_checks");
  expect(stripContainer.textContent).not.toContain("wakes the agent now");
  expect(stripContainer.textContent).not.toContain("before the scheduled check");
  expect(stripContainer.querySelector("p")).toBeNull();

  const stripButton = findCheckNowButton(stripContainer);
  expect(stripButton).toBeDefined();
  expect(stripButton!.parentElement?.classList.contains("sm:flex-row")).toBe(true);
  expect(stripButton!.parentElement?.classList.contains("sm:items-center")).toBe(true);

  const bannerContainer = render(
    <IssueMonitorBanner issue={monitoredIssue()} onCheckNow={() => {}} />,
  );
  const banner = bannerContainer.querySelector('[role="note"]');
  const bannerButton = findCheckNowButton(bannerContainer);
  expect(banner).not.toBeNull();
  expect(banner!.classList.contains("sm:flex-row")).toBe(true);
  expect(banner!.classList.contains("sm:items-center")).toBe(true);
  expect(banner!.classList.contains("sm:items-start")).toBe(false);
  expect(bannerButton).toBeDefined();
  expect(bannerButton!.parentElement?.parentElement).toBe(banner);
});

it("renders the pull request review hint inside the centered row", () => {
  const workProducts = [pendingPullRequestWorkProduct()];

  const reviewContainer = render(
    <IssueMonitorComposerStrip
      issue={monitoredIssue("github")}
      workProducts={workProducts}
      onCheckNow={() => {}}
    />,
  );
  const reviewHint = Array.from(reviewContainer.querySelectorAll("p")).find((node) =>
    node.textContent?.includes("在 GitHub 上评审后，点击检查状态让 Agent 验证结果。"),
  );
  const checkStatusButton = findButton(reviewContainer, "检查状态");
  expect(reviewHint).toBeDefined();
  expect(checkStatusButton).toBeDefined();
  const reviewRow = checkStatusButton!.parentElement;
  const reviewLeftColumn = reviewHint!.parentElement;
  expect(reviewRow?.classList.contains("sm:flex-row")).toBe(true);
  expect(reviewRow?.classList.contains("sm:items-center")).toBe(true);
  expect(reviewLeftColumn?.parentElement).toBe(reviewRow);
  expect(reviewLeftColumn?.contains(checkStatusButton!)).toBe(false);
});

it.each([
  { state: "scheduled", offset: 3 * 60_000 },
  { state: "due now", offset: 0 },
  { state: "overdue", offset: -2 * 60_000 },
])("hides both $state monitor surfaces during a run and restores them when it ends", ({ offset }) => {
  const issue = monitoredIssue();
  issue.executionState!.monitor!.nextCheckAt = new Date(Date.now() + offset).toISOString();
  const surfaces = (hasActiveRun: boolean) => (
    <>
      <IssueMonitorBanner issue={issue} hasActiveRun={hasActiveRun} onCheckNow={() => {}} />
      <IssueMonitorComposerStrip issue={issue} hasActiveRun={hasActiveRun} onCheckNow={() => {}} />
    </>
  );
  const container = render(surfaces(false));
  const idleText = container.textContent;
  expect(hasVisibleMonitorSurface(issue, false)).toBe(true);
  expect(container.querySelectorAll('[role="note"]')).toHaveLength(2);
  expect(container.querySelectorAll("button")).toHaveLength(2);

  rerender(container, surfaces(true));
  expect(hasVisibleMonitorSurface(issue, true)).toBe(false);
  expect(container.innerHTML).toBe("");

  rerender(container, surfaces(false));
  expect(container.textContent).toBe(idleText);
  expect(container.querySelectorAll('[role="note"]')).toHaveLength(2);
  expect(container.querySelectorAll("button")).toHaveLength(2);
});

it("restores the PR review links and Check status after the active run ends", () => {
  const issue = monitoredIssue("github");
  const workProducts = [pendingPullRequestWorkProduct()];
  const surfaces = (hasActiveRun: boolean) => (
    <>
      <IssueMonitorBanner issue={issue} workProducts={workProducts} hasActiveRun={hasActiveRun} onCheckNow={() => {}} />
      <IssueMonitorComposerStrip issue={issue} workProducts={workProducts} hasActiveRun={hasActiveRun} onCheckNow={() => {}} />
    </>
  );
  const container = render(surfaces(true));
  expect(container.innerHTML).toBe("");

  rerender(container, surfaces(false));
  expect(container.textContent).toContain("已请求 Pull Request 评审");
  expect(container.querySelectorAll('a[href="https://github.com/paperclipai/paperclip/pull/23763"]')).toHaveLength(2);
  expect(Array.from(container.querySelectorAll("button")).map((button) => button.textContent)).toEqual([
    "检查状态", "检查状态",
  ]);
});

it.each([
  ["workspace_busy", "正在等待工作区"],
  ["ai_connection_pool_wait", "连接池已耗尽"],
  ["provider_limit_wait", "服务商用量上限"],
  ["runtime_update_wait", "正在等待计算机更新"],
  ["runner_revision_wait", "正在等待 Runner 更新"],
  ["storage_unavailable_wait", "正在等待文件存储"],
  ["ai_connection_busy", "正在等待 AI 连接"],
  ["interrupted_preparation", "正在重启被中断的初始化"],
  ["server_restart", "服务器更新后继续"],
] as const)("keeps the %s retry wait visible when a run is present", (reason, expectedTitle) => {
  const issue = waitingIssue(reason);
  expect(hasVisibleMonitorSurface(issue, true)).toBe(true);
  const container = render(<IssueMonitorComposerStrip issue={issue} hasActiveRun />);
  expect(container.querySelector('[role="note"]')).not.toBeNull();
  expect(container.textContent).toContain(expectedTitle);
});

it("keeps top pinned IssueMonitorBanner quiet for on-schedule transient retries and surfaces it only if overdue", () => {
  const onSchedule = waitingIssue("transient_failure");
  const quietContainer = render(<IssueMonitorBanner issue={onSchedule} onCheckNow={() => {}} />);
  expect(quietContainer.innerHTML).toBe("");

  const overdue = waitingIssue("transient_failure");
  overdue.scheduledRetry!.scheduledRetryAt = new Date(Date.now() - 5 * 60_000).toISOString();
  const overdueContainer = render(<IssueMonitorBanner issue={overdue} onCheckNow={() => {}} />);
  expect(overdueContainer.querySelector('[role="note"]')).not.toBeNull();
  expect(overdueContainer.textContent).toContain("Agent 重试 已逾期");
});

it("hides IssueScheduledRetryCard for quiet infrastructure waits and tucks raw errors behind disclosure for transient retries", () => {
  const client = new QueryClient();
  const renderCard = (reason: string, error?: string) =>
    render(
      <MemoryRouter>
        <QueryClientProvider client={client}>
          <ToastProvider>
            <IssueScheduledRetryCard
              issueId="issue-1"
              scheduledRetry={{
                id: "retry-run-1",
                agentId: "agent-1",
                status: "scheduled_retry",
                scheduledRetryAt: new Date(Date.now() + 30_000).toISOString(),
                scheduledRetryAttempt: 1,
                scheduledRetryReason: reason,
                retryOfRunId: "failed-run-12345678",
                error: error ?? null,
              } as unknown as Issue["scheduledRetry"]}
            />
          </ToastProvider>
        </QueryClientProvider>
      </MemoryRouter>,
    );

  for (const quietReason of [
    "storage_unavailable_wait",
    "ai_connection_busy",
    "agent_directory_wait",
    "interrupted_preparation",
    "server_restart",
  ]) {
    expect(renderCard(quietReason, "internal rpc stack trace").innerHTML).toBe("");

    const overdueWait = waitingIssue(quietReason);
    overdueWait.scheduledRetry!.scheduledRetryAt = new Date(Date.now() - 5 * 60_000).toISOString();
    const checkNow = vi.fn();
    const overdueBanner = render(<IssueMonitorBanner issue={overdueWait} onCheckNow={checkNow} />);
    expect(overdueBanner.textContent).toContain("Agent 重试 已逾期");
    expect(findCheckNowButton(overdueBanner)).toBeDefined();

    const overdueCard = render(
      <MemoryRouter>
        <QueryClientProvider client={client}>
          <ToastProvider>
            <IssueScheduledRetryCard
              issueId="issue-1"
              scheduledRetry={overdueWait.scheduledRetry}
            />
          </ToastProvider>
        </QueryClientProvider>
      </MemoryRouter>,
    );
    expect(overdueCard.textContent).toContain("立即重试");
  }

  const transientCard = renderCard("transient_failure", "ECONNRESET 10.0.0.12:5432 socket hang up");
  expect(transientCard.textContent).toContain("Paperclip 会自动重试。");
  expect(transientCard.textContent).not.toContain("ECONNRESET 10.0.0.12:5432");

  const toggle = findButton(transientCard, "显示技术详情");
  expect(toggle).toBeDefined();
  flushSync(() => toggle!.click());
  expect(transientCard.textContent).toContain("ECONNRESET 10.0.0.12:5432");
});
