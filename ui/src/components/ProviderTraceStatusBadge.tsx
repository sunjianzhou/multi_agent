import type { ProviderTraceMetadata } from "@paperclipai/shared";
import { Bug, CircleOff } from "lucide-react";
import { cn } from "@/lib/utils";

export function runRequestedProviderTrace(
  contextSnapshot: Record<string, unknown> | null | undefined,
) {
  if (!contextSnapshot) return false;
  const debug = contextSnapshot.debug;
  return (
    typeof debug === "object" &&
    debug !== null &&
    !Array.isArray(debug) &&
    (debug as Record<string, unknown>).providerTrace === "raw"
  );
}

export function ProviderTraceStatusBadge({
  trace,
  requested = false,
  showOff = false,
  className,
}: {
  trace?: ProviderTraceMetadata | null;
  requested?: boolean;
  showOff?: boolean;
  className?: string;
}) {
  const status = trace?.status;
  const expired = trace
    ? new Date(trace.expiresAt).getTime() <= Date.now()
    : false;
  const label = expired
    ? "Trace 已过期"
    : status === "capturing"
      ? "已启用原始追踪"
      : status === "complete"
        ? "Trace 已捕获"
        : status === "incomplete"
          ? "Trace 不完整"
          : status === "truncated"
            ? "Trace 已截断"
            : status === "expired"
              ? "Trace 已过期"
              : status === "deleted"
                ? "Trace 已删除"
                : requested
                  ? "已请求 Trace"
                  : showOff
                    ? "Trace 已关闭"
                    : null;
  if (!label) return null;
  const warning =
    status === "incomplete" ||
    status === "truncated" ||
    status === "expired" ||
    status === "deleted" ||
    expired;
  const Icon = label === "Trace 已关闭" ? CircleOff : Bug;
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 rounded-md border px-1.5 py-0.5 text-(length:--text-micro) font-medium",
        label === "Trace 已关闭" || label === "Trace 已删除" || label === "Trace 已过期"
          ? "border-border bg-background text-muted-foreground"
          : warning
            ? "border-red-500/30 bg-red-500/10 text-red-700 dark:text-red-300"
            : "border-amber-500/30 bg-amber-500/10 text-amber-800 dark:text-amber-200",
        className,
      )}
      title={
        trace
          ? `${trace.frameCount} 帧 · ${trace.byteCount} 字节 · 过期时间 ${new Date(trace.expiresAt).toLocaleString()}`
          : requested
            ? "此运行请求了敏感的服务商帧捕获。"
            : "此运行已禁用原始服务商帧捕获。"
      }
    >
      <Icon className="h-3 w-3" />
      {label}
    </span>
  );
}
