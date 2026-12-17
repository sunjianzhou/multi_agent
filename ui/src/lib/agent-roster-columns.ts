export const agentRosterColumns = [
  { id: "status", label: "状态" },
  { id: "harness", label: "Harness" },
  { id: "model", label: "默认模型" },
  { id: "connection", label: "连接" },
  { id: "createdBy", label: "创建者" },
] as const;

export type AgentRosterColumnId = (typeof agentRosterColumns)[number]["id"];

export const allAgentRosterColumns: readonly AgentRosterColumnId[] = agentRosterColumns.map(
  (column) => column.id,
);

export const defaultAgentRosterColumns: readonly AgentRosterColumnId[] = allAgentRosterColumns;

export function normalizeAgentRosterColumns(
  value: unknown,
  fallback: readonly AgentRosterColumnId[] = defaultAgentRosterColumns,
): AgentRosterColumnId[] {
  if (!Array.isArray(value)) return [...fallback];
  const selected = new Set(
    value.filter((id): id is AgentRosterColumnId =>
      allAgentRosterColumns.includes(id as AgentRosterColumnId),
    ),
  );
  return allAgentRosterColumns.filter((id) => selected.has(id));
}
