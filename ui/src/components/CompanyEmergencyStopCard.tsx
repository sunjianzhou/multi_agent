import { useState } from "react";
import type { CompanyStopStatus } from "@paperclipai/shared";
import {
  Activity,
  AlertOctagon,
  AlertTriangle,
  CheckCircle2,
  Loader2,
  OctagonX,
  Play,
  RefreshCw,
  ShieldCheck,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { cn } from "../lib/utils";

export interface CompanyEmergencyStopCardProps {
  companyName: string;
  status: CompanyStopStatus;
  onEmergencyStop?: (reason: string | null) => void;
  onResume?: () => void;
  onRefresh?: () => void;
  isStopping?: boolean;
  isResuming?: boolean;
  isRefreshing?: boolean;
  error?: string | null;
}

function formatUtcTimestamp(value: Date | string | null) {
  if (!value) return null;
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  return date.toISOString().replace("T", " ").replace(/\.\d{3}Z$/, " UTC");
}

function VerificationRow({
  label,
  value,
  ok,
  warning = false,
  loading = false,
  neutral = false,
}: {
  label: string;
  value: string;
  ok: boolean;
  warning?: boolean;
  loading?: boolean;
  neutral?: boolean;
}) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 text-xs">
      <span className="text-muted-foreground">{label}</span>
      <span className="inline-flex items-center gap-1.5 font-medium tabular-nums">
        {loading ? (
          <Loader2 className="h-3.5 w-3.5 animate-spin text-(--status-task-todo)" />
        ) : warning ? (
          <AlertTriangle className="h-3.5 w-3.5 text-(--status-task-todo)" />
        ) : neutral ? (
          <Activity className="h-3.5 w-3.5 text-muted-foreground" />
        ) : ok ? (
          <CheckCircle2 className="h-3.5 w-3.5 text-(--status-task-done)" />
        ) : (
          <AlertOctagon className="h-3.5 w-3.5 text-destructive" />
        )}
        <span className={cn(warning && "text-(--status-task-todo)")}>{value}</span>
      </span>
    </div>
  );
}

export function CompanyEmergencyStopCard({
  companyName,
  status,
  onEmergencyStop,
  onResume,
  onRefresh,
  isStopping = false,
  isResuming = false,
  isRefreshing = false,
  error = null,
}: CompanyEmergencyStopCardProps) {
  const [confirming, setConfirming] = useState(false);
  const [reasonDraft, setReasonDraft] = useState(status.stopReason ?? "");

  const isStopped = status.emergencyStopped;
  const isOtherNonActive = !status.emergencyStopped && status.admissionBlocked;
  const isVerified = isStopped && status.verifiedStopped;
  const hasUnconfirmedLeases = isStopped && !isVerified && status.unconfirmedLeases.length > 0 && status.activeRuns === 0;
  const isDraining = isStopping || (isStopped && !isVerified && !hasUnconfirmedLeases);
  const queuedTotal = status.queuedRuns + status.scheduledRetryRuns;
  const activeWorkTotal = status.activeRuns + status.activeBrowserSessions;
  const stoppedAtFormatted = formatUtcTimestamp(status.stoppedAt);

  return (
    <div className="space-y-4">
      {isStopped && (
        <div
          role="alert"
          className={cn(
            "flex flex-wrap items-center justify-between gap-3 rounded-xl border px-4 py-3",
            isVerified
              ? "border-(--status-task-done)/40 bg-(--status-task-done)/10"
              : hasUnconfirmedLeases
                ? "border-(--status-task-todo)/40 bg-(--status-task-todo)/10"
                : "border-destructive/40 bg-destructive/10",
          )}
        >
          <div className="flex items-start gap-2.5">
            {isVerified ? (
              <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-(--status-task-done)" />
            ) : isDraining ? (
              <Loader2 className="mt-0.5 h-4 w-4 shrink-0 animate-spin text-destructive" />
            ) : (
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-(--status-task-todo)" />
            )}
            <div>
              <div className="text-sm font-semibold">
                {isVerified
                  ? "公司已停止——已确认零活跃运行、租约和沙箱"
                  : isDraining
                    ? "紧急停止进行中——正在取消运行并终止沙箱…"
                    : `公司已停止——${status.unconfirmedLeases.length} 个提供商沙箱终止回执仍未确认`}
              </div>
              <div className="mt-0.5 text-xs text-muted-foreground">
                跨重启持久生效{stoppedAtFormatted ? `，自 ${stoppedAtFormatted} 起` : ""}
                {status.stopReason ? ` · 原因：${status.stopReason}` : ""}
              </div>
            </div>
          </div>

          {onResume && (
            <Button
              size="sm"
              variant="outline"
              onClick={onResume}
              disabled={isStopping || isResuming}
            >
              <Play className="mr-1.5 h-3.5 w-3.5" />
              {isResuming ? "恢复中…" : "恢复公司"}
            </Button>
          )}
        </div>
      )}

      <Card className="overflow-hidden border-border">
        <CardHeader className="px-5 pt-5 pb-3">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <div className="flex items-center gap-2">
                <span className="text-(length:--text-micro) uppercase tracking-(--tracking-caps) text-muted-foreground">
                  执行急停开关
                </span>
                <Badge
                  variant="outline"
                  className={cn(
                    !status.admissionBlocked
                      ? "border-(--status-task-done)/40 bg-(--status-task-done)/10 text-(--status-task-done)"
                      : isVerified
                        ? "border-border bg-muted text-foreground"
                        : "border-destructive/40 bg-destructive/10 text-destructive",
                  )}
                >
                  {!status.admissionBlocked
                    ? "运行中"
                    : isOtherNonActive
                      ? status.companyStatus === "archived"
                        ? "已归档"
                        : `已暂停（${status.pauseReason ?? "手动"}）`
                      : isDraining
                        ? "停止中…"
                        : isVerified
                          ? "已确认停止"
                          : `已停止（${status.unconfirmedLeases.length} 个未确认）`}
                </Badge>
              </div>
              <CardTitle className="mt-1 text-base">{companyName}</CardTitle>
              <CardDescription className="mt-1">
                阻止所有新的启动和重试，取消排队中与运行中的工作，终止活跃的 Daytona 沙箱，并保持 UI 在线以便你核验停止证明。
              </CardDescription>
            </div>

            {!isStopped && !isOtherNonActive && !confirming && onEmergencyStop && (
              <Button variant="destructive" size="sm" onClick={() => setConfirming(true)} disabled={isStopping}>
                <OctagonX className="mr-1.5 h-4 w-4" />
                紧急停止
              </Button>
            )}
          </div>
        </CardHeader>

        <CardContent className="space-y-4 px-5 pb-5">
          {confirming && onEmergencyStop && (
            <div className="space-y-3 rounded-xl border border-destructive/40 bg-destructive/5 p-4">
              <div className="flex items-center gap-2 text-sm font-semibold text-destructive">
                <AlertOctagon className="h-4 w-4" />
                确认立即紧急停止
              </div>
              <p className="text-xs text-muted-foreground">
                这会立即阻止所有手动、计划、Webhook 和重试启动，取消{" "}
                <strong>{activeWorkTotal} 个活跃</strong>和 <strong>{queuedTotal} 个排队中</strong>的运行，并终止{" "}
                <strong>{status.liveProviderSandboxes} 个活跃沙箱</strong>。在你点击恢复之前，公司会跨重启保持停止状态。
              </p>
              <Input
                value={reasonDraft}
                onChange={(e) => setReasonDraft(e.target.value)}
                placeholder="可选的审计原因（例如：试点停止核验）"
              />
              <div className="flex flex-wrap gap-2">
                <Button
                  variant="destructive"
                  size="sm"
                  disabled={isStopping}
                  onClick={() => {
                    setConfirming(false);
                    onEmergencyStop(reasonDraft.trim() || null);
                  }}
                >
                  {isStopping ? "停止中…" : "立即停止所有工作"}
                </Button>
                <Button variant="outline" size="sm" onClick={() => setConfirming(false)} disabled={isStopping}>
                  取消
                </Button>
              </div>
            </div>
          )}

          {error && (
            <div role="alert" className="rounded-lg border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs text-destructive">
              {error}
            </div>
          )}

          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <div className="text-xs font-medium text-muted-foreground">
                实时停止核验证明
              </div>
              {onRefresh && (
                <Button size="sm" variant="outline" className="h-7 text-xs" onClick={onRefresh} disabled={isRefreshing}>
                  <RefreshCw className={cn("mr-1.5 h-3 w-3", isRefreshing && "animate-spin")} />
                  {hasUnconfirmedLeases ? "重新检查租约" : "刷新证明"}
                </Button>
              )}
            </div>

            <div className="divide-y divide-border/60 rounded-xl border border-border/70">
              <VerificationRow
                label="准入闸门（手动、计划、Webhook、重试）"
                value={status.admissionBlocked ? "已阻止 · 已持久保存到 Postgres" : "正在接受工作"}
                ok={status.admissionBlocked}
                neutral={!status.admissionBlocked}
              />
              <VerificationRow
                label="排队中及计划重试的运行"
                value={queuedTotal === 0 ? "0 个排队" : `${status.queuedRuns} 个排队 · ${status.scheduledRetryRuns} 个重试`}
                ok={queuedTotal === 0}
                neutral={!isStopped}
              />
              <VerificationRow
                label="活跃心跳运行与会话"
                value={activeWorkTotal === 0 ? "0 个活跃" : `${status.activeRuns} 个运行 · ${status.activeBrowserSessions} 个浏览器`}
                ok={activeWorkTotal === 0}
                loading={isDraining && activeWorkTotal > 0}
                neutral={!isStopped}
              />
              <VerificationRow
                label="原生 Runner 控制器租约"
                value={status.activeControllerLeases === 0 ? "0 个活跃 · 全部已终结" : `已持有 ${status.activeControllerLeases} 个`}
                ok={status.activeControllerLeases === 0}
                loading={isDraining && status.activeControllerLeases > 0}
                neutral={!isStopped}
              />
              <VerificationRow
                label="提供商沙箱（Daytona environment_leases）"
                value={
                  status.unconfirmedLeases.length === 0
                    ? `0 个存活 · ${status.terminationReceipts} 个终止回执`
                    : hasUnconfirmedLeases
                      ? `${status.unconfirmedLeases.length} 个未确认 · ${status.terminationReceipts} 个回执`
                      : `${status.liveProviderSandboxes} 个存活`
                }
                ok={status.unconfirmedLeases.length === 0}
                warning={hasUnconfirmedLeases}
                loading={isDraining && status.unconfirmedLeases.length > 0}
                neutral={!isStopped}
              />
            </div>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
