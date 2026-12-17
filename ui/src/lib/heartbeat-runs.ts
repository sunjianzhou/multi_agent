import type { HeartbeatInvocationSource, HeartbeatRun } from "@paperclipai/shared";
import { formatDurationMs } from "@/lib/utils";

export function formatRunDuration(run: Pick<HeartbeatRun, "startedAt" | "finishedAt">): string | null {
  if (!run.startedAt || !run.finishedAt) return null;
  const duration = new Date(run.finishedAt).getTime() - new Date(run.startedAt).getTime();
  return Number.isFinite(duration) ? formatDurationMs(duration) : null;
}

export function readableSource(source: string) {
  return source.replaceAll("_", " ");
}

const invocationSourceLabels: Record<HeartbeatInvocationSource, string> = {
  timer: "定时器",
  assignment: "任务分配",
  on_demand: "按需",
  automation: "自动化",
};

export function runInvocationSource(run: Pick<HeartbeatRun, "invocationSource" | "triggeredByRoutine">): HeartbeatInvocationSource {
  return run.triggeredByRoutine ? "automation" : run.invocationSource;
}

export function invocationSourceLabel(source: HeartbeatInvocationSource): string {
  return invocationSourceLabels[source] ?? readableSource(source);
}

/** Snapshot tasks use issueId, with taskId retained for older runs. */
export function getRunSnapshotIssueReference({ contextSnapshot }: Pick<HeartbeatRun, "contextSnapshot">): unknown {
  return contextSnapshot?.issueId ?? contextSnapshot?.taskId;
}

export function getRunSnapshotIssueId(run: Pick<HeartbeatRun, "contextSnapshot">): string | undefined {
  const issueId = getRunSnapshotIssueReference(run);
  return issueId ? String(issueId) : undefined;
}
