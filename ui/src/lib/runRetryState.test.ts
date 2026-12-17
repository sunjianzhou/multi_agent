import { describe, expect, it } from "vitest";
import { describeRunRetryState, formatRetryReason } from "./runRetryState";

describe("runRetryState", () => {
  it("formats internal retry reasons for operators", () => {
    expect(formatRetryReason("transient_failure")).toBe("临时故障");
    expect(formatRetryReason("native_provider_overloaded")).toBe("模型容量不足");
    expect(formatRetryReason("provider_limit_wait")).toBe("等待服务商用量重置");
    expect(formatRetryReason("ai_connection_pool_wait")).toBe("等待连接池用量恢复");
    expect(formatRetryReason("issue_continuation_needed")).toBe("需要续跑");
    expect(formatRetryReason("max_turns_continuation")).toBe("达到最大轮次后的续跑");
    expect(formatRetryReason("interrupted_preparation")).toBe("初始化被中断");
    expect(formatRetryReason("server_restart")).toBe("服务器更新");
    expect(formatRetryReason("storage_unavailable_wait")).toBe("等待存储");
    expect(formatRetryReason("ai_connection_busy")).toBe("等待 AI 连接");
    expect(formatRetryReason("agent_directory_wait")).toBe("等待 Agent 文件");
    expect(formatRetryReason("workspace_busy")).toBe("等待工作区");
    expect(formatRetryReason("runtime_update_wait")).toBe("等待计算机更新");
    expect(formatRetryReason("runner_revision_wait")).toBe("等待 Runner 更新");
    expect(formatRetryReason("environment_provider_wait")).toBe("等待沙箱服务商");
    expect(formatRetryReason("interaction_continuation_infra_retry")).toBe("临时中断");
    expect(formatRetryReason("native_safe_replacement")).toBe("新会话续跑");
    expect(formatRetryReason("custom_reason")).toBe("custom reason");
  });

  it("distinguishes single-account provider usage limits from pool exhaustion", () => {
    expect(
      describeRunRetryState({
        status: "scheduled_retry",
        retryOfRunId: "run-limit",
        scheduledRetryAttempt: 1,
        scheduledRetryReason: "provider_limit_wait",
        scheduledRetryAt: "2026-04-18T20:15:00.000Z",
      }),
    ).toMatchObject({
      kind: "scheduled",
      badgeLabel: "服务商用量上限",
      detail: "第 1 次尝试 · 等待服务商用量重置",
    });

    expect(
      describeRunRetryState({
        status: "scheduled_retry",
        retryOfRunId: "run-legacy-limit",
        scheduledRetryAttempt: 1,
        scheduledRetryReason: "ai_connection_pool_wait",
        scheduledRetryAt: "2026-04-18T20:15:00.000Z",
        contextSnapshot: { wakeReason: "provider_limit_retry" },
      }),
    ).toMatchObject({
      kind: "scheduled",
      badgeLabel: "服务商用量上限",
      detail: "第 1 次尝试 · 等待服务商用量重置",
    });

    expect(
      describeRunRetryState({
        status: "scheduled_retry",
        retryOfRunId: "run-pool",
        scheduledRetryAttempt: 1,
        scheduledRetryReason: "ai_connection_pool_wait",
        scheduledRetryAt: "2026-04-18T20:15:00.000Z",
      }),
    ).toMatchObject({
      kind: "scheduled",
      badgeLabel: "连接池已耗尽",
      detail: "第 1 次尝试 · 等待连接池用量恢复",
    });
  });

  it("describes scheduled retries", () => {
    expect(
      describeRunRetryState({
        status: "scheduled_retry",
        retryOfRunId: "run-1",
        scheduledRetryAttempt: 2,
        scheduledRetryReason: "transient_failure",
        scheduledRetryAt: "2026-04-18T20:15:00.000Z",
      }),
    ).toMatchObject({
      kind: "scheduled",
      badgeLabel: "已安排重试",
      detail: "第 2 次尝试 · 临时故障",
    });
  });

  it("describes max-turn continuation retries distinctly", () => {
    expect(
      describeRunRetryState({
        status: "scheduled_retry",
        retryOfRunId: "run-max-turns",
        scheduledRetryAttempt: 1,
        scheduledRetryReason: "max_turns_continuation",
        scheduledRetryAt: "2026-04-18T20:15:00.000Z",
      }),
    ).toMatchObject({
      kind: "scheduled",
      badgeLabel: "已安排续跑",
      detail: "第 1 次尝试 · 达到最大轮次后的续跑",
    });
  });

  it("describes exhausted retries", () => {
    expect(
      describeRunRetryState({
        status: "failed",
        retryOfRunId: "run-1",
        scheduledRetryAttempt: 4,
        scheduledRetryReason: "transient_failure",
        retryExhaustedReason: "Bounded retry exhausted after 4 scheduled attempts; no further automatic retry will be queued",
      }),
    ).toMatchObject({
      kind: "exhausted",
      badgeLabel: "重试次数已耗尽",
      detail: "第 4 次尝试 · 临时故障 · 自动重试已耗尽",
      secondary: "Bounded retry exhausted after 4 scheduled attempts; no further automatic retry will be queued 需要人工干预。",
    });
  });
});
