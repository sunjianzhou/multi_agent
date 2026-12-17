import { useId, useMemo, useRef, useState, type ReactNode } from "react";
import { ChevronsUpDown, MoreVertical, PanelLeftOpen, Plus, Search, Settings2, Users, X } from "lucide-react";
import { SortablePinnedList, SortablePinnedRow } from "./PinnedNavigationList";
import { Badge } from "./ui/badge";
import type { Agent } from "@paperclipai/shared";
import { AgentChatPicker } from "@/components/AgentChatPicker";
import { AgentAvatar } from "@/components/AgentAvatar";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Link, useNavigate } from "@/lib/router";
import { agentRouteRef, cn } from "@/lib/utils";
import { agentDetailHref } from "@/pages/agent-detail-navigation";

export interface AgentConversationSidebarProps {
  agents: Agent[];
  compact?: boolean;
  mobileSwitcher?: boolean;
  /** Agents with a saved conversation; defaults to every listed agent. */
  existingChatAgentIds?: readonly string[];
  availableAgents?: Agent[];
  activeId?: string;
  activeAgent?: Agent;
  previews?: Record<string, string>;
  unreadAgentIds?: readonly string[];
  unreadMessageCounts?: ReadonlyMap<string, number>;
  loading?: boolean;
  error?: Error | null;
  onRetry?: () => void;
  initialSearch?: string;
  onSelect?: (agent: Agent, signal?: AbortSignal) => void | Promise<void>;
  onBrowse?: () => void;
  onAddChat?: (agent: Agent, signal?: AbortSignal) => void | Promise<void>;
  historyLoading?: boolean;
  historyError?: Error | null;
  onRetryHistory?: () => void;
  onCreateAgent?: () => void;
  onConfigureAgent?: (agent: Agent) => void;
  renderAgentAction?: (agent: Agent) => ReactNode;
  pinnedAgentIds?: readonly string[];
  pinError?: string | null;
  onReorderPins?: (ids: string[]) => void;
}

const NO_PINNED_AGENTS: readonly string[] = [];
const contactRowClassName = "agent-pin-row agent-contact-pin-row group/agent-pin relative rounded-md";

/** Searchable navigation for one conversation per agent. */
export function AgentConversationSidebar({ agents, compact = false, mobileSwitcher = false, existingChatAgentIds, availableAgents = agents, activeId, activeAgent: providedActiveAgent, previews = {}, unreadAgentIds = [], unreadMessageCounts, loading = false, error, onRetry, initialSearch = "", onSelect, onBrowse, onAddChat, historyLoading, historyError, onRetryHistory, onCreateAgent, onConfigureAgent, renderAgentAction, pinnedAgentIds = NO_PINNED_AGENTS, pinError, onReorderPins }: AgentConversationSidebarProps) {
  const navigate = useNavigate();
  const [pickerOpen, setPickerOpen] = useState(false);
  const [openMenuAgentId, setOpenMenuAgentId] = useState<string | null>(null);
  const [search, setSearch] = useState(initialSearch);
  const searchRef = useRef<HTMLInputElement>(null);
  const headingId = useId();
  const unreadIds = useMemo(() => new Set(unreadAgentIds), [unreadAgentIds]);
  const pinnedIds = useMemo(() => new Set(pinnedAgentIds), [pinnedAgentIds]);
  const activeAgent = useMemo(() => {
    if (!mobileSwitcher) return undefined;
    if (providedActiveAgent !== undefined) return providedActiveAgent;
    return activeId ? agents.find((agent) => agent.id === activeId) : undefined;
  }, [activeId, agents, mobileSwitcher, providedActiveAgent]);
  const otherUnreadCount = useMemo(() => {
    if (!mobileSwitcher || !unreadMessageCounts) return 0;
    let total = 0;
    for (const [id, count] of unreadMessageCounts) {
      if (id !== activeId && count > 0) total += count;
    }
    return total;
  }, [activeId, mobileSwitcher, unreadMessageCounts]);
  const pickerTrigger = compact ? (
    <Button variant="ghost" size="icon-sm" className="text-muted-foreground" aria-label="浏览对话" title="浏览对话">
      <PanelLeftOpen className="size-4" aria-hidden />
    </Button>
  ) : mobileSwitcher ? (
    <Button
      variant="ghost"
      size="sm"
      data-mobile-contextual-nav="agent-chat"
      aria-label="浏览对话"
      className="h-8 w-full max-w-full justify-between gap-2 px-2 text-xs font-medium text-foreground"
    >
      <span className="flex min-w-0 items-center gap-2">
        {activeAgent ? (
          <AgentAvatar agent={activeAgent} size={20} />
        ) : (
          <Users className="size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
        )}
        <span className="truncate">{activeAgent ? activeAgent.name : "选择 Agent"}</span>
      </span>
      <span className="flex shrink-0 items-center gap-1.5 text-muted-foreground">
        {otherUnreadCount > 0 ? (
          <Badge
            variant="ghost"
            className="bg-primary px-1.5 py-0 text-(length:--text-nano) leading-tight font-mono tabular-nums text-primary-foreground"
          >
            {otherUnreadCount > 99 ? "99+" : otherUnreadCount}
          </Badge>
        ) : null}
        <ChevronsUpDown className="size-3.5 shrink-0" aria-hidden="true" />
      </span>
    </Button>
  ) : undefined;
  const picker = <AgentChatPicker agents={compact || mobileSwitcher ? agents : availableAgents} open={pickerOpen} onOpenChange={setPickerOpen}
    trigger={pickerTrigger}
    unreadMessageCounts={unreadMessageCounts}
    existingChatAgentIds={existingChatAgentIds ?? agents.map(agent => agent.id)} loading={loading} error={error} onRetry={onRetry}
    renderAgentIcon={agent => <AgentAvatar agent={agent} size={32} />}
    onSelect={async (agent, signal) => {
      if (onAddChat) await onAddChat(agent, signal);
      else if (onSelect) await onSelect(agent, signal);
      else navigate(`/chats/${encodeURIComponent(agentRouteRef(agent))}`);
      if (!signal?.aborted) setSearch("");
    }} />;
  if (compact) return picker;
  if (mobileSwitcher) {
    return (
      <div className="flex flex-col gap-1.5 border-b border-border bg-background px-3 py-1.5">
        {picker}
        {historyError ? (
          <div role="alert" className="flex flex-wrap items-center justify-between gap-2 px-2 py-1">
            <p className="text-xs text-muted-foreground">部分对话记录无法加载。</p>
            {onRetryHistory ? (
              <Button variant="outline" size="sm" onClick={onRetryHistory}>
                重试加载对话记录
              </Button>
            ) : null}
          </div>
        ) : null}
      </div>
    );
  }
  const query = search.trim().toLocaleLowerCase();
  const matching = agents.filter(agent => `${agent.name} ${agent.title ?? ""} ${agent.role}`.toLocaleLowerCase().includes(query));
  const byId = new Map(matching.map(agent => [agent.id, agent]));
  const pins = pinnedAgentIds.flatMap(id => {
    const agent = byId.get(id);
    return agent ? [agent] : [];
  });
  const visible = [...pins, ...matching.filter(agent => !pinnedIds.has(agent.id))];
  const visiblePinnedIds = pins.map(agent => agent.id);
  function focusSearch() {
    setSearch("");
    searchRef.current?.focus();
  }
  return <aside aria-labelledby={headingId} className="flex h-full min-h-0 flex-col border-r border-border bg-background">
    <h2 id={headingId} className="sr-only">对话联系人</h2>
    <div className="flex shrink-0 items-center gap-2 px-3 pb-3 pt-5">
      <div className="relative min-w-0 flex-1">
        <Search aria-hidden="true" className="pointer-events-none absolute left-3 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground" />
        <Input ref={searchRef} aria-label="搜索对话" placeholder="搜索对话" value={search} onChange={event => setSearch(event.target.value)}
          onKeyDown={event => { if (event.key === "Escape") { event.stopPropagation(); setSearch(""); } }}
          className="h-9 pl-8 pr-8 text-xs md:text-xs" />
        {search && <Button variant="ghost" size="icon-xs" aria-label="清除搜索" className="absolute right-1 top-1/2 -translate-y-1/2" onClick={focusSearch}><X className="size-3" /></Button>}
      </div>
    </div>
    <div className="flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto px-3 pb-3 scrollbar-auto-hide">
      <span role="status" className="sr-only">{loading ? "正在加载 Agent" : `${visible.length} 个 Agent`}</span>
      {historyLoading && <p role="status" className="px-2 text-xs text-muted-foreground">正在加载对话记录…</p>}
      {historyError && <div role="alert" className="flex flex-col items-start gap-2 px-2 py-3">
        <p className="text-xs text-muted-foreground">部分对话记录无法加载。</p>
        <Button variant="outline" size="sm" onClick={onRetryHistory}>重试加载对话记录</Button>
      </div>}
      {pinError && <p role="alert" className="px-2 text-xs text-destructive">{pinError}</p>}
      {error ? <div role="alert" className="flex flex-col items-start gap-2 px-2 py-6"><p className="text-sm">无法加载你的对话。</p><Button variant="outline" size="sm" onClick={onRetry}>重试</Button></div> : loading ? <div aria-hidden="true" className="flex flex-col gap-1">
        {[0, 1, 2, 3].map(index => <div key={index} className="flex items-center gap-3 rounded-md px-2 py-3 motion-safe:animate-pulse">
          <div className="size-8 shrink-0 rounded-lg bg-muted" />
          <div className="flex flex-1 flex-col gap-2"><div className="h-3 w-2/3 rounded-sm bg-muted" /><div className="h-2 w-full rounded-sm bg-muted" /></div>
        </div>)}
      </div> : visible.length ? <nav aria-label="Agent 对话" className="flex flex-col gap-1">
        <SortablePinnedList keys={visiblePinnedIds} onReorder={onReorderPins}>
        {visible.map(agent => {
          const unreadCount = unreadMessageCounts?.get(agent.id) ?? 0;
          const canReorder = pinnedIds.has(agent.id) && !!onReorderPins;
          const menuOpen = openMenuAgentId === agent.id;
          const routeRef = encodeURIComponent(agent.status === "terminated" ? agent.id : agentRouteRef(agent));
          const configureHref = agentDetailHref(routeRef, "runtime");
          return <SortablePinnedRow key={agent.id} id={agent.id} label={agent.name} disabled={!canReorder} className={contactRowClassName}
            data-selected={activeId === agent.id || undefined}
            data-menu-open={menuOpen || undefined}
            handleClassName="static right-auto top-auto translate-y-0 size-8 pointer-coarse:size-7 opacity-100 focus-visible:outline-none" handleIconClassName="size-4">
            {handle => <>
              <div className={cn(
                "agent-contact-row relative flex min-w-0 items-center gap-3 pointer-coarse:gap-2 rounded-md px-2.5 py-3 text-left transition-colors",
                activeId === agent.id
                  ? "bg-accent text-accent-foreground"
                  : "group-hover/agent-pin:bg-accent/60 group-focus-within/agent-pin:bg-accent/60 group-data-[menu-open=true]/agent-pin:bg-accent/60",
              )}>
                <Link to={`/chats/${routeRef}`}
                  aria-label={`打开与 ${agent.name} 的对话`}
                  aria-current={activeId === agent.id ? "page" : undefined}
                  title={`${agent.name}${agent.title ? ` · ${agent.title}` : ""}`}
                  onClick={event => { if (onSelect) { event.preventDefault(); onSelect(agent); } }}
                  className="shrink-0 after:absolute after:inset-0 after:rounded-md focus-visible:outline-none focus-visible:after:ring-2 focus-visible:after:ring-inset focus-visible:after:ring-ring">
                  <AgentAvatar agent={agent} size={40} />
                </Link>
                <span className="agent-pin-text pointer-events-none relative flex min-w-0 flex-1 flex-col gap-0.5">
                  <span className="truncate text-sm font-medium">{agent.name}</span>
                  <span className="truncate text-xs text-muted-foreground">{agent.status === "terminated" ? "已终止" : agent.title ?? agent.role}</span>
                </span>
                {unreadCount > 0 ? <Badge variant="ghost" aria-label={`${agent.name} 有 ${unreadCount} 条未读消息`} className="shrink-0 bg-primary font-mono tabular-nums text-primary-foreground transition-opacity group-hover/agent-pin:opacity-0 group-focus-within/agent-pin:opacity-0 group-data-[menu-open=true]/agent-pin:opacity-0 pointer-coarse:pointer-events-none pointer-coarse:absolute pointer-coarse:left-9 pointer-coarse:top-1.5 pointer-coarse:z-10 pointer-coarse:h-4 pointer-coarse:min-w-4 pointer-coarse:px-1 pointer-coarse:py-0 pointer-coarse:text-(length:--text-nano) pointer-coarse:leading-none pointer-coarse:ring-2 pointer-coarse:ring-background pointer-coarse:opacity-100">{unreadCount}</Badge>
                  : unreadIds.has(agent.id) && <span role="img" aria-label={`来自 ${agent.name} 的未读消息`} className="size-2 shrink-0 rounded-full bg-primary transition-opacity group-hover/agent-pin:opacity-0 group-focus-within/agent-pin:opacity-0 group-data-[menu-open=true]/agent-pin:opacity-0 pointer-coarse:pointer-events-none pointer-coarse:absolute pointer-coarse:left-11 pointer-coarse:top-2.5 pointer-coarse:z-10 pointer-coarse:ring-2 pointer-coarse:ring-background pointer-coarse:opacity-100" />}
              </div>
              <div className="agent-contact-actions pointer-events-none absolute inset-y-1 right-2 pointer-coarse:right-1 flex items-center rounded-md opacity-0 transition-opacity group-hover/agent-pin:pointer-events-auto group-hover/agent-pin:opacity-100 group-focus-within/agent-pin:pointer-events-auto group-focus-within/agent-pin:opacity-100 group-data-[menu-open=true]/agent-pin:pointer-events-auto group-data-[menu-open=true]/agent-pin:opacity-100 pointer-coarse:pointer-events-auto pointer-coarse:opacity-100">
                <DropdownMenu
                  open={menuOpen}
                  onOpenChange={open => {
                    setOpenMenuAgentId(current => (open ? agent.id : current === agent.id ? null : current));
                  }}
                >
                  <DropdownMenuTrigger asChild>
                    <button
                      type="button"
                      aria-label={`${agent.name} 的更多操作`}
                      title={`${agent.name} 的更多操作`}
                      onClick={event => event.stopPropagation()}
                      className="flex size-8 pointer-coarse:size-7 items-center justify-center rounded-md text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring data-[state=open]:text-foreground"
                    >
                      <MoreVertical aria-hidden="true" className="size-4" />
                    </button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end" className="max-w-72">
                    <DropdownMenuItem asChild>
                      <Link
                        to={configureHref}
                        onClick={() => {
                          onConfigureAgent?.(agent);
                        }}
                      >
                        <Settings2 aria-hidden="true" className="size-4" />
                        <span className="truncate">配置 {agent.name}</span>
                      </Link>
                    </DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
                {renderAgentAction?.(agent)}
                {handle}
              </div>
            </>}
          </SortablePinnedRow>;
        })}
        </SortablePinnedList>
      </nav> : !agents.length && (historyLoading || historyError) ? null : <div className="flex flex-col items-start gap-2 px-2 py-6">
        <p className="text-sm font-medium">{agents.length ? "未找到 Agent" : "还没有对话"}</p>
        <p className="text-xs leading-relaxed text-muted-foreground">{agents.length ? "请尝试其他名称或角色。" : "选择一个 Agent 开始对话。"}</p>
        {!agents.length && <Button variant="outline" size="sm" onClick={() => setPickerOpen(true)}>选择 Agent</Button>}
        {agents.length > 0 && <Button variant="outline" size="sm" onClick={focusSearch}>清除搜索</Button>}
      </div>}
      {onCreateAgent && !loading && !error && <button type="button" onClick={onCreateAgent}
        className="flex min-w-0 items-center gap-3 rounded-md px-2.5 py-3 text-left hover:bg-accent/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring">
        <span aria-hidden className="flex size-10 shrink-0 items-center justify-center"><span className="agent-contact-create flex size-8 items-center justify-center bg-muted"><Plus className="size-5 text-foreground" /></span></span>
        <span className="text-sm font-medium">创建新 Agent</span>
      </button>}
    </div>
    {onBrowse && <div className="shrink-0 px-3 py-4">
      <Button variant="ghost" size="sm" className="w-full justify-start gap-2 px-2 text-muted-foreground" onClick={onBrowse}>
        <Users className="size-4" />浏览所有 Agent
      </Button>
    </div>}
    {picker}
  </aside>;
}
