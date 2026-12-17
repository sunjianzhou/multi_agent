import { useMemo, useState } from "react";
import { Clock, X } from "lucide-react";
import type { Issue, IssueWorkProduct } from "@paperclipai/shared";

import { Button } from "@/components/ui/button";
import {
  AlertDialog,
  AlertDialogTrigger,
  AlertDialogContent,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogCancel,
} from "@/components/ui/alert-dialog";
import { InlineBanner } from "@/components/InlineBanner";
import { IssuePullRequestLinks } from "@/components/IssuePullRequestLinks";
import { getIssuePullRequests, pullRequestNeedsReview } from "@/lib/issue-pull-requests";
import { cn } from "@/lib/utils";
import {
  areAutomaticMonitorChecksPaused,
  canCheckIssueMonitorNow,
  deriveMonitorState,
  formatMonitorAbsolute,
  formatMonitorEta,
  useMonitorCountdown,
  type DerivedMonitorState,
  type MonitorDisplayState,
} from "@/lib/issue-monitor";

/** Matches the `Date | string` inputs accepted by the issue-monitor helpers. */
type MonitorDate = Date | string;

/**
 * States in which the waiting-monitor surfaces (top banner + composer strip)
 * are shown. `cleared` and `none` hide both surfaces entirely — see
 * wireframe 04 (PAP-14557).
 */
const WAITING_STATES: readonly MonitorDisplayState[] = [
  "scheduled",
  "retrying",
  "due-now",
  "overdue",
];

export function isWaitingMonitorState(state: MonitorDisplayState): boolean {
  return WAITING_STATES.includes(state);
}

export function hasVisibleMonitorSurface(issue: Issue, hasActiveRun = false): boolean {
  const derived = deriveMonitorState(issue);
  return isWaitingMonitorState(derived.state) && derived.nextCheckAt !== null
    && !(derived.source === "monitor" && hasActiveRun);
}

export interface MonitorSurfaceCopy {
  /** Prominent lead for the top banner, e.g. "Waiting on monitor — resumes in 2h 12m". */
  bannerTitle: string;
  /** Prominent lead for the composer strip, e.g. "Resumes in 2h 12m". */
  stripTitle: string;
  /** Muted detail line for the banner (absolute time carries a "(your time)" hint). */
  bannerMeta: string[];
  /** Muted detail line for the composer strip. */
  stripMeta: string[];
  /** Optional state-specific hint rendered beneath the strip metadata inside the left column. */
  stripHint?: string;
  /** `warning` (amber) once overdue, `info` (blue) while still on schedule. */
  tone: "info" | "warning";
  workspaceWait?: boolean;
  suppressPinnedBanner?: boolean;
  pullRequestReview?: boolean;
  checkUnavailable?: boolean;
}

function capitalize(value: string): string {
  return value.length === 0 ? value : `${value.charAt(0).toUpperCase()}${value.slice(1)}`;
}

/**
 * Pure copy builder shared by the banner and the composer strip so both
 * surfaces render one consistent copy system (see wireframe 04). Kept free of
 * hooks/`Date.now()` so it is deterministic under test.
 */
export function buildMonitorSurfaceCopy(
  derived: DerivedMonitorState,
  now: MonitorDate,
  scheduledRetryReason?: string | null,
  pendingPullRequestReviews = 0,
  issueStatus?: string,
  hasActiveRun = false,
): MonitorSurfaceCopy | null {
  if (!isWaitingMonitorState(derived.state) || !derived.nextCheckAt) return null;
  if (derived.source === "monitor" && hasActiveRun) return null;

  if (derived.source === "monitor" && areAutomaticMonitorChecksPaused({ status: issueStatus })) {
    const canCheckNow = canCheckIssueMonitorNow({ status: issueStatus }, derived.serviceName);
    const hint = canCheckNow
      ? "此任务已阻塞。你可以让 Agent 立即检查。"
      : "恢复此任务以继续检查。";
    return {
      bannerTitle: "自动检查已暂停",
      stripTitle: "自动检查已暂停",
      bannerMeta: [hint],
      stripMeta: [hint],
      tone: "info",
      checkUnavailable: !canCheckNow,
    };
  }

  if (derived.source === "scheduled-retry" && scheduledRetryReason === "environment_provider_wait") {
    return {
      bannerTitle: "正在等待沙箱服务商",
      stripTitle: "正在等待沙箱服务商",
      bannerMeta: ["沙箱服务商暂不可用。恢复后工作会自动继续。"],
      stripMeta: ["沙箱服务商恢复后工作会自动继续。"],
      stripHint: "Agent 等待期间你可以继续发送指令。",
      tone: "info",
      workspaceWait: true,
    };
  }

  if (derived.source === "scheduled-retry" && scheduledRetryReason === "runtime_update_wait") {
    return {
      bannerTitle: "正在等待计算机更新",
      stripTitle: "正在等待计算机更新",
      bannerMeta: ["Agent 计算机正在应用更新，完成后会自动开始工作。"],
      stripMeta: ["计算机更新完成后会自动开始工作。"],
      stripHint: "Agent 等待期间你可以继续发送指令。",
      tone: "info",
      workspaceWait: true,
    };
  }

  if (derived.source === "scheduled-retry" && scheduledRetryReason === "runner_revision_wait") {
    return {
      bannerTitle: "正在等待 Runner 更新",
      stripTitle: "正在等待 Runner 更新",
      bannerMeta: ["远程 Runner 正在更新以匹配当前 Paperclip 版本，完成后会自动开始工作。"],
      stripMeta: ["Runner 更新完成后会自动开始工作。"],
      stripHint: "Agent 等待期间你可以继续发送指令。",
      tone: "info",
      workspaceWait: true,
    };
  }

  if (derived.source === "scheduled-retry" && scheduledRetryReason === "workspace_busy") {
    return {
      bannerTitle: "正在等待工作区",
      stripTitle: "正在等待工作区",
      bannerMeta: ["另一个任务正在使用此工作区，可用后会自动开始工作。"],
      stripMeta: ["工作区可用后会自动开始工作。"],
      stripHint: "Agent 等待期间你可以继续发送指令。",
      tone: "info",
      workspaceWait: true,
    };
  }

  if (derived.source === "scheduled-retry" && derived.state !== "overdue" && scheduledRetryReason === "storage_unavailable_wait") {
    return {
      bannerTitle: "正在等待文件存储",
      stripTitle: "正在等待文件存储",
      bannerMeta: ["文件存储暂时不可用，恢复后会自动继续工作。"],
      stripMeta: ["文件存储恢复后会自动继续工作。"],
      stripHint: "Agent 等待期间你可以继续发送指令。",
      tone: "info",
      workspaceWait: true,
    };
  }

  if (derived.source === "scheduled-retry" && derived.state !== "overdue" && scheduledRetryReason === "ai_connection_busy") {
    return {
      bannerTitle: "正在等待 AI 连接",
      stripTitle: "正在等待 AI 连接",
      bannerMeta: ["另一个任务正在使用此 AI 连接，空闲后会自动开始工作。"],
      stripMeta: ["AI 连接空闲后会自动开始工作。"],
      stripHint: "Agent 等待期间你可以继续发送指令。",
      tone: "info",
      workspaceWait: true,
    };
  }

  if (derived.source === "scheduled-retry" && derived.state !== "overdue" && scheduledRetryReason === "agent_directory_wait") {
    return {
      bannerTitle: "正在等待 Agent 文件",
      stripTitle: "正在等待 Agent 文件",
      bannerMeta: ["另一个运行正在结束并释放此 Agent 的文件，完成后会自动开始工作。"],
      stripMeta: ["Agent 文件就绪后会自动开始工作。"],
      stripHint: "Agent 等待期间你可以继续发送指令。",
      tone: "info",
      workspaceWait: true,
    };
  }

  if (derived.source === "scheduled-retry" && derived.state !== "overdue" && scheduledRetryReason === "interrupted_preparation") {
    return {
      bannerTitle: "正在重启被中断的初始化",
      stripTitle: "正在重启被中断的初始化",
      bannerMeta: ["任务初始化在工作开始前被中断，正在自动重试。"],
      stripMeta: ["任务初始化在工作开始前被中断，正在自动重试。"],
      tone: "info",
      workspaceWait: true,
    };
  }

  if (derived.source === "scheduled-retry" && derived.state !== "overdue" && scheduledRetryReason === "server_restart") {
    return {
      bannerTitle: "服务器更新后继续",
      stripTitle: "服务器更新后继续",
      bannerMeta: ["服务器在工作完成前更新，正在自动继续。"],
      stripMeta: ["服务器更新后会自动继续工作。"],
      tone: "info",
      workspaceWait: true,
    };
  }

  const eta = formatMonitorEta(derived.nextCheckAt, now); // "in 2h 12m" | "due now" | "overdue by 18m"
  const absolute = formatMonitorAbsolute(derived.nextCheckAt, {}, now); // local time, e.g. "Today, 4:08 PM"
  const awaitingPullRequestReview = derived.source === "monitor" && derived.serviceName?.toLowerCase() === "github" && pendingPullRequestReviews > 0;
  if (awaitingPullRequestReview) {
    return {
      bannerTitle: "已请求 Pull Request 评审",
      stripTitle: "已请求 Pull Request 评审",
      bannerMeta: [`下次检查 ${eta} · ${absolute}（你的时间）`],
      stripMeta: [`下次检查 ${eta} · ${absolute}`],
      stripHint: "在 GitHub 上评审后，点击检查状态让 Agent 验证结果。",
      tone: derived.state === "overdue" ? "warning" : "info",
      pullRequestReview: true,
    };
  }
  if (derived.source === "scheduled-retry" && scheduledRetryReason === "provider_limit_wait") {
    return {
      bannerTitle: "服务商用量上限",
      stripTitle: "服务商用量上限",
      bannerMeta: [`用量复查 ${eta} · ${absolute}（你的时间）`, "服务商用量重置或 Agent 切换账户后会自动继续工作。"],
      stripMeta: [`用量复查 ${eta} · ${absolute}`],
      stripHint: "发送回复会立即重新检查用量，用量可用后 Agent 会立即开始。",
      tone: "info",
    };
  }
  if (derived.source === "scheduled-retry" && scheduledRetryReason === "ai_connection_pool_wait") {
    return {
      bannerTitle: "连接池已耗尽",
      stripTitle: "连接池已耗尽",
      bannerMeta: [`用量复查 ${eta} · ${absolute}（你的时间）`, "已选择账户的任务会保持该账户等待，用量允许或 Agent 切换账户后会自动继续。"],
      stripMeta: [`用量复查 ${eta} · ${absolute}`, "已选择账户的任务会保持该账户等待。"],
      stripHint: "发送回复会立即重新检查用量，用量可用后 Agent 会立即开始。",
      tone: "info",
    };
  }

  const isScheduledRetryOnly = derived.source === "scheduled-retry";

  let bannerTitle: string;
  let stripTitle: string;
  let statusHint: string | null = null;
  switch (derived.state) {
    case "scheduled":
    case "retrying":
      bannerTitle = isScheduledRetryOnly ? `Agent 将在 ${eta} 后继续` : `等待监控中——将在 ${eta} 后继续`;
      stripTitle = `${eta} 后继续`;
      break;
    case "due-now":
      bannerTitle = isScheduledRetryOnly ? "Agent 重试即将到期" : "等待监控中——即将到期";
      stripTitle = "即将到期";
      statusHint = "稍后检查…";
      break;
    case "overdue":
    default:
      bannerTitle = isScheduledRetryOnly ? `Agent 重试 ${eta}` : `等待监控中——${eta}`;
      stripTitle = capitalize(eta);
      statusHint = "将在下一个时钟周期触发";
      break;
  }

  const attemptLabel = derived.attemptCount >= 1 ? `第 ${derived.attemptCount} 次尝试` : null;
  const serviceLabel = derived.serviceName ? `正在监控：${derived.serviceName}` : null;

  const bannerMeta = [statusHint, `${absolute}（你的时间）`, attemptLabel, serviceLabel].filter(
    (piece): piece is string => Boolean(piece),
  );
  const stripMeta = [statusHint, absolute, attemptLabel, serviceLabel].filter(
    (piece): piece is string => Boolean(piece),
  );

  return {
    bannerTitle,
    stripTitle,
    bannerMeta,
    stripMeta,
    tone: derived.state === "overdue" ? "warning" : "info",
    suppressPinnedBanner: isScheduledRetryOnly && derived.state !== "overdue",
  };
}

function useMonitorSurfaceCopy(issue: Issue, pendingPullRequestReviews: number, hasActiveRun: boolean): MonitorSurfaceCopy | null {
  // `nextCheckAt` is stable for a given issue; derive once to seed the ticking
  // countdown cadence, then re-derive against the live clock so the surfaces
  // roll scheduled → due → overdue on their own.
  const nextCheckAt = useMemo(() => {
    const derived = deriveMonitorState(issue);
    return derived.source === "monitor" && areAutomaticMonitorChecksPaused(issue) ? null : derived.nextCheckAt;
  }, [issue]);
  const now = useMonitorCountdown(nextCheckAt);
  return useMemo(() => buildMonitorSurfaceCopy(deriveMonitorState(issue, now), now, issue.scheduledRetry?.scheduledRetryReason, pendingPullRequestReviews, issue.status, hasActiveRun), [issue, now, pendingPullRequestReviews, hasActiveRun]);
}

function CheckNowButton({
  onCheckNow,
  checkingNow,
  reviewRequested = false,
}: {
  onCheckNow: () => void;
  checkingNow: boolean;
  reviewRequested?: boolean;
}) {
  return (
    <Button
      type="button"
      variant="outline"
      size="sm"
      className="shrink-0 shadow-none"
      onClick={onCheckNow}
      disabled={checkingNow}
    >
      {checkingNow ? "正在检查…" : reviewRequested ? "检查状态" : "立即检查"}
    </Button>
  );
}

function CancelMonitorButton({ onCancel }: { onCancel: () => Promise<unknown> }) {
  const [open, setOpen] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const cancel = async () => {
    setPending(true);
    setError(null);
    try {
      await onCancel();
      setOpen(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : "无法取消监控，请重试。");
    } finally {
      setPending(false);
    }
  };
  return (
    <AlertDialog open={open} onOpenChange={(next) => { if (!pending) { setOpen(next); setError(null); } }}>
      <AlertDialogTrigger asChild>
        <Button type="button" variant="ghost" size="icon" className="absolute right-2 top-2" aria-label="取消监控" title="取消监控">
          <X className="h-4 w-4" aria-hidden="true" />
        </Button>
      </AlertDialogTrigger>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>取消监控？</AlertDialogTitle>
          <AlertDialogDescription>这将移除已安排的监控检查，Agent 不会再由此监控恢复。你可以发送消息来继续任务。</AlertDialogDescription>
        </AlertDialogHeader>
        {error ? <p role="alert" className="text-sm text-destructive">{error}</p> : null}
        <AlertDialogFooter>
          <AlertDialogCancel disabled={pending}>保留监控</AlertDialogCancel>
          <Button type="button" variant="destructive" disabled={pending} onClick={() => void cancel()}>{pending ? "正在取消…" : "取消监控"}</Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

export interface IssueMonitorSurfaceProps {
  issue: Issue;
  hasActiveRun?: boolean;
  onCheckNow?: ((source: "monitor" | "scheduled-retry") => void) | null;
  checkingNow?: boolean;
  workProducts?: IssueWorkProduct[] | null;
  checkError?: string | null;
  onCancelMonitor?: (() => Promise<unknown>) | null;
}

/**
 * Pinned banner rendered between the issue title and description while a
 * monitor is waiting. Replaces the description-area "Monitor scheduled" card
 * for the waiting state (PAP-14557 decision 1) — the two never render at once.
 */
export function IssueMonitorBanner({
  issue,
  hasActiveRun = false,
  onCheckNow = null,
  checkingNow = false,
  workProducts,
  checkError,
  onCancelMonitor,
}: IssueMonitorSurfaceProps) {
  const reviews = getIssuePullRequests(workProducts).filter(pullRequestNeedsReview);
  const copy = useMonitorSurfaceCopy(issue, reviews.length, hasActiveRun);
  if (!copy) return null;

  // Quiet system waits and on-schedule transient retries live in the composer
  // strip and properties row, never as a duplicate top pinned notice.
  if (copy.workspaceWait || copy.suppressPinnedBanner) return null;

  const source = deriveMonitorState(issue).source === "scheduled-retry" ? "scheduled-retry" : "monitor";
  const canCancel = onCancelMonitor && source === "monitor";

  return (
    <InlineBanner
      tone={copy.tone}
      icon={Clock}
      title={copy.bannerTitle}
      className={cn("relative my-3 sm:items-center", canCancel && "pr-12")}
      actions={onCheckNow && !copy.workspaceWait && !copy.checkUnavailable ? <CheckNowButton onCheckNow={() => onCheckNow(source)} checkingNow={checkingNow} reviewRequested={copy.pullRequestReview} /> : null}
    >
      {canCancel ? <CancelMonitorButton key={issue.id} onCancel={onCancelMonitor} /> : null}
      <div className="flex flex-col gap-2">
        {copy.pullRequestReview ? <IssuePullRequestLinks products={reviews} /> : null}
        <span>{copy.bannerMeta.join("  ·  ")}</span>
        {checkError ? <p role="alert">{checkError}</p> : null}
      </div>
    </InlineBanner>
  );
}

/**
 * Slim, inline (not sticky) strip anchored directly above the reply composer.
 * Mirrors the banner's monitor state.
 */
export function IssueMonitorComposerStrip({
  issue,
  hasActiveRun = false,
  onCheckNow = null,
  checkingNow = false,
  workProducts,
  checkError,
  className,
}: IssueMonitorSurfaceProps & { className?: string }) {
  const reviews = getIssuePullRequests(workProducts).filter(pullRequestNeedsReview);
  const copy = useMonitorSurfaceCopy(issue, reviews.length, hasActiveRun);
  if (!copy) return null;
  const source = deriveMonitorState(issue).source === "scheduled-retry" ? "scheduled-retry" : "monitor";

  return (
    <div
      role="note"
      data-testid="issue-monitor-composer-strip"
      className={cn("flex flex-col gap-1.5 rounded-lg border border-border bg-muted/30 px-3 py-2", className)}
    >
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex min-w-0 flex-col gap-1.5">
          <div className="flex min-w-0 items-start gap-2">
            <Clock className={cn("mt-0.5 h-4 w-4 shrink-0", issue.displayStatus === "monitoring" ? "text-(--status-task-icon-monitoring)" : "text-muted-foreground")} aria-hidden="true" />
            <div className="flex min-w-0 flex-col gap-2">
              <div className="text-sm font-medium text-foreground">{copy.stripTitle}</div>
              {copy.pullRequestReview ? <IssuePullRequestLinks products={reviews} /> : null}
              <div className="text-xs text-muted-foreground">{copy.stripMeta.join(" · ")}</div>
            </div>
          </div>
          {copy.stripHint ? <p className="text-xs text-muted-foreground">{copy.stripHint}</p> : null}
        </div>
        {onCheckNow && !copy.workspaceWait && !copy.checkUnavailable ? <CheckNowButton onCheckNow={() => onCheckNow(source)} checkingNow={checkingNow} reviewRequested={copy.pullRequestReview} /> : null}
      </div>
      {checkError ? <p role="alert" className="text-sm text-destructive">{checkError}</p> : null}
    </div>
  );
}
