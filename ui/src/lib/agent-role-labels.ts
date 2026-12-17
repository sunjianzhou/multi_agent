import type { AgentRole } from "@paperclipai/shared";

const AGENT_ROLE_LABELS_ZH: Record<AgentRole, string> = {
  ceo: "CEO",
  cto: "CTO",
  cmo: "CMO",
  cfo: "CFO",
  security: "安全",
  engineer: "工程师",
  designer: "设计师",
  pm: "PM",
  qa: "QA",
  devops: "DevOps",
  researcher: "研究员",
  general: "通用",
};

export function agentRoleLabel(role: string): string {
  return AGENT_ROLE_LABELS_ZH[role as AgentRole] ?? role;
}

export const agentRoleLabels: Record<string, string> = AGENT_ROLE_LABELS_ZH;
