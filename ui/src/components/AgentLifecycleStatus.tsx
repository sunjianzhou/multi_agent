import { useLayoutEffect, useRef } from "react";
import { useQuery } from "@tanstack/react-query";
import { agentsApi } from "../api/agents";
import { queryKeys } from "../lib/queryKeys";
import type { Agent, AgentLifecycleState } from "@paperclipai/shared";
import { Loader2, Pause } from "lucide-react";
import { Badge } from "./ui/badge";
import { Button } from "./ui/button";

const phases = {
  preparing: ["正在准备 Agent", "正在准备所需资源，工作保持排队状态。"],
  verifying: ["正在验证 Agent", "正在检查已保存的执行配置，工作保持排队状态。"],
  pausing: ["正在暂停 Agent"],
  resuming: ["正在恢复 Agent"],
  terminating: ["正在终止 Agent", "正在清理资源前停止执行。"],
  cleaning_up: ["正在清理 Agent", "正在移除所需资源，终止尚未完成。"],
} satisfies Partial<Record<AgentLifecycleState, [string, string?]>>;

const failedPhases = {
  preparing: "Agent 准备失败", verifying: "Agent 验证失败",
  pausing: "Agent 暂停失败", resuming: "Agent 恢复失败",
  terminating: "Agent 终止失败", cleaning_up: "Agent 清理失败",
};

function pendingPhase(state?: AgentLifecycleState) {
  return state && state in phases ? phases[state as keyof typeof phases] : undefined;
}

export function agentSetupInProgress(state?: AgentLifecycleState) {
  return state === "preparing" || state === "pausing" || state === "resuming";
}

export function agentLifecycleRefetchInterval(state?: AgentLifecycleState) {
  return pendingPhase(state) ? 2_000 : 30_000;
}

/** Poll lifecycle fields without refreshing the record used by editable forms. */
export function useAgentLifecycleStatus(agent?: Agent) {
  return useQuery({
    queryKey: [...queryKeys.agents.detail(agent?.id ?? ""), "lifecycle", agent?.companyId],
    queryFn: () => agentsApi.get(agent!.id, agent!.companyId),
    enabled: Boolean(agent),
    select: current => ({ status: current.status, pauseReason: current.pauseReason, pausedAt: current.pausedAt, lifecycleState: current.lifecycleState,
      lifecycleVersion: current.lifecycleVersion, lifecycleError: current.lifecycleError }),
    refetchInterval: query => agentLifecycleRefetchInterval(query.state.data?.lifecycleState ?? agent?.lifecycleState),
  });
}

type PauseState = "pausing" | "paused" | "resuming";

export function AgentPausePill({ state }: { state?: PauseState }) {
  const shell = useRef<HTMLSpanElement>(null);
  useLayoutEffect(() => {
    const element = shell.current;
    const label = element?.querySelector<HTMLElement>('[data-active="true"]');
    if (!element || !label) return;
    const measure = () => element.style.setProperty("--pause-label-width", `${label.getBoundingClientRect().width}px`);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(label);
    return () => observer.disconnect();
  }, [state]);

  return (
    <span role="status" aria-live="polite" className="relative inline-flex shrink-0 items-center">
      <span className="sr-only">{state === "paused" ? "已暂停" : state && phases[state][0]}</span>
      <span ref={shell} aria-hidden="true" data-visible={Boolean(state)}
        className="agent-pause-status relative inline-flex h-6 min-w-6 items-center overflow-hidden rounded-full bg-secondary px-2 text-xs font-medium whitespace-nowrap text-secondary-foreground">
        {(["pausing", "paused", "resuming"] as const).map((phase) => {
          const label = phase === "paused" ? "已暂停" : phases[phase][0];
          const Icon = phase === "paused" ? Pause : Loader2;
          return (
            <span key={phase} data-active={phase === state} className="agent-pause-label absolute inset-y-0 left-2 flex w-max items-center gap-1">
              <Icon className={phase !== "paused" && phase === state ? "size-3 motion-safe:animate-spin" : "size-3"} />
              {label}
            </span>
          );
        })}
      </span>
    </span>
  );
}

export function AgentLifecycleStatus({ agent, onRetry, retryPending, refreshError = false }: {
  agent: Pick<Agent, "lifecycleState" | "lifecycleError">;
  onRetry: () => void;
  retryPending: boolean;
  refreshError?: boolean;
}) {
  const inline = !agent.lifecycleError && (agent.lifecycleState === "pausing" || agent.lifecycleState === "resuming");
  const phase = inline ? undefined : pendingPhase(agent.lifecycleState);
  if (!phase && !refreshError) return null;
  return <div role="status" aria-live="polite" className="space-y-2 text-sm">
    {refreshError && <p className="text-destructive">无法刷新 Agent 生命周期状态。</p>}
    {phase && <div className="flex flex-wrap items-center gap-2">
      <Badge variant={agent.lifecycleError ? "destructive" : "secondary"}>
        {!agent.lifecycleError && <Loader2 aria-hidden="true" className="mr-1 size-3 animate-spin motion-reduce:animate-none" />}
        {agent.lifecycleError ? failedPhases[agent.lifecycleState as keyof typeof failedPhases] : phase[0]}
      </Badge>
      {!agent.lifecycleError && phase[1] && <span className="text-muted-foreground">{phase[1]}</span>}
    </div>}
    {phase && agent.lifecycleError && <div className="flex flex-wrap items-center gap-2 text-destructive">
      <span>{agent.lifecycleError}</span>
      <Button variant="outline" size="sm" disabled={retryPending} onClick={onRetry}>
        {retryPending ? "正在重试…" : "立即重试"}
      </Button>
    </div>}
    {phase && agent.lifecycleError && <p className="text-muted-foreground">{agent.lifecycleState === "verifying" || agent.lifecycleState === "resuming"
      ? "“立即重试”会立刻重新检查已保存的配置。"
      : "Paperclip 会自动重试；“立即重试”会立刻再次检查。"}</p>}
  </div>;
}
