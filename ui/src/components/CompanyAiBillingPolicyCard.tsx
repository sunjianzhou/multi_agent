import { useState } from "react";
import type { AiBillingPolicy } from "@paperclipai/shared";
import { KeyRound, Lock, ShieldAlert, Sparkles } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { cn } from "../lib/utils";

export interface CompanyAiBillingPolicyCardProps {
  companyName: string;
  policy: AiBillingPolicy;
  onChangePolicy?: (policy: AiBillingPolicy) => void;
  isSaving?: boolean;
  error?: string | null;
  subscriptionSummary?: string;
}

export function CompanyAiBillingPolicyCard({
  companyName,
  policy,
  onChangePolicy,
  isSaving = false,
  error = null,
  subscriptionSummary = "已连接的 ChatGPT / Claude / Gemini 订阅",
}: CompanyAiBillingPolicyCardProps) {
  const [confirmRelax, setConfirmRelax] = useState(false);
  const isLocked = policy === "subscription_only";

  return (
    <Card className="overflow-hidden border-border">
      <CardHeader className="px-5 pt-5 pb-3">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-(length:--text-micro) uppercase tracking-(--tracking-caps) text-muted-foreground">
                AI 计费策略
              </span>
              <Badge
                variant="outline"
                className={cn(
                  isLocked
                    ? "border-(--status-task-done)/40 bg-(--status-task-done)/10 text-(--status-task-done)"
                    : "border-(--status-task-todo)/40 bg-(--status-task-todo)/10 text-(--status-task-todo)",
                )}
              >
                {isLocked ? "仅订阅 · 不使用付费回退" : "允许付费 API 密钥与额度"}
              </Badge>
            </div>
            <CardTitle className="mt-1 text-base">{companyName}</CardTitle>
            <CardDescription className="mt-1">
              控制 Agent 可以绑定或使用哪些 AI 认证与计费方式。在绑定和运行准入时按默认拒绝强制执行。
            </CardDescription>
          </div>
        </div>
      </CardHeader>

      <CardContent className="space-y-4 px-5 pb-5">
        <div className="grid gap-3 sm:grid-cols-2">
          <button
            type="button"
            disabled={isSaving || !onChangePolicy}
            onClick={() => {
              setConfirmRelax(false);
              if (!isLocked) onChangePolicy?.("subscription_only");
            }}
            className={cn(
              "rounded-xl border p-4 text-left transition-colors disabled:opacity-60",
              isLocked
                ? "border-(--status-task-done)/40 bg-(--status-task-done)/5"
                : "border-border hover:border-foreground/30",
            )}
          >
            <div className="flex items-center justify-between">
              <span className="inline-flex items-center gap-1.5 text-sm font-semibold">
                <Lock className="h-4 w-4 text-(--status-task-done)" />
                仅订阅
              </span>
              {isLocked && <Badge variant="secondary">已启用</Badge>}
            </div>
            <p className="mt-1.5 text-xs text-muted-foreground">
              Agent 只能使用已连接的 ChatGPT / Claude 订阅运行。付费 API 密钥、付费 Google 额度以及 Cloud 托管 / OpenRouter 额度均会被阻止。订阅达到限额时运行会按默认拒绝失败，不产生任何超额费用。
            </p>
          </button>

          <button
            type="button"
            disabled={isSaving || !onChangePolicy}
            onClick={() => {
              if (isLocked) {
                setConfirmRelax(true);
              } else {
                onChangePolicy?.("allow_paid");
              }
            }}
            className={cn(
              "rounded-xl border p-4 text-left transition-colors disabled:opacity-60",
              !isLocked
                ? "border-foreground/40 bg-muted/30"
                : "border-border hover:border-foreground/30",
            )}
          >
            <div className="flex items-center justify-between">
              <span className="inline-flex items-center gap-1.5 text-sm font-semibold">
                <KeyRound className="h-4 w-4 text-muted-foreground" />
                允许 API 密钥与托管额度
              </span>
              {!isLocked && <Badge variant="secondary">已启用</Badge>}
            </div>
            <p className="mt-1.5 text-xs text-muted-foreground">
              允许 BYOK API 密钥、Cloud 托管额度和订阅。按量支出由美元预算策略控制。
            </p>
          </button>
        </div>

        {confirmRelax && (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-(--status-task-todo)/40 bg-(--status-task-todo)/10 px-4 py-3 text-xs">
            <span>
              允许付费 API 密钥和托管额度会对此公司启用按量计费。要继续吗？
            </span>
            <div className="flex gap-2">
              <Button
                size="sm"
                variant="outline"
                disabled={isSaving}
                onClick={() => {
                  setConfirmRelax(false);
                  onChangePolicy?.("allow_paid");
                }}
              >
                允许付费计费
              </Button>
              <Button size="sm" variant="ghost" onClick={() => setConfirmRelax(false)}>
                保持锁定
              </Button>
            </div>
          </div>
        )}

        <div className="divide-y divide-border/60 rounded-xl border border-border/70 text-xs">
          <div className="flex items-center justify-between px-4 py-2.5">
            <span className="inline-flex items-center gap-2 text-foreground">
              <Sparkles className="h-3.5 w-3.5 text-(--status-task-done)" />
              {subscriptionSummary}
            </span>
            <Badge variant="outline" className="border-(--status-task-done)/40 bg-(--status-task-done)/10 text-(--status-task-done)">
              已允许
            </Badge>
          </div>
          <div className="flex items-center justify-between px-4 py-2.5">
            <span className="text-muted-foreground">按量计费 API 密钥（OpenAI、Anthropic、Gemini、xAI、DeepSeek）</span>
            <Badge variant="outline" className={cn(isLocked && "border-destructive/40 bg-destructive/10 text-destructive")}>
              {isLocked ? "被策略阻止" : "已允许"}
            </Badge>
          </div>
          <div className="flex items-center justify-between px-4 py-2.5">
            <span className="text-muted-foreground">Cloud 托管 / OpenRouter 试用与付费 Google 额度</span>
            <Badge variant="outline" className={cn(isLocked && "border-destructive/40 bg-destructive/10 text-destructive")}>
              {isLocked ? "被策略阻止" : "已允许"}
            </Badge>
          </div>
        </div>

        {error && (
          <div role="alert" className="flex items-start gap-2.5 rounded-xl border border-destructive/40 bg-destructive/10 px-4 py-3 text-xs">
            <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-destructive" />
            <div className="text-destructive">{error}</div>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
