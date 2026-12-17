import { lazy, Suspense, useEffect, useMemo, useRef, useState, type ReactNode, type SetStateAction } from "react";
import { createPortal } from "react-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, Ellipsis, Pencil, X } from "lucide-react";
import type { Agent } from "@paperclipai/shared";
import { accessApi } from "@/api/access";
import { agentsApi } from "@/api/agents";
import { describeError } from "@/api/errors";
import { bindAccount } from "@/lib/account-scope";
import { aiConnectionsApi } from "@/api/ai-connections";
import { getAdapterLabel } from "@/adapters/adapter-display-registry";
import { bulkAgentDisabledReason, bulkAgentHarness } from "@/lib/bulk-agent-settings";
import { useCloudHarnessPolicy } from "@/hooks/useCloudHarnessPolicy";
import { useCloudInstance } from "@/hooks/useCloudInstance";
import { useAgentRosterColumnPreferences } from "@/hooks/useAgentRosterColumnPreferences";
import { resolveAgentCreatorProfile } from "@/lib/agent-creator";
import { agentRosterColumns, type AgentRosterColumnId } from "@/lib/agent-roster-columns";
import { buildAgentRosterIndex } from "@/lib/agent-roster-filters";
import { buildCompanyUserProfileMap } from "@/lib/company-members";
import { queryKeys } from "@/lib/queryKeys";
import { Identity } from "@/components/Identity";
import { QueryErrorState, useQueryView } from "@/components/QueryView";
import { AgentStatusBadge } from "@/components/StatusBadge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { FlyoutAppearanceProvider, FlyoutHeader, FlyoutOptions } from "@/components/ui/flyout";

const AgentBulkSettingsSheet = lazy(() => import("./AgentBulkSettingsSheet").then(m => ({ default: m.AgentBulkSettingsSheet })));

function AgentRosterColumnSettings({
  visibleColumnSet,
  onToggleColumn,
  onResetDefaults,
}: {
  visibleColumnSet: ReadonlySet<AgentRosterColumnId>;
  onToggleColumn: (column: AgentRosterColumnId, enabled: boolean) => void;
  onResetDefaults: () => void;
}) {
  return (
    <FlyoutAppearanceProvider>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button
            type="button"
            variant="ghost"
            size="icon-xs"
            className="task-list-settings-trigger"
            aria-label="列"
          >
            <Ellipsis aria-hidden />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="task-list-options" aria-label="列">
          <DropdownMenuLabel asChild>
            <FlyoutHeader className="task-list-options-heading">列</FlyoutHeader>
          </DropdownMenuLabel>
          <FlyoutOptions className="task-list-options-items">
            {agentRosterColumns.map((column) => (
              <DropdownMenuCheckboxItem
                key={column.id}
                className="task-list-options-item"
                checked={visibleColumnSet.has(column.id)}
                onSelect={(event) => event.preventDefault()}
                onCheckedChange={(checked) => onToggleColumn(column.id, checked === true)}
              >
                {column.label}
              </DropdownMenuCheckboxItem>
            ))}
            <DropdownMenuItem
              className="task-list-options-reset"
              onSelect={(event) => {
                event.preventDefault();
                onResetDefaults();
              }}
            >
              恢复默认
            </DropdownMenuItem>
          </FlyoutOptions>
        </DropdownMenuContent>
      </DropdownMenu>
    </FlyoutAppearanceProvider>
  );
}

/** Shared by both roster layouts. Mount with a company key to isolate selection. */
export function AgentBulkRoster({ companyId, agents, visibleAgents, renderAgent, renderChat, renderStatus }: {
  companyId: string; agents: Agent[]; visibleAgents: Agent[]; renderAgent: (agent: Agent) => ReactNode;
  renderChat?: (agent: Agent) => ReactNode;
  renderStatus?: (agent: Agent) => ReactNode;
}) {
  const client = useQueryClient();
  const cloud = Boolean(useCloudInstance());
  const harnessPolicy = useCloudHarnessPolicy();
  const openingRef = useRef(false);
  const [opening, setOpening] = useState(false);
  const [openError, setOpenError] = useState("");
  const [selected, setSelected] = useState<string[]>([]);
  const selectionRevision = useRef(0);
  const changeSelection = (next: SetStateAction<string[]>) => {
    selectionRevision.current += 1;
    setSelected(next);
  };
  const [editing, setEditing] = useState<Agent[] | null>(null);
  const [notice, setNotice] = useState("");
  const { columns: visibleColumns, toggleColumn, resetColumns } = useAgentRosterColumnPreferences(companyId);
  const visibleColumnSet = useMemo(() => new Set<AgentRosterColumnId>(visibleColumns), [visibleColumns]);
  const showCreatedBy = visibleColumnSet.has("createdBy");
  const accounts = useQuery({ queryKey: ["ai-connections", companyId], queryFn: () => aiConnectionsApi.list(companyId) });
  const userDirectory = useQuery({
    queryKey: queryKeys.access.companyUserDirectory(companyId),
    queryFn: () => accessApi.listUserDirectory(companyId),
    enabled: showCreatedBy,
  });
  const userDirectoryView = useQueryView(userDirectory);
  const userDirectoryFailed = showCreatedBy && userDirectoryView.kind === "error" && userDirectory.data === undefined;
  const userProfiles = useMemo(
    () => buildCompanyUserProfileMap(userDirectory.data?.users),
    [userDirectory.data?.users],
  );
  const directoryLoaded = userDirectory.data !== undefined;
  const visible = visibleAgents;
  const rosterIndex = useMemo(() => buildAgentRosterIndex(agents, accounts.data), [agents, accounts.data]);
  const selectable = visible.filter(a => !bulkAgentDisabledReason(a, cloud, harnessPolicy));
  const selectedAgents = useMemo(() => agents.filter(a => selected.includes(a.id) && !bulkAgentDisabledReason(a, cloud, harnessPolicy)), [agents, selected, cloud, harnessPolicy]);
  const [lastSelection, setLastSelection] = useState<Agent[]>([]);
  useEffect(() => { if (selectedAgents.length) setLastSelection(selectedAgents); }, [selectedAgents]);
  // Retain the card contents while it drops out, so its width does not collapse mid-animation.
  const actionAgents = selectedAgents.length ? selectedAgents : lastSelection;
  const groups = [...new Set(actionAgents.map(bulkAgentHarness))];
  const all = selectable.length > 0 && selectable.every(a => selected.includes(a.id));
  const some = selectable.some(a => selected.includes(a.id));
  const hidden = actionAgents.filter(a => !visible.includes(a)).length;
  const toggleAll = () => changeSelection(all ? selected.filter(id => !selectable.some(a => a.id === id)) : [...new Set([...selected, ...selectable.map(a => a.id)])]);

  async function openEditor(harness: string) {
    if (openingRef.current) return;
    openingRef.current = true; setOpening(true); setOpenError("");
    const account = bindAccount(client);
    const revision = selectionRevision.current;
    try {
      await account.whenAccountReady();
      if (!account.isCurrentAccount() || revision !== selectionRevision.current) return;
      const complete = await Promise.all(selectedAgents.filter(a => bulkAgentHarness(a) === harness)
        .map(a => agentsApi.get(a.id, companyId, { cache: "no-store", fresh: true })));
      if (!account.isCurrentAccount() || revision !== selectionRevision.current) return;
      // The display cache excludes private runtime fields. Only complete,
      // freshly authorized agents can become the editor's optimistic base.
      if (complete.some(a => a.companyId !== companyId || bulkAgentHarness(a) !== harness || bulkAgentDisabledReason(a, cloud, harnessPolicy))) {
        setOpenError("所选 Agent 已变化，请刷新列表后重新选择。");
        return;
      }
      setEditing(complete);
    } catch (error) {
      if (account.isCurrentScope() && revision === selectionRevision.current) setOpenError(describeError(error).body);
    } finally { openingRef.current = false; setOpening(false); }
  }

  return <div className="space-y-4">
    {createPortal(<div role="region" aria-label="批量操作" aria-hidden={selectedAgents.length === 0} inert={selectedAgents.length === 0}
      data-state={selectedAgents.length > 0 ? "open" : "closed"} className="agent-selection-bar flex flex-wrap items-center gap-3 rounded-lg border bg-background p-3">
      <span className="text-sm font-medium">已选择 {actionAgents.length} 个</span>
      {hidden > 0 && <span className="text-xs text-muted-foreground">{hidden} 个被筛选隐藏</span>}
      {groups.length > 1 && <span className="text-xs text-muted-foreground">请选择要编辑的 Harness</span>}
      <div className="flex flex-1 flex-wrap items-center justify-end gap-2">{groups.map(h => <Button key={h} size="sm" variant="outline" disabled={opening} onClick={() => void openEditor(h)}>
        <Pencil className="size-3.5" aria-hidden />{groups.length === 1 ? "编辑连接与模型" : `编辑 ${actionAgents.filter(a => bulkAgentHarness(a) === h).length} 个 ${getAdapterLabel(h)}`}
      </Button>)}<Button size="icon-sm" variant="ghost" aria-label="清除选择" onClick={() => changeSelection([])}><X className="size-4" /></Button></div>
    </div>, document.body)}
    {opening && <p role="status" className="text-sm text-muted-foreground">正在加载当前 Agent 设置…</p>}
    {openError && <p role="alert" className="text-sm text-destructive">{openError}</p>}
    {userDirectoryFailed && (
      <QueryErrorState
        size="inline"
        error={userDirectoryView.error}
        action="加载创建者详情"
        onRetry={userDirectoryView.retry}
        retrying={userDirectoryView.isFetching}
      />
    )}
    {notice && <p role="status" className="flex items-center gap-2 text-sm"><Check className="size-4" aria-hidden />{notice}</p>}
    <div className="overflow-x-auto"><table aria-label="Agent 列表" className="agent-roster w-full text-left text-sm">
      <thead className="text-xs text-muted-foreground [&_th]:px-3 [&_th]:py-3 [&_th]:font-normal"><tr>
        <th className="w-10"><Checkbox aria-label="选择所有可见且可编辑的 Agent" checked={all ? true : some ? "indeterminate" : false} disabled={!selectable.length} onCheckedChange={toggleAll} /></th>
        <th scope="col">{visible.length} 个 Agent</th>
        {renderChat && <th scope="col"><span className="sr-only">对话</span></th>}
        {visibleColumnSet.has("status") && <th scope="col">状态</th>}
        {visibleColumnSet.has("harness") && <th scope="col">Harness</th>}
        {visibleColumnSet.has("model") && <th scope="col">默认模型</th>}
        {visibleColumnSet.has("connection") && <th scope="col">连接</th>}
        {showCreatedBy && <th scope="col">创建者</th>}
        <th scope="col" className="w-10 text-right">
          <AgentRosterColumnSettings
            visibleColumnSet={visibleColumnSet}
            onToggleColumn={toggleColumn}
            onResetDefaults={resetColumns}
          />
        </th>
      </tr></thead>
      <tbody>{visible.map(agent => {
        const metadata = rosterIndex.byAgentId.get(agent.id)!;
        const creator = showCreatedBy
          ? resolveAgentCreatorProfile(agent.createdByUserId, userProfiles, directoryLoaded)
          : null;
        return <tr key={agent.id} data-state={selected.includes(agent.id) ? "selected" : undefined} className="group/agent-row border-t border-border data-[state=selected]:bg-accent/30 hover:bg-accent/50 focus-within:bg-accent/50 [&_td]:px-3 [&_td]:align-middle">
        <td title={bulkAgentDisabledReason(agent, cloud, harnessPolicy)}><Checkbox aria-label={`选择 ${agent.name}`} checked={selectedAgents.some(a => a.id === agent.id)} disabled={!!bulkAgentDisabledReason(agent, cloud, harnessPolicy)} onCheckedChange={value => changeSelection(value ? [...new Set([...selected, agent.id])] : selected.filter(id => id !== agent.id))} /></td>
        <td className="min-w-64 p-0">{renderAgent(agent)}</td>
        {renderChat && <td>{renderChat(agent)}</td>}
        {visibleColumnSet.has("status") && <td>{renderStatus ? renderStatus(agent) : <AgentStatusBadge status={agent.status} />}</td>}
        {visibleColumnSet.has("harness") && <td className="whitespace-nowrap text-xs">{metadata.harness.label}</td>}
        {visibleColumnSet.has("model") && <td className="text-xs">{metadata.model.label}</td>}
        {visibleColumnSet.has("connection") && <td className="text-xs">{metadata.connection.label}</td>}
        {showCreatedBy && (
          <td className="text-xs">
            {creator ? (
              <Identity
                name={creator.label}
                avatarUrl={creator.avatarUrl}
                size="sm"
                className={creator.isFormerMember ? "max-w-44 text-muted-foreground" : "max-w-44"}
              />
            ) : userDirectoryFailed && agent.createdByUserId ? (
              <span className="text-muted-foreground">无法加载</span>
            ) : (
              <span className="text-muted-foreground">—</span>
            )}
          </td>
        )}
        <td aria-hidden="true" />
      </tr>;
      })}</tbody>
    </table></div>
    {!visible.length && <p className="py-8 text-center text-sm text-muted-foreground">没有符合这些筛选条件的 Agent。</p>}
    {editing && <Suspense fallback={<p role="status" className="text-sm text-muted-foreground">正在加载编辑器…</p>}><AgentBulkSettingsSheet companyId={companyId} agents={editing} totalSelected={selectedAgents.length} onClose={(updatedIds, complete) => {
      setEditing(null);
      if (updatedIds.length) {
        changeSelection(ids => ids.filter(id => !(complete ? editing.map(a => a.id) : updatedIds).includes(id)));
        setNotice(`已更新 ${updatedIds.length} 个 ${getAdapterLabel(bulkAgentHarness(editing[0]))} Agent。`);
      }
    }} /></Suspense>}
  </div>;
}
