import { formatDateTime } from "./utils";

type RetryAwareRun = {
  status: string;
  retryOfRunId?: string | null;
  scheduledRetryAt?: string | Date | null;
  scheduledRetryAttempt?: number | null;
  scheduledRetryReason?: string | null;
  retryExhaustedReason?: string | null;
  contextSnapshot?: Record<string, unknown> | null;
};

export type RunRetryStateSummary = {
  kind: "scheduled" | "exhausted" | "attempted";
  badgeLabel: string;
  tone: string;
  detail: string | null;
  secondary: string | null;
  retryOfRunId: string | null;
};

const RETRY_REASON_LABELS: Record<string, string> = {
  native_provider_overloaded: "模型容量不足",
  ai_connection_pool_wait: "等待连接池用量恢复",
  provider_limit_wait: "等待服务商用量重置",
  transient_failure: "临时故障",
  missing_issue_comment: "缺少任务评论",
  process_lost: "进程丢失",
  assignment_recovery: "分配恢复",
  issue_continuation_needed: "需要续跑",
  max_turns_continuation: "达到最大轮次后的续跑",
  interrupted_preparation: "初始化被中断",
  server_restart: "服务器更新",
  storage_unavailable_wait: "等待存储",
  ai_connection_busy: "等待 AI 连接",
  agent_directory_wait: "等待 Agent 文件",
  workspace_busy: "等待工作区",
  runtime_update_wait: "等待计算机更新",
  runner_revision_wait: "等待 Runner 更新",
  environment_provider_wait: "等待沙箱服务商",
  interaction_continuation_infra_retry: "临时中断",
  native_safe_replacement: "新会话续跑",
};

function readNonEmptyString(value: unknown) {
  return typeof value === "string" && value.trim().length > 0 ? value.trim() : null;
}

function joinFragments(parts: Array<string | null>) {
  const filtered = parts.filter((part): part is string => Boolean(part));
  return filtered.length > 0 ? filtered.join(" · ") : null;
}

export function formatRetryReason(reason: string | null | undefined) {
  const normalized = readNonEmptyString(reason);
  if (!normalized) return null;
  return RETRY_REASON_LABELS[normalized] ?? normalized.replace(/_/g, " ");
}

export function describeRunRetryState(run: RetryAwareRun): RunRetryStateSummary | null {
  const attempt =
    typeof run.scheduledRetryAttempt === "number" && Number.isFinite(run.scheduledRetryAttempt) && run.scheduledRetryAttempt > 0
      ? run.scheduledRetryAttempt
      : null;
  const attemptLabel = attempt ? `第 ${attempt} 次尝试` : null;
  const isLegacyProviderLimitWait =
    run.scheduledRetryReason === "ai_connection_pool_wait" &&
    run.contextSnapshot?.wakeReason === "provider_limit_retry";
  const effectiveRetryReason = isLegacyProviderLimitWait
    ? "provider_limit_wait"
    : run.scheduledRetryReason;
  const reasonLabel = formatRetryReason(effectiveRetryReason);
  const retryOfRunId = readNonEmptyString(run.retryOfRunId);
  const exhaustedReason = readNonEmptyString(run.retryExhaustedReason);
  const dueAt = run.scheduledRetryAt ? formatDateTime(run.scheduledRetryAt) : null;
  const isMaxTurnContinuation = effectiveRetryReason === "max_turns_continuation";
  const hasRetryMetadata =
    Boolean(retryOfRunId)
    || Boolean(reasonLabel)
    || Boolean(dueAt)
    || Boolean(attemptLabel)
    || Boolean(exhaustedReason);

  if (!hasRetryMetadata) return null;

  if (run.status === "scheduled_retry") {
    return {
      kind: "scheduled",
      badgeLabel: effectiveRetryReason === "provider_limit_wait"
        ? "服务商用量上限"
        : effectiveRetryReason === "ai_connection_pool_wait"
          ? "连接池已耗尽"
          : isMaxTurnContinuation
            ? "已安排续跑"
            : "已安排重试",
      tone: "border-blue-500/30 bg-blue-500/10 text-blue-700 dark:text-blue-300",
      detail: joinFragments([attemptLabel, reasonLabel]),
      secondary: dueAt
        ? `${isMaxTurnContinuation ? "下次续跑" : "下次重试"} ${dueAt}`
        : `${isMaxTurnContinuation ? "下次续跑" : "下次重试"}等待安排`,
      retryOfRunId,
    };
  }

  if (exhaustedReason) {
    return {
      kind: "exhausted",
      badgeLabel: isMaxTurnContinuation ? "续跑次数已耗尽" : "重试次数已耗尽",
      tone: "border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-300",
      detail: joinFragments([attemptLabel, reasonLabel, "自动重试已耗尽"]),
      secondary: exhaustedReason.includes("Manual intervention required")
        ? exhaustedReason
        : `${exhaustedReason} 需要人工干预。`,
      retryOfRunId,
    };
  }

  return {
    kind: "attempted",
    badgeLabel: isMaxTurnContinuation ? "续跑" : "重试运行",
    tone: "border-slate-500/20 bg-slate-500/10 text-slate-700 dark:text-slate-300",
    detail: joinFragments([attemptLabel, reasonLabel]),
    secondary: null,
    retryOfRunId,
  };
}
