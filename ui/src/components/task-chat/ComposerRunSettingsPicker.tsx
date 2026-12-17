import { useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode, type Ref } from "react";
import { useQuery } from "@tanstack/react-query";
import { ArrowLeft, Check, ChevronDown, Plus, RotateCcw, Search, X, Zap } from "lucide-react";
import { aiRuntimeConnectionBindingSchema, agentHarnessType, type Agent, type IssueAssigneeAdapterOverrides } from "@paperclipai/shared";
import { agentsApi, type AdapterModel } from "@/api/agents";
import { useCloudInstance } from "@/hooks/useCloudInstance";
import { useCloudHarnessPolicy } from "@/hooks/useCloudHarnessPolicy";
import { queryKeys } from "@/lib/queryKeys";
import { ACCOUNT_BOUND_MODEL_DISCOVERY_QUERY_OPTIONS, nativeTaskModelCatalogOptions } from "@/lib/native-model-catalog";
import { cn } from "@/lib/utils";
import { useMobileEntityPickerViewportStyle } from "@/hooks/useMobileEntityPickerViewportStyle";
import { confirmTaskEffortModel, getLastComposerEffort, readRecentTaskRunSettings, rememberComposerEffort, rememberTaskRunSettings } from "@/lib/recent-composer-effort";
import { getCompanyRecentAssigneeSelectionIds, trackRecentAssigneeSelection } from "@/lib/recent-assignees";
import { orderItemsBySelectedAndRecent } from "@/lib/recent-selections";
import type { InlineEntityOption } from "@/components/InlineEntitySelector";
import { Dialog, DialogClose, DialogContent, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Popover, PopoverAnchor, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import {
  composerCatalogProvider, composerDefaultModel, composerEfforts, composerFastAvailable, DEFAULT_COMPOSER_RUN_SETTINGS,
  EFFORT_LABELS, readComposerRunSettings, supportsComposerModel,
  type ComposerRunSettings,
} from "./composer-run-settings";
import "./composer-run-settings.css";

interface Props {
  companyId: string;
  assigneeValue: string;
  currentAssigneeValue: string;
  options: InlineEntityOption[];
  agents: ReadonlyMap<string, Agent>;
  overrides?: IssueAssigneeAdapterOverrides | null;
  settings: ComposerRunSettings | null;
  rememberTaskSettings?: boolean;
  onSettingsChange: (settings: ComposerRunSettings | null) => void;
  onAssigneeChange: (value: string) => void;
  /** Conversations keep their agent identity; only model/effort is editable here. */
  allowAssigneeChange?: boolean;
  disabled?: boolean;
  mobile?: boolean;
  triggerRef?: Ref<HTMLButtonElement>;
  /** Storybook can supply a fixed catalog; the app loads it for the selected harness. */
  modelOptionsOverride?: readonly (AdapterModel & { detail?: string })[];
  renderAssigneeIdentity?: (value: string, label: string, placement: "trigger" | "option") => ReactNode;
  /** Initial presentation state for embedded examples; ordinary composers start closed. */
  initialOpen?: boolean;
  initialView?: "settings" | "agents" | "models";
  initialModelSearch?: string;
  initialAssigneeSearch?: string;
}

const HARNESS_LABELS: Record<string, string> = {
  claude_local: "Claude Code", codex_local: "Codex", opencode_local: "OpenCode",
  pi_local: "Pi", kimi_local: "Kimi Code", gemini_local: "Gemini CLI",
  cursor: "Cursor", cursor_cloud: "Cursor Cloud", grok_local: "Grok CLI",
  hermes_local: "Hermes CLI", paperclip_runner: "Paperclip Runner",
  process: "Process", http: "HTTP", openclaw_gateway: "OpenClaw Gateway",
  hermes_gateway: "Hermes Gateway",
};

const NO_ASSIGNEE_OPTION: InlineEntityOption = { id: "", label: "无负责人", searchText: "未分配" };
const RECENT_ASSIGNEE_LIMIT = 5;

function harnessLabel(agent: Agent | undefined): string {
  if (!agent) return "选择 Agent";
  const harness = HARNESS_LABELS[agentHarnessType(agent.adapterType, agent.adapterConfig)] ?? agent.adapterType;
  const provider = composerCatalogProvider(agent);
  const binding = aiRuntimeConnectionBindingSchema.safeParse(agent?.runtimeConfig?.aiConnection).data;
  const poolId = binding?.mode === "router" ? binding.connectionId : undefined;
  return provider === "openrouter" ? `${harness} · OpenRouter` : harness;
}

function unavailableModelReason(agent: Agent | undefined): string {
  if (!agent) return "选择 Agent 以设置其模型和思考强度。";
  if (agent.adapterType === "paperclip_runner" && agent.adapterConfig.provider === "muse") return "Muse 会自行选择模型和强度，Paperclip 不支持按任务覆盖。";
  if (agent?.adapterType === "process") return "此 Agent 运行命令，其 harness 不提供模型或强度设置。";
  if (agent?.adapterType === "http") return "此 Agent 调用 HTTP 端点，由目标服务自行选择模型。";
  return "此网关在远端选择模型；Paperclip 不支持为它设置任务级模型。";
}

function AnimatedBody({ children }: { children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const [height, setHeight] = useState<number | null>(null);
  useLayoutEffect(() => {
    const element = ref.current;
    if (!element) return;
    const measure = () => setHeight(element.getBoundingClientRect().height);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  return <div className="composer-run-settings-height" style={{ height: height ?? "auto" }}><div ref={ref}>{children}</div></div>;
}

export function ComposerRunSettingsPicker({
  companyId, assigneeValue, currentAssigneeValue, options, agents, overrides,
  settings, rememberTaskSettings = false, onSettingsChange, onAssigneeChange, allowAssigneeChange = true, disabled = false, mobile: mobileProp, triggerRef, modelOptionsOverride, renderAssigneeIdentity,
  initialOpen = false, initialView = "settings", initialModelSearch = "", initialAssigneeSearch = "",
}: Props) {
  const [open, setOpen] = useState(initialOpen);
  const [requestedView, setView] = useState<"settings" | "agents" | "models">(initialView);
  const [modelSearch, setModelSearch] = useState(initialModelSearch);
  const [assigneeSearch, setAssigneeSearch] = useState(initialAssigneeSearch);
  const [highlightedAssignee, setHighlightedAssignee] = useState(0);
  const [narrow, setNarrow] = useState(() => typeof window !== "undefined" && typeof window.matchMedia === "function" && window.matchMedia("(max-width: 639px)").matches);
  useEffect(() => {
    if (typeof window.matchMedia !== "function") return;
    const query = window.matchMedia("(max-width: 639px)");
    const update = () => setNarrow(query.matches);
    query.addEventListener("change", update);
    return () => query.removeEventListener("change", update);
  }, []);
  const mobile = mobileProp ?? narrow;
  const mobileViewportStyle = useMobileEntityPickerViewportStyle();
  const agentId = assigneeValue.startsWith("agent:") ? assigneeValue.slice(6) : "";
  const agent = agents.get(agentId);
  const cloud = Boolean(useCloudInstance());
  const harnessPolicy = useCloudHarnessPolicy();
  const modelSupported = supportsComposerModel(agent) && (!cloud || Boolean(agent && harnessPolicy.isCloudHarnessAllowed(agent.adapterType, agent.adapterConfig)));
  const view = (requestedView === "models" && !modelSupported) || (requestedView === "agents" && !allowAssigneeChange)
    ? "settings"
    : requestedView;
  const provider = composerCatalogProvider(agent);
  const isMuseRunner = agent?.adapterType === "paperclip_runner" && provider === "muse";
  useEffect(() => {
    if (isMuseRunner && settings !== null) onSettingsChange(null);
  }, [isMuseRunner, settings, onSettingsChange]);
  const binding = aiRuntimeConnectionBindingSchema.safeParse(agent?.runtimeConfig?.aiConnection).data;
  const poolId = binding?.mode === "router" ? binding.connectionId : undefined;
  const nativeCatalog = nativeTaskModelCatalogOptions(agent);
  const acpxAgent = agent?.adapterType === "paperclip_runner" && provider === "acpx" && typeof agent.adapterConfig.acpxAgent === "string" ? agent.adapterConfig.acpxAgent : undefined;
  const preferenceScope = rememberTaskSettings && agent && modelSupported
    ? JSON.stringify([companyId, agentId, agent.adapterType, provider, acpxAgent, poolId])
    : null;
  const hasTaskOverrides = Boolean(rememberTaskSettings && overrides);
  const remembered = useMemo(
    () => preferenceScope && !hasTaskOverrides ? readRecentTaskRunSettings(preferenceScope) : undefined,
    [preferenceScope, hasTaskOverrides, settings],
  );
  const nativeCatalogScope = JSON.stringify(nativeCatalog ?? null);
  const requestNativeModels = Boolean(nativeCatalog && open && view !== "agents" && !modelOptionsOverride);
  const { data: fetchedModels = [], isPending: modelsPending, refetch: refreshModels } = useQuery({
    queryKey: agent && modelSupported
      ? [...queryKeys.agents.adapterModels(companyId, agent.adapterType, agent.defaultEnvironmentId ?? null, provider), poolId ?? null, nativeCatalog ?? null, acpxAgent ?? null]
      : ["agents", "composer-models", "none"],
    queryFn: () => agentsApi.adapterModels(companyId, agent!.adapterType, {
      environmentId: agent!.defaultEnvironmentId ?? null, provider, poolId, acpxAgent, ...nativeCatalog,
    }),
    ...(nativeCatalog ? ACCOUNT_BOUND_MODEL_DISCOVERY_QUERY_OPTIONS : {}),
    enabled: Boolean(agent && modelSupported && !modelOptionsOverride && (!nativeCatalog || requestNativeModels)),
  });
  useEffect(() => {
    if (requestNativeModels) void refreshModels();
  }, [requestNativeModels, nativeCatalogScope, companyId, agent?.defaultEnvironmentId, refreshModels]);
  // The server resolves instance-declared models first and otherwise returns the
  // adapter's curated catalog. Do not replace a declared Codex list locally.
  const models: readonly (AdapterModel & { detail?: string })[] = modelOptionsOverride
    ?? fetchedModels;
  const catalogPending = modelsPending && !modelOptionsOverride;
  const base = assigneeValue === currentAssigneeValue
    ? readComposerRunSettings(overrides, agent?.adapterType)
    : DEFAULT_COMPOSER_RUN_SETTINGS;
  const rememberedModel = remembered?.model ?? null;
  const selected = settings ?? { ...base, model: rememberedModel ?? base.model };
  const configuredModel = composerDefaultModel(agent);
  const model = selected.model ?? configuredModel;
  const modelName = models.find((item) => item.id === model)?.label ?? model ?? "";
  const catalogIds = models.map((item) => item.id);
  const effortValidatedForModel = remembered?.effort && remembered.effortModel === model;
  const knownEffortModels = effortValidatedForModel
    ? [...catalogIds, model]
    : catalogIds;
  const choices = composerEfforts(agent, model, knownEffortModels);
  const effort = selected.effort && choices.includes(selected.effort) ? selected.effort : null;
  const effortIndex = effort ? choices.indexOf(effort) + 1 : 0;
  const effortLabel = effort ? EFFORT_LABELS[effort] ?? effort : "默认";
  const fastAvailable = composerFastAvailable(agent, model);
  const preferredEffort = hasTaskOverrides ? undefined : remembered ? remembered.effort : getLastComposerEffort(companyId);
  const restoredEffort = preferredEffort && choices.includes(preferredEffort) ? preferredEffort : null;
  // A delayed result may fill in effort for the draft settings we supplied.
  // Replacing those settings with a user edit or recovered draft cancels it.
  const pendingEffort = useRef<{ scope: string; settings: ComposerRunSettings } | null>(null);
  useEffect(() => {
    if (!modelSupported || hasTaskOverrides) return;
    if (settings) {
      const pending = pendingEffort.current;
      if (!restoredEffort || pending?.settings !== settings || pending.scope !== preferenceScope) return;
    } else if (base.effort || (!rememberedModel && !restoredEffort)) {
      return;
    }
    if (preferenceScope && remembered && restoredEffort) {
      confirmTaskEffortModel(preferenceScope, remembered, model);
    }
    const next = { model: selected.model, effort: restoredEffort, fast: selected.fast };
    pendingEffort.current = preferenceScope && catalogPending && preferredEffort && !restoredEffort
      ? { scope: preferenceScope, settings: next }
      : null;
    onSettingsChange(next);
  }, [settings, modelSupported, hasTaskOverrides, base.effort, rememberedModel, restoredEffort, catalogPending, preferredEffort, preferenceScope, remembered, model, selected.model, selected.fast, onSettingsChange]);
  const changed = Boolean(selected.model || selected.effort || selected.fast);
  const assigneeOptions = useMemo(() => {
    if (!open || view !== "agents") return [];
    const agentOptions: InlineEntityOption[] = [];
    const peopleOptions: InlineEntityOption[] = [];
    const available = new Set<string>();
    for (const item of options) {
      const { id } = item;
      if (!id) continue;
      available.add(id);
      if (id.startsWith("agent:")) agentOptions.push(item);
      else peopleOptions.push(item);
    }
    const recentIds = [...new Set(getCompanyRecentAssigneeSelectionIds(companyId))]
      .filter((id) => available.has(id));
    return orderItemsBySelectedAndRecent(
      [...agentOptions, ...peopleOptions, NO_ASSIGNEE_OPTION], null, recentIds, RECENT_ASSIGNEE_LIMIT,
    );
  }, [open, view, options, companyId]);
  const assigneeQuery = assigneeSearch.trim().toLowerCase();
  const filteredAssignees = !assigneeQuery ? assigneeOptions : assigneeOptions.filter((item) => {
    const optionAgent = agents.get(item.id.startsWith("agent:") ? item.id.slice(6) : "");
    return `${item.label} ${item.searchText ?? ""} ${optionAgent?.role ?? ""} ${harnessLabel(optionAgent)}`
      .toLowerCase().includes(assigneeQuery);
  });
  const query = modelSearch.trim();
  const filteredModels = models.filter((item) =>
    `${item.label} ${item.id}`.toLowerCase().includes(query.toLowerCase()));
  const exactMatch = models.some((item) => item.id.toLowerCase() === query.toLowerCase());
  const needsProvider = agent && (["opencode_local", "pi_local", "kimi_local"].includes(agent.adapterType)
    || (agent.adapterType === "paperclip_runner" && provider === "opencode"));
  const manualValid = query.length > 0 && !/\s/.test(query)
    && (!needsProvider || /^[^/]+\/.+[^/]$/.test(query))
    && (provider !== "openrouter" || /^openrouter\/[^/]+\/.+[^/]$/.test(query));

  const previousAgentId = useRef(agentId);
  useEffect(() => {
    if (previousAgentId.current === agentId) return;
    previousAgentId.current = agentId;
    setView((current) => current === "agents" ? "agents" : "settings");
    setModelSearch("");
  }, [agentId]);

  const chooseAssignee = (value: string) => {
    if (value) trackRecentAssigneeSelection(value, companyId);
    if (value !== assigneeValue) {
      onAssigneeChange(value);
      onSettingsChange(null);
    }
    setOpen(false);
    setView("settings");
    setAssigneeSearch("");
  };
  const saveSelection = (next: ComposerRunSettings, effortModel: string, effortPreference = next.effort) => {
    if (preferenceScope) rememberTaskRunSettings(preferenceScope, next.model, effortPreference, effortModel);
    onSettingsChange(next);
  };
  const chooseModel = (value: string | null) => {
    const effortModel = value ?? configuredModel;
    const nextChoices = composerEfforts(agent, effortModel, knownEffortModels);
    const preferred = selected.effort ?? preferredEffort;
    const next = { model: value, effort: preferred && nextChoices.includes(preferred) ? preferred : null, fast: false };
    if (preferenceScope && catalogPending && preferred && !nextChoices.length) {
      const validatedEffortModel = choices.includes(preferred) ? model : remembered?.effortModel ?? "";
      pendingEffort.current = { scope: preferenceScope, settings: next };
      saveSelection(next, validatedEffortModel, preferred);
    } else {
      saveSelection(next, effortModel);
    }
    setView("settings");
    setModelSearch("");
  };
  const reset = () => {
    rememberComposerEffort(companyId, null);
    saveSelection(DEFAULT_COMPOSER_RUN_SETTINGS, configuredModel);
  };
  const closeButton = mobile ? <DialogClose asChild><button type="button" aria-label="关闭选择器" className="grid size-8 place-items-center rounded-md text-muted-foreground hover:bg-accent"><X className="size-4" /></button></DialogClose> : null;
  const Trigger = mobile ? DialogTrigger : PopoverTrigger;
  const modelTrigger = <button ref={allowAssigneeChange ? undefined : triggerRef} type="button" disabled={disabled} aria-label="选择模型与思考强度" aria-haspopup="dialog" aria-expanded={open && view !== "agents"} onClick={() => { setView("settings"); if (allowAssigneeChange) setOpen(true); }}
    className="flex h-8 min-w-0 max-w-full items-center gap-1.5 rounded-full px-2.5 text-muted-foreground hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50">
    <span data-testid="task-chat-composer-model-label" className="min-w-0 truncate text-foreground/70">{open ? "选择模型" : modelName || "默认"}</span>
    {!open && effort ? <span className="hidden shrink-0 sm:inline">{effortLabel}</span> : null}
    <ChevronDown className="size-3 shrink-0" aria-hidden />
  </button>;
  const AssigneeHeader = allowAssigneeChange ? "button" : "div";
  const triggers = <div data-testid="task-chat-composer-selection" className="flex min-w-0 max-w-full items-center rounded-full bg-muted text-xs font-medium">
    {allowAssigneeChange ? <Trigger asChild><button ref={triggerRef} type="button" disabled={disabled} aria-label="选择负责人" data-testid="task-chat-composer-assignee"
      onClick={() => { setView("agents"); setHighlightedAssignee(0); }}
      className="flex h-8 min-w-0 max-w-full items-center gap-1.5 rounded-full px-2.5 hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50">
      {renderAssigneeIdentity?.(assigneeValue, agent?.name ?? "未分配", "trigger")}
      <span data-testid="task-chat-composer-assignee-label" className="min-w-0 truncate">{assigneeValue ? options.find((item) => item.id === assigneeValue)?.label ?? "未分配" : NO_ASSIGNEE_OPTION.label}</span>
      {!modelSupported ? <ChevronDown className="size-3 shrink-0 text-muted-foreground" aria-hidden /> : null}
    </button></Trigger> : null}
    {modelSupported ? <>
      {allowAssigneeChange ? <><span className="text-muted-foreground" aria-hidden>·</span>{modelTrigger}</> : <Trigger asChild>{modelTrigger}</Trigger>}
    </> : null}
  </div>;

  const body = view === "settings" ? <div className="min-h-0 overflow-y-auto overscroll-contain touch-pan-y p-3" data-testid="composer-run-settings-view">
    <div className="flex items-center gap-2">
      <AssigneeHeader type={allowAssigneeChange ? "button" : undefined} aria-label={allowAssigneeChange ? "选择负责人" : undefined} onClick={allowAssigneeChange ? () => setView("agents") : undefined}
        className={cn("flex min-w-0 flex-1 items-center gap-2 rounded-md px-1 py-1 text-left", allowAssigneeChange && "hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring")}>
        {renderAssigneeIdentity?.(assigneeValue, agent?.name ?? "未分配", "option") ?? <span className="grid size-6 shrink-0 place-items-center rounded-md bg-secondary text-xs font-semibold text-secondary-foreground">{agent?.name.slice(0, 1) ?? "?"}</span>}
        <span className="min-w-0 flex-1"><span className="block truncate text-sm font-medium">{agent?.name ?? options.find((item) => item.id === assigneeValue)?.label ?? "未分配"}</span><span className="block truncate text-xs text-muted-foreground">{harnessLabel(agent)}</span></span>
        {allowAssigneeChange ? <ChevronDown className="size-4 shrink-0 text-muted-foreground" aria-hidden /> : null}
      </AssigneeHeader>
      {!choices.length && modelSupported ? <button type="button" aria-label="恢复为 Agent 默认" title="恢复为 Agent 默认" disabled={!changed} onClick={reset} className="grid size-8 place-items-center rounded-md text-muted-foreground hover:bg-accent disabled:opacity-40"><RotateCcw className="size-4" /></button> : null}
      {closeButton}
    </div>
    {modelSupported ? <>
      <button type="button" aria-label="选择具体模型" onClick={() => setView("models")} className="mt-3 flex w-full items-center gap-2 rounded-md px-1 py-1 text-left hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
        <span className="min-w-0 flex-1"><span className="block text-xs text-muted-foreground">模型</span><span className="block truncate text-sm font-medium">{modelName || "默认"}</span></span><ChevronDown className="size-4 shrink-0 text-muted-foreground" aria-hidden />
      </button>
      {choices.length ? <div className="mt-3">
        <div className="flex items-center gap-2">
          {fastAvailable ? <button type="button" aria-label="快速模式" aria-pressed={selected.fast} title="快速模式" onClick={() => onSettingsChange({ ...selected, fast: !selected.fast })} className={cn("grid size-8 shrink-0 place-items-center rounded-md hover:bg-accent", selected.fast ? "composer-run-settings-accent bg-accent" : "text-muted-foreground")}><Zap className="size-4" /></button> : <span className="size-8 shrink-0" aria-hidden />}
          <label htmlFor="composer-run-effort" data-testid="selected-effort" className="composer-run-settings-accent min-w-0 flex-1 text-center text-sm font-medium">{effortLabel}</label>
          <button type="button" aria-label="恢复为 Agent 默认" title="恢复为 Agent 默认" disabled={!changed} onClick={reset} className="grid size-8 shrink-0 place-items-center rounded-md text-muted-foreground hover:bg-accent disabled:opacity-40"><RotateCcw className="size-4" /></button>
        </div>
        <input id="composer-run-effort" type="range" min={0} max={choices.length} step={1} value={effortIndex} aria-label={agent?.adapterType === "pi_local" ? "思考" : "强度"} aria-valuetext={effortLabel}
          onChange={(event) => {
            const nextEffort = Number(event.target.value) === 0 ? null : choices[Number(event.target.value) - 1]!;
            rememberComposerEffort(companyId, nextEffort);
            saveSelection({ ...selected, effort: nextEffort }, model);
          }}
          className="composer-run-effort-range mt-3 w-full" style={{ "--fill": `${effortIndex / choices.length * 100}%` } as CSSProperties} />
      </div> : null}
    </> : agent ? <div className="mt-3 rounded-md bg-muted/40 px-3 py-2 text-xs text-muted-foreground" data-testid="model-unavailable">{unavailableModelReason(agent)}</div> : null}
  </div> : view === "agents" ? <div className="composer-run-settings-list-view p-2">
    <div className="flex items-center gap-2 px-1 py-1.5"><span className="min-w-0 flex-1 text-xs font-semibold">选择负责人</span>{closeButton}</div>
    <div className="relative mt-2"><Search className="pointer-events-none absolute left-2.5 top-2.5 size-4 text-muted-foreground" aria-hidden /><input autoFocus type="search" aria-label="搜索负责人" placeholder="搜索负责人…" value={assigneeSearch} onChange={(event) => { setAssigneeSearch(event.target.value); setHighlightedAssignee(0); }} onKeyDown={(event) => {
      if (event.key === "ArrowDown" || event.key === "ArrowUp") { event.preventDefault(); setHighlightedAssignee((current) => filteredAssignees.length ? (current + (event.key === "ArrowDown" ? 1 : -1) + filteredAssignees.length) % filteredAssignees.length : 0); }
      if (event.key === "Enter" && filteredAssignees.length) { event.preventDefault(); chooseAssignee(filteredAssignees[Math.min(highlightedAssignee, filteredAssignees.length - 1)]!.id); }
    }} className="h-9 w-full rounded-md border border-border bg-background pl-8 pr-2 text-sm outline-none placeholder:text-muted-foreground focus-visible:ring-2 focus-visible:ring-ring" /></div>
    <div className="mt-2 min-h-0 max-h-60 overflow-y-auto overscroll-contain touch-pan-y" role="listbox" aria-label="负责人">{filteredAssignees.map((item, index) => {
      const optionAgent = agents.get(item.id.startsWith("agent:") ? item.id.slice(6) : "");
      return <button key={item.id} type="button" role="option" aria-selected={item.id === assigneeValue} onMouseEnter={() => setHighlightedAssignee(index)} onClick={() => chooseAssignee(item.id)} className={cn("flex w-full items-center gap-2 rounded-md px-2 py-2 text-left focus-visible:outline-none", highlightedAssignee === index ? "bg-accent" : "hover:bg-accent")}>{renderAssigneeIdentity?.(item.id, item.label, "option")}<span className="min-w-0 flex-1"><span className="block truncate text-sm font-medium">{item.label}</span>{optionAgent ? <span className="block truncate text-xs text-muted-foreground">{optionAgent.role}</span> : null}</span>{optionAgent ? <span className="truncate text-xs text-muted-foreground">{harnessLabel(optionAgent)}</span> : null}{item.id === assigneeValue ? <Check className="composer-run-settings-accent size-4" /> : null}</button>;
    })}{!filteredAssignees.length ? <p className="px-2 py-2 text-xs text-muted-foreground">没有匹配项。</p> : null}</div>
  </div> : <div className="composer-run-settings-list-view p-2">
    <div className="flex items-center gap-2 px-1 py-1.5"><button type="button" aria-label="返回选择" onClick={() => setView("settings")} className="grid size-7 place-items-center rounded-md hover:bg-accent"><ArrowLeft className="size-4" /></button><span className="min-w-0 flex-1"><span className="block text-xs font-semibold">选择模型</span><span className="block truncate text-xs text-muted-foreground">{harnessLabel(agent)}</span></span>{closeButton}</div>
    <div className="relative mt-2"><Search className="pointer-events-none absolute left-2.5 top-2.5 size-4 text-muted-foreground" aria-hidden /><input autoFocus type="search" aria-label="搜索或粘贴模型 ID" placeholder="搜索或粘贴模型 ID" value={modelSearch} onChange={(event) => setModelSearch(event.target.value)} onKeyDown={(event) => { if (event.key === "Enter" && manualValid && !exactMatch) chooseModel(query); }} className="h-9 w-full rounded-md border border-border bg-background pl-8 pr-2 text-sm outline-none placeholder:text-muted-foreground focus-visible:ring-2 focus-visible:ring-ring" /></div>
    <div className="mt-2 min-h-0 max-h-60 overflow-y-auto overscroll-contain touch-pan-y" role="listbox" aria-label="模型">
      {!query ? <button type="button" role="option" aria-selected={selected.model === null} onClick={() => chooseModel(null)} className="flex w-full items-center gap-2 rounded-md px-2.5 py-2 text-left hover:bg-accent"><span className="min-w-0 flex-1"><span className="block text-sm font-medium">使用 Agent 默认</span><span className="block truncate text-xs text-muted-foreground">{models.find((item) => item.id === configuredModel)?.label || configuredModel || "默认"}</span></span>{selected.model === null ? <Check className="composer-run-settings-accent size-4" /> : null}</button> : null}
      {filteredModels.map((item) => <button type="button" role="option" aria-selected={selected.model === item.id} key={item.id} onClick={() => chooseModel(item.id)} className="flex w-full items-center gap-3 rounded-md px-2.5 py-2 text-left text-sm transition-colors hover:bg-accent focus-visible:bg-accent focus-visible:outline-none"><span className="min-w-0 flex-1"><span className="block truncate font-medium">{item.label}</span><span className="block truncate font-mono text-xs text-muted-foreground">{item.id}</span></span>{item.detail || item.id === configuredModel ? <span className="shrink-0 text-xs text-muted-foreground">{item.detail ?? "Agent 默认"}</span> : null}{selected.model === item.id ? <Check className="composer-run-settings-accent size-4 shrink-0" /> : null}</button>)}
      {catalogPending ? <p className="px-2.5 py-2 text-xs text-muted-foreground">正在加载模型…</p> : null}
      {!catalogPending && !filteredModels.length && query ? <p className="px-2.5 py-2 text-xs text-muted-foreground">目录中没有匹配项。</p> : null}
    </div>
    {query && !exactMatch ? <div className="mt-2 border-t border-border pt-2"><button type="button" disabled={!manualValid} onClick={() => chooseModel(query)} className="flex w-full items-center gap-2 rounded-md px-2.5 py-2 text-left text-sm hover:bg-accent disabled:opacity-40"><Plus className="size-4 shrink-0" aria-hidden /><span className="min-w-0 flex-1 truncate">使用精确 ID <span className="font-mono font-semibold">{query}</span></span></button>{!manualValid ? <p className="px-2.5 text-xs text-destructive">{provider === "openrouter" ? "请使用 openrouter/provider/model 格式，不能包含空格。" : "模型 ID 不能包含空格。"}</p> : null}</div> : null}
    <p className="px-2.5 pb-1 pt-2 text-xs text-muted-foreground">{provider === "openrouter" ? "自定义 ID 格式：openrouter/provider/model。运行开始时会校验服务商访问权限。" : "可在此粘贴自定义模型 ID。运行开始时会校验服务商访问权限。"}</p>
  </div>;

  const onOpenChange = (next: boolean) => { setOpen(next); if (!next) { setView("settings"); setModelSearch(""); setAssigneeSearch(""); } };
  // The desktop portal needs its own scroll lock inside the new-task dialog.
  return mobile ? <Dialog open={open} onOpenChange={onOpenChange}>{triggers}<DialogContent aria-describedby={undefined} showCloseButton={false} style={mobileViewportStyle} className="composer-mobile-dialog gap-0 overflow-hidden p-0" data-testid="composer-mobile-dialog"><DialogTitle className="sr-only">{view === "agents" ? "选择负责人" : modelSupported ? "选择模型与思考强度" : "Agent 运行设置"}</DialogTitle><AnimatedBody>{body}</AnimatedBody></DialogContent></Dialog>
    : <Popover modal open={open} onOpenChange={onOpenChange}><PopoverAnchor asChild>{triggers}</PopoverAnchor><PopoverContent side="top" align="end" sideOffset={8} className="w-80 max-w-full p-0 shadow-sm" data-testid="composer-model-popover"><AnimatedBody>{body}</AnimatedBody></PopoverContent></Popover>;
}
