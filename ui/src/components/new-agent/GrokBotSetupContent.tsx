import { useId } from "react";
import { Check, Circle, Loader2 } from "lucide-react";
import { AGENT_ROLES, type CreateGrokInvitation, type DotPairing, type GrokConnection } from "@paperclipai/shared";
import { AdapterMark } from "../AdapterMark";
import { AgentSetupPrompt } from "../AgentSetupPrompt";
import { Button, buttonVariants } from "../ui/button";
import { CopyText } from "../CopyText";
import { Input } from "../ui/input";
import { NativeSelect } from "../ui/select";
import { DialogDescription, DialogTitle } from "../ui/dialog";
import { buildGrokAccessPrompt, buildGrokRoutinePrompt } from "@/lib/grok-bot-setup-prompt";
import { Link } from "@/lib/router";

export type GrokSetupStep = 0 | 1 | 2 | 3;
export interface GrokBotSetupContentProps {
  step: GrokSetupStep; companyName: string; details: CreateGrokInvitation;
  created: boolean; loading?: boolean; busy?: boolean; error?: string;
  managers: Array<{ id: string; name: string }>;
  connection?: GrokConnection; pairing: DotPairing | null; approvalHref?: string;
  webhookUrl: string; webhookKey: string; editingCredentials?: boolean;
  onEditCredentials?: () => void;
  onDetails: (details: CreateGrokInvitation) => void;
  onCredentials: (url: string, key: string) => void;
  onBack: () => void; onExit: () => void; onNext: () => void; onRetry: () => void;
}
const steps = ["识别 Bot", "连接访问", "启用分配", "验证"];
export function GrokBotSetupContent(p: GrokBotSetupContentProps) {
  const pairingCodeId = useId();
  const binding = p.connection?.binding;
  const routine = binding?.routine;
  const exchange = routine?.lastExchange;
  const delivered = exchange?.status === "accepted" || exchange?.status === "acknowledged";
  const replied = !!routine?.verified && exchange?.status === "acknowledged";
  const ready = replied && p.connection?.agentLifecycleState === "ready" && !!p.connection.canConfigureConnection && !routine?.recoveryNeeded;
  const pending = exchange && ["prepared", "sending", "accepted"].includes(exchange.status) && Date.parse(exchange.expiresAt) > Date.now();
  const nextDisabled = p.busy || p.loading || !!p.approvalHref
    || p.step === 0 && (!p.details.name.trim() || !p.details.botName.trim())
    || p.step === 1 && !binding?.connected
    || p.step === 2 && ((!routine?.configured || p.editingCredentials) && (!p.webhookUrl || !p.webhookKey))
    || p.step === 3 && !ready && (!!pending || !!routine?.recoveryNeeded || !!replied);
  return <>
    <div className="min-h-0 space-y-6 overflow-y-auto px-6 pb-6 pt-8 sm:px-8">
      <div className="space-y-3 pr-5">
        <AdapterMark type="grok_bot" className="size-10" />
        <DialogTitle className="text-xl font-semibold tracking-tight">{ready ? "你的 Grok Bot 已连接" : "连接你的 Grok Bot"}</DialogTitle>
        <DialogDescription className="text-sm leading-relaxed">{ready ? `${p.details.botName} 可以接收分配并与 ${p.companyName} 协作。` : `将现有 Bot 接入 ${p.companyName}。它仍继续在 Grok Bot 中运行。`}</DialogDescription>
      </div>
      <ol aria-label="Grok Bot 设置" className="grid grid-cols-2 gap-2 text-xs text-muted-foreground sm:grid-cols-4">
        {steps.map((label, index) => <li key={label} aria-current={p.step === index ? "step" : undefined} className={p.step === index ? "font-medium text-foreground" : ""}>{index + 1}. {label}</li>)}
      </ol>
      {p.error && <div role="alert" className="space-y-2 text-sm text-destructive"><p>{p.error}</p><Button variant="outline" disabled={p.busy} onClick={p.onRetry}>重试</Button></div>}
      {p.loading ? <p role="status" className="text-sm text-muted-foreground">正在恢复已保存的设置…</p> : p.approvalHref ? <p className="text-sm text-muted-foreground">需要组织管理员批准此 Agent。设置已保存，审批后将自动继续。</p> : <>
        {p.step === 0 && <div className="space-y-4">
          <label className="block space-y-2 text-sm"><span>Paperclip 名称</span><Input value={p.details.name} disabled={p.created} onChange={e => p.onDetails({ ...p.details, name: e.target.value })} autoComplete="off" maxLength={100} /></label>
          <label className="block space-y-2 text-sm"><span>Grok 中的 Bot 名称</span><Input value={p.details.botName} disabled={p.created} onChange={e => p.onDetails({ ...p.details, botName: e.target.value })} autoComplete="off" maxLength={100} /></label>
          <p className="text-xs text-muted-foreground">请使用 Grok Bot 桌面应用中显示的名称。Bot 网页链接可能已失效。</p>
          <label className="block space-y-2 text-sm"><span>角色</span><NativeSelect disabled={p.created} value={p.details.role ?? "general"} onChange={e => p.onDetails({ ...p.details, role: e.target.value as CreateGrokInvitation["role"] })}>{AGENT_ROLES.map(role => <option key={role} value={role}>{role.replaceAll("_", " ")}</option>)}</NativeSelect></label>
          <label className="block space-y-2 text-sm"><span>负责人</span><NativeSelect disabled={p.created} value={p.details.reportsTo ?? ""} onChange={e => p.onDetails({ ...p.details, reportsTo: e.target.value || null })}><option value="">无负责人</option>{p.managers.map(manager => <option key={manager.id} value={manager.id}>{manager.name}</option>)}</NativeSelect></label>
        </div>}
        {p.step === 1 && <div className="space-y-4 text-sm">
          <p>将连接说明复制到 Bot 的对话中。添加自定义 MCP 插件并完成浏览器授权。</p>
          {p.connection?.resourceUrl && <AgentSetupPrompt prompt={buildGrokAccessPrompt(p.connection.resourceUrl, p.details.botName)} label="复制连接说明" title="连接 Paperclip 访问" description="将这些说明发送给你的 Bot。配对码只保留在你的浏览器中。" />}
          {!binding?.connected && p.pairing && <div className="space-y-2">
            <label htmlFor={pairingCodeId}>一次性配对码</label>
            <div className="flex items-center gap-2">
              <Input id={pairingCodeId} value={p.pairing.pairingCode} readOnly type="password" autoComplete="off" />
              <CopyText text={p.pairing.pairingCode} ariaLabel="复制配对码" className={buttonVariants({ variant: "outline", size: "sm" })}>复制配对码</CopyText>
            </div>
            <p className="text-xs text-muted-foreground">请将此代码复制到 Paperclip 的授权页面。不要将其粘贴到 Bot 对话中。过期时间：{new Date(p.pairing.expiresAt).toLocaleTimeString()}。</p>
          </div>}
          <p role="status" aria-live="polite" className="text-muted-foreground">{binding?.connected ? "Agent 访问已连接。" : "正在等待授权。此连接以指定 Agent 的身份工作。"}</p>
          <p className="text-xs text-muted-foreground">Grok 插件是账户级别的。关联一个 Bot 不会将其凭据与账户中的其他 Bot 隔离。</p>
        </div>}
        {p.step === 2 && <div className="space-y-4 text-sm">
          <p>请让 Bot 创建一个仅 webhook 的例行任务，然后在桌面应用中打开其 Webhook 面板。</p>
          {binding && <AgentSetupPrompt prompt={buildGrokRoutinePrompt(binding.id, p.details.botName)} label="复制例行任务说明" title="启用分配" description="将此项发送给已连接的 Bot。当 Paperclip 工作发生变化时，该例行任务会唤醒它。" />}
          <p className="text-xs text-muted-foreground">如果点击例行任务没有反应，请使用 Bot 提供的“Webhook URL”导航链接。</p>
          {routine?.configured && !p.editingCredentials && !p.webhookUrl && !p.webhookKey ? <div className="space-y-2"><p role="status" className="text-muted-foreground">例行任务凭据已保存。请继续验证双向通信。</p>{p.onEditCredentials && <Button variant="outline" onClick={p.onEditCredentials} disabled={p.busy}>替换例行任务凭据</Button>}</div> : <>
            <label className="block space-y-2"><span>Webhook URL</span><Input value={p.webhookUrl} onChange={e => p.onCredentials(e.target.value, p.webhookKey)} type="password" autoComplete="off" spellCheck={false} /></label>
            <label className="block space-y-2"><span>Webhook 密钥</span><Input value={p.webhookKey} onChange={e => p.onCredentials(p.webhookUrl, e.target.value)} type="password" autoComplete="off" spellCheck={false} /></label>
          </>}
          <p className="text-xs text-muted-foreground">请直接从 Grok 将这些字段复制到 Paperclip。凭据会被安全存储，绝不会包含在说明中。</p>
        </div>}
        {p.step === 3 && <section aria-label="Grok 连接检查" className="space-y-4 text-sm">
          {[{ label: "分配已送达", done: delivered }, { label: "已收到回复", done: replied }].map(check => <p key={check.label} className="flex items-center gap-3">{check.done ? <Check className="size-4" /> : pending ? <Loader2 className="size-4 animate-spin motion-reduce:animate-none" /> : <Circle className="size-4 text-muted-foreground" />}{check.label}<span className="text-muted-foreground">{check.done ? "完成" : "等待中"}</span></p>)}
          <p role="status" aria-live="polite" className="text-muted-foreground">{routine?.recoveryNeeded ? "需要恢复。在下一次投递前，请检查此 Agent 配置中的 Grok 活动。" : ready ? "双向通信已验证。你的 Bot 已准备好接收任务。" : replied ? "双向通信已验证。Paperclip 正在完成 Agent 设置。" : exchange?.status === "rejected" ? "例行任务拒绝了投递。请检查其 URL 和密钥后重试。" : delivered ? "例行任务已接受投递。正在等待对 Paperclip 的已认证回复。" : "发送一个无害的挑战。这不会创建任何任务。"}</p>
          <p className="text-xs text-muted-foreground">Grok 在外部运行。用量和支出不会报告。与 Paperclip 的连接不能证明 Bot 持续可用。</p>
        </section>}
      </>}
    </div>
    <div className="flex items-center justify-between gap-3 border-t px-6 py-4 sm:px-8">
      <div className="flex items-center gap-2"><Button variant="ghost" onClick={p.onBack} disabled={p.busy}>返回</Button><Button variant="ghost" onClick={p.onExit} disabled={p.busy}>保存并退出</Button></div>
      {p.approvalHref ? <Button asChild><Link to={p.approvalHref} onClick={p.onExit}>查看审批</Link></Button> : <Button onClick={p.onNext} disabled={nextDisabled}>{p.busy ? "正在保存…" : ready ? "完成" : p.step === 3 ? pending ? "正在等待回复…" : replied ? "正在完成设置…" : "验证连接" : "继续"}</Button>}
    </div>
  </>;
}
