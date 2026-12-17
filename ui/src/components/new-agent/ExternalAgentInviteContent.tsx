import { useId } from "react";
import { AGENT_ROLES, AGENT_ROLE_LABELS } from "@paperclipai/shared";
import type { MuseInvitationDraft } from "@/lib/muse-invitation-draft";
import { Input } from "../ui/input";
import { Link } from "@/lib/router";
import { ArrowLeft, Bot, Check, Circle, CircleAlert, Loader2 } from "lucide-react";
import { AdapterMark } from "../AdapterMark";
import { AgentSetupPrompt } from "../AgentSetupPrompt";
import { Button } from "../ui/button";
import { DialogDescription, DialogTitle } from "../ui/dialog";
import { cn } from "@/lib/utils";

export type ExternalAgentPreset = "dot" | "grok_bot" | "muse" | "hermes" | "other";
export type DotConnectionState = {
  phase: "waiting" | "connected" | "subscribed" | "testing" | "finishing" | "ready";
  problem?: "event_timeout" | "prompt_unavailable" | "offline" | "agent_unavailable";
};

const presets = [
  { id: "dot", name: "Dot", adapter: "openai_dot", description: "ChatGPT 中的 Dot" },
  { id: "grok_bot", name: "Grok Bot", adapter: "grok_bot", description: "Grok 中已有的 Bot" },
  { id: "muse", name: "Muse — Personal agent", adapter: "muse", description: "你在 muse.ai 的个人 Muse" },
  { id: "hermes", name: "Hermes", adapter: "hermes_gateway", description: "已有的 Hermes Agent" },
  { id: "other", name: "Other", adapter: "http", description: "任何能连接到 Paperclip 的 Agent" },
] as const;

export function ExternalAgentPresetPicker({ onSelect, dotDisabledReason, grokDisabledReason, museEnabled = false }: { onSelect: (preset: ExternalAgentPreset) => void; dotDisabledReason?: string; grokDisabledReason?: string; museEnabled?: boolean }) {
  return <div className={cn("grid grid-cols-2 gap-3", !museEnabled && "sm:grid-cols-4")}>
    {presets.filter(preset => preset.id !== "muse" || museEnabled).map(preset => <button
      key={preset.id}
      type="button"
      onClick={() => onSelect(preset.id)}
      disabled={preset.id === "dot" && !!dotDisabledReason || preset.id === "grok_bot" && !!grokDisabledReason}
      title={preset.id === "dot" ? dotDisabledReason : preset.id === "grok_bot" ? grokDisabledReason : undefined}
      className="flex aspect-square flex-col items-center justify-center gap-3 rounded-lg border border-border bg-card px-3 py-4 text-center transition-colors disabled:opacity-50 hover:bg-accent/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
    >
      <AdapterMark type={preset.adapter} className="size-8" />
      <span className="text-sm font-medium">{preset.name}</span>
      <span className="sr-only">{preset.description}</span>
    </button>)}
  </div>;
}

const checks = [
  { title: "已连接到 Paperclip", description: "你的 Dot 已连接到此 Agent。" },
  { title: "已启用任务更新", description: "你的 Dot 已订阅新分配和消息。" },
  { title: "已确认测试事件", description: "你的 Dot 已收到测试并向 Paperclip 回复。" },
];

/** Controlled by server evidence in the invite controller, never by copying a prompt. */
export function DotConnectionChecks({ state }: { state: DotConnectionState }) {
  const completed = { waiting: 0, connected: 1, subscribed: 2, testing: 2, finishing: 3, ready: 3 }[state.phase];
  const message = state.problem === "agent_unavailable" ? "连接检查已通过，但此 Agent 无法接收任务。请在 Paperclip 中解决该 Agent 的设置阻碍。"
    : state.problem === "offline" ? "连接更新已暂停。请重新连接以检查最新状态。"
    : state.problem === "prompt_unavailable" ? "此设置提示已在另一个窗口中被替换。请创建新的提示以继续。"
    : state.problem === "event_timeout" ? "你的 Dot 已连接，但尚未确认测试事件。请让它检查 Paperclip 后重试。"
    : state.phase === "finishing" ? "你的 Dot 已确认测试事件。Paperclip 正在完成 Agent 设置。"
    : state.phase === "ready" ? "你的 Dot 已准备好接收任务。消息可以双向传递。"
    : state.phase === "waiting" ? "正在等待你的 Dot。更新会自动显示在这里。"
    : state.phase === "connected" ? "你的 Dot 已连接。等待其启用任务更新。"
    : "正在等待你的 Dot 确认测试事件。不会创建任何任务。";
  return <section aria-label="Dot 连接检查" className="space-y-4">
    <ol className="space-y-4">
      {checks.map((check, index) => {
        const done = index < completed;
        const failed = index === completed && state.problem === "event_timeout";
        const active = index === completed && !state.problem;
        const Icon = done ? Check : failed ? CircleAlert : active ? Loader2 : Circle;
        return <li key={check.title} className="flex items-start gap-3" aria-current={active ? "step" : undefined}>
          <span className={cn("flex size-6 shrink-0 items-center justify-center rounded-full", done ? "bg-accent text-foreground" : failed ? "text-destructive" : "text-muted-foreground")}>
            <Icon className={cn("size-4", active && "animate-spin motion-reduce:animate-none")} />
          </span>
          <div className="min-w-0 pt-0.5">
            <p className={cn("text-sm", done || active || failed ? "font-medium" : "text-muted-foreground")}>
              {check.title}<span className="sr-only">{done ? "：已完成" : failed ? "：需要处理" : active ? "：进行中" : "：等待中"}</span>
            </p>
            {done && <p className="mt-1 text-xs leading-relaxed text-muted-foreground">{check.description}</p>}
          </div>
        </li>;
      })}
    </ol>
    <p role={state.problem && state.problem !== "prompt_unavailable" ? "alert" : "status"} aria-live="polite" className={cn("text-sm leading-relaxed", state.problem && state.problem !== "prompt_unavailable" ? "text-destructive" : "text-muted-foreground")}>{message}</p>
  </section>;
}

export type MuseConnectionState = {
  paired: boolean;
  receiverDetected: boolean;
  backgroundReplyVerified: boolean;
  ready: boolean;
  finishing?: boolean;
  testing?: boolean;
  problem?: "no_recent_response" | "prompt_unavailable" | "offline" | "agent_unavailable" | "disconnected" | "disabled" | "connection_expired";
};

/** Receiver contact is separate from an authenticated, independent worker reply. */
export function MuseConnectionChecks({ state }: { state: MuseConnectionState }) {
  const milestones = [
    { title: "已与 Paperclip 配对", done: state.paired, description: "Paperclip 已授权限定范围的 Muse Agent 连接。" },
    { title: "已检测到接收方", done: state.receiverDetected, description: "Paperclip 已观察到公开的接收方检查。只有经过认证的回复才能确认 Muse 可以工作。" },
    { title: "已验后台回复", done: state.backgroundReplyVerified, description: "Muse 已回复独立的背景测试。" },
  ];
  const checksPassed = milestones.every(item => item.done);
  const message = state.problem === "offline" ? "连接更新已暂停。请刷新以检查最新证据。"
    : state.problem === "disconnected" ? "已断开。以下是最后观察到的连接检查结果。检测器清理和 Worker 停止证据另行记录。"
    : state.problem === "connection_expired" ? "此 Muse 连接已过期。请使用新的设置提示重新连接 Muse。之前的检查不会恢复访问权限。"
    : state.problem === "disabled" ? "Muse 已禁用。以下是最后观察到的连接检查结果；无法开始新工作。"
    : state.problem === "prompt_unavailable" ? "此设置提示已被替换或过期。请创建新的提示以继续。"
    : state.problem === "agent_unavailable" ? "连接检查已通过。请先解决此 Agent 的设置或审批阻碍，再分配任务。"
    : state.problem === "no_recent_response" ? "近期没有响应。请打开 Muse 检查当前对话和主机名权限，然后再次测试。无响应并不代表存在权限问题。"
    : state.testing ? "正在等待 Muse 回复当前的背景测试。"
    : checksPassed && state.ready ? "Muse 已准备好接收任务。所有连接检查和 Agent 设置均已通过。"
    : checksPassed ? "所有连接检查均已通过。Paperclip 正在完成 Agent 设置。"
    : !state.paired ? "正在等待 Muse 配对。请将设置提示复制到当前的 Muse 对话中。"
    : !state.receiverDetected ? "Muse 已配对。正在等待首次持久化的接收方联系。"
    : "已检测到接收方。正在等待 Muse 回复背景测试。";
  return <section aria-label="Muse 连接检查" className="space-y-4">
    <ol className="space-y-4">
      {milestones.map(item => <li key={item.title} className="flex items-start gap-3">
        <span className={cn("flex size-6 shrink-0 items-center justify-center rounded-full", item.done ? "bg-accent text-foreground" : "text-muted-foreground")}>
          {item.done ? <Check className="size-4" /> : <Circle className="size-4" />}
        </span>
        <div className="min-w-0 pt-0.5">
          <p className={cn("text-sm", item.done ? "font-medium" : "text-muted-foreground")}>
            {item.title}<span className="sr-only">{item.done ? "：已完成" : "：等待中"}</span>
          </p>
          {item.done && <p className="mt-1 text-xs leading-relaxed text-muted-foreground">{item.description}</p>}
        </div>
      </li>)}
    </ol>
    <p role="status" aria-live="polite" className="text-sm leading-relaxed text-muted-foreground">{message}</p>
  </section>;
}

/** Shared presentation for the invitation flow. The caller owns invitations and watching. */
export function ExternalAgentInviteContent({
  preset, prompt, companyName, connection, onSelect, onBack, onClose, onCopied, onRetry, onNewPrompt,
  dotDisabledReason, grokDisabledReason, busy = false, error, approvalHref, museEnabled = false, museConnection, museDraft, onMuseDraftChange, onMuseContinue,
}: {
  museEnabled?: boolean;
  museConnection?: MuseConnectionState;
  museDraft?: MuseInvitationDraft;
  onMuseDraftChange?: (draft: MuseInvitationDraft) => void;
  onMuseContinue?: () => void;
  dotDisabledReason?: string;
  grokDisabledReason?: string;
  busy?: boolean;
  error?: string;
  approvalHref?: string;
  preset: ExternalAgentPreset | null;
  prompt: string;
  companyName: string;
  connection: DotConnectionState;
  onSelect: (preset: ExternalAgentPreset) => void;
  onBack: () => void;
  onClose: () => void;
  onCopied: () => void;
  onRetry: () => void;
  onNewPrompt: () => void;
}) {
  const detailsId = useId();
  const muse = preset === "muse";
  const museDetails = muse && !!museDraft;
  const museAwaitingInvitation = muse && !museDetails && !museConnection && !approvalHref;
  const museReady = muse && !!museConnection?.ready && museConnection.paired && museConnection.receiverDetected && museConnection.backgroundReplyVerified && !museConnection.problem && !museConnection.testing;
  const provider = presets.find(item => item.id === preset);
  const dot = preset === "dot";
  const ready = museReady || (dot && connection.phase === "ready" && !connection.problem);
  const connecting = dot && connection.phase !== "waiting";
  const progressLabel = connection.problem === "agent_unavailable" ? "Agent 不可用"
    : connection.problem === "offline" ? "更新已暂停"
    : connection.problem === "event_timeout" ? "需要处理"
    : connection.phase === "finishing" ? "正在完成设置…"
    : connection.phase === "connected" ? "正在连接…" : "正在确认连接…";
  return <>
    <div className="min-h-0 space-y-6 overflow-y-auto px-6 pb-6 pt-8 sm:px-8">
      <div className="space-y-3 pr-5">
        {muse && <Button variant="ghost" size="sm" onClick={onBack}><ArrowLeft className="size-4" />返回</Button>}
        {provider && <AdapterMark type={provider.adapter} className="size-10" />}
        <div className="space-y-2">
          <DialogTitle className="text-xl font-semibold tracking-tight">
            {!provider ? "邀请外部 Agent" : muse ? ready ? "Muse 已连接" : museDetails || museAwaitingInvitation ? "邀请你的 Muse" : "连接你的 Muse" : dot ? ready ? "你的 Dot 已连接" : "连接你的 Dot" : preset === "hermes" ? "邀请你的 Hermes Agent" : "邀请你的 Agent"}
          </DialogTitle>
          <DialogDescription className="text-sm leading-relaxed">
            {!provider ? `将你正在使用的 Agent 接入 ${companyName}。`
              : muse ? museDetails ? `为你在 ${companyName} 中的个人 Muse 指定名称和角色。`
              : museAwaitingInvitation ? "Muse 需要已认证的 Paperclip 实例（具有公开 HTTPS URL）和组织运营者账户。"
              : ready ? `Muse 可以接收分配并与 ${companyName} 协作。`
              : !prompt && !museConnection?.paired ? "我们正在检查此实例是否可以准备 Muse 设置。"
              : "将设置提示粘贴到当前的 Muse 对话中。若 Muse 提示，请完成 Connect Paperclip，然后批准此 Paperclip 主机名。Muse 会将连接凭据保存在其安全保险库中。主机名权限适用于后续请求。"
              : ready ? `你的 Dot 现在可以接收分配并与 ${companyName} 协作。`
              : connection.problem === "agent_unavailable" ? "你的 Dot 已连接。此 Agent 必须在 Paperclip 中可用才能接收分配。"
              : connection.phase === "finishing" ? "你的 Dot 已连接并确认任务更新。Paperclip 正在准备分配任务。"
              : connecting ? "你的 Dot 已连接。我们正在检查任务更新是否可以双向传递。"
              : dot ? "复制设置提示并发送给 ChatGPT 中的 Dot。Dot 会自行连接；我们会在此等待。"
              : `复制邀请提示并发送给${preset === "hermes" ? " Hermes " : "你的 "}Agent。待其准备就绪后，在 Paperclip 中批准其加入请求。`}
          </DialogDescription>
        </div>
      </div>
      {error && <div role="alert" className="space-y-3 text-sm text-destructive"><p>{error}</p>{!museAwaitingInvitation && <Button variant="outline" disabled={busy} onClick={onRetry}>重试</Button>}</div>}
      {!provider ? <><ExternalAgentPresetPicker onSelect={onSelect} dotDisabledReason={dotDisabledReason} grokDisabledReason={grokDisabledReason} museEnabled={museEnabled} />
        {dotDisabledReason && <p className="text-sm text-muted-foreground">{dotDisabledReason}</p>}{grokDisabledReason && grokDisabledReason !== dotDisabledReason && <p className="text-sm text-muted-foreground">{grokDisabledReason}</p>}</>
        : approvalHref ? <p className="text-sm text-muted-foreground">需要组织管理员批准此 Agent 后，{muse ? "Muse" : "Dot"} 才能连接。审批后此页面会自动更新。</p>
        : museAwaitingInvitation ? busy ? <p role="status" className="text-sm text-muted-foreground">正在加载 Muse 邀请…</p> : null
        : muse && busy && !museDetails && !prompt && !museConnection?.paired ? <p role="status" className="text-sm text-muted-foreground">正在加载 Muse 设置…</p>
        : museDetails ? <form id={detailsId} className="space-y-4" onSubmit={event => { event.preventDefault(); if (museDraft.name.trim() && !busy) onMuseContinue?.(); }}>
          <div className="space-y-2">
            <label htmlFor={`${detailsId}-name`} className="text-sm font-medium">Agent 名称</label>
            <Input id={`${detailsId}-name`} disabled={busy} autoFocus maxLength={100} value={museDraft.name} placeholder="Muse" onChange={event => onMuseDraftChange?.({ ...museDraft, name: event.target.value })} />
          </div>
          <div className="space-y-2">
            <label htmlFor={`${detailsId}-role`} className="text-sm font-medium">角色</label>
            <select id={`${detailsId}-role`} disabled={busy} className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm" value={museDraft.role} onChange={event => {
              const role = AGENT_ROLES.find(value => value === event.target.value);
              if (role) onMuseDraftChange?.({ ...museDraft, role });
            }}>{AGENT_ROLES.map(role => <option key={role} value={role}>{AGENT_ROLE_LABELS[role]}</option>)}</select>
          </div>
          <p className="text-xs text-muted-foreground">Muse 使用其自身已批准的工具。Paperclip 无法获取提供方的用量和成本。</p>
        </form>
        : muse && museConnection ? <>
          <MuseConnectionChecks state={museConnection} />
          {museConnection.problem === "no_recent_response" && <Button variant="outline" disabled={busy} onClick={onRetry}>测试后台回复</Button>}
          {museConnection.problem === "offline" && <Button variant="outline" disabled={busy} onClick={onRetry}>刷新连接</Button>}
          {!museConnection.paired && <a href="https://muse.ai" target="_blank" rel="noopener noreferrer" className="inline-flex text-sm text-foreground underline underline-offset-4">打开 Muse</a>}
          <p className="text-xs text-muted-foreground">接收方联系会分批持久化，可能有所延迟。设置过程绝不会创建任务。提供方的用量和成本不可用。</p>
        </>
        : busy && !prompt && connection.phase === "waiting" ? <p role="status" className="text-sm text-muted-foreground">正在准备你的邀请…</p> : dot ? <>
        <div className="border-t pt-6"><DotConnectionChecks state={connection} />
          {connection.phase === "waiting" && <p className="mt-4 text-xs text-muted-foreground">Dot 使用你的 OpenAI 账户。提供方的用量和成本不会报告给 Paperclip。</p>}</div>
        {connection.problem === "event_timeout" && <Button variant="outline" disabled={busy} onClick={onRetry}>重试测试事件</Button>}
        {connection.problem === "offline" && <Button variant="outline" disabled={busy} onClick={onRetry}>重新连接更新</Button>}
      </> : <p className="text-sm leading-relaxed text-muted-foreground">邀请中已包含你的 Agent 加入 {companyName} 所需的全部内容。你可以在授权前审核其请求。</p>}
    </div>
    <div className="flex items-center justify-between gap-3 border-t px-6 py-4 sm:px-8">
      <div className="flex items-center gap-2">
        <Button variant="ghost" onClick={muse ? onClose : provider ? onBack : onClose}>
          {provider && !muse && <ArrowLeft className="size-4" />}{muse ? ready ? "关闭" : "保存并退出" : provider ? "返回" : "取消"}
        </Button>
      </div>
      {provider && (approvalHref ? <Button asChild><Link to={approvalHref} onClick={onClose}>查看审批</Link></Button>
        : museDetails ? <Button type="submit" form={detailsId} disabled={busy || !museDraft.name.trim()}>{busy ? "正在准备…" : "继续"}</Button>
        : ready ? <Button onClick={onClose}>完成</Button>
        : museAwaitingInvitation ? <Button disabled={busy} onClick={onRetry}>{busy ? "正在加载设置…" : "刷新设置"}</Button>
        : muse ? museConnection?.problem === "disconnected" || museConnection?.problem === "connection_expired" ? <Button disabled={busy} onClick={onNewPrompt}>重新连接 Muse</Button>
          : museConnection?.problem === "prompt_unavailable" ? <Button disabled={busy} onClick={onNewPrompt}>创建新提示</Button>
          : !museConnection?.paired && prompt ? <AgentSetupPrompt key={prompt} prompt={prompt} label="复制设置提示" title="连接你的 Muse" agent={{ name: "Muse", icon: <Bot className="size-5" /> }} description="将此完整提示发送到当前的 Muse 对话。" align="end" className="min-w-0 shrink" onCopied={onCopied} />
          : busy ? <Button disabled>正在准备…</Button>
          : <Button asChild><a href="https://muse.ai" target="_blank" rel="noopener noreferrer">打开 Muse</a></Button>
        : connecting ? <Button disabled aria-live="polite">
          {!connection.problem && <Loader2 className="size-4 animate-spin motion-reduce:animate-none" aria-hidden="true" />}
          {progressLabel}
        </Button>
        : dot && connection.problem === "prompt_unavailable" ? <Button disabled={busy} onClick={onNewPrompt}>创建新提示</Button>
        : !prompt || busy ? <Button disabled>{busy ? "正在准备…" : "正在等待 Dot…"}</Button>
        : <AgentSetupPrompt
          key={preset}
          prompt={prompt}
          label={dot ? "复制设置提示" : "复制邀请提示"}
          title={dot ? "连接你的 Dot" : "邀请你的 Agent"}
          description={dot ? "将此完整提示发送给 ChatGPT 中的 Dot。" : "将此完整提示发送给你的 Agent。"}
          agent={dot ? { name: "Dot", src: "/brands/adapters/openai-dot.svg" } : undefined}
          align="end"
          className="min-w-0 shrink"
          onCopied={onCopied}
        />)}
    </div>
  </>;
}
