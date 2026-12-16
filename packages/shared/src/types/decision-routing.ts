export interface DecisionRoutingPolicy {
  id: string;
  companyId: string;
  projectId: string | null;
  issueId: string | null;
  reviewerAgentId: string;
  implementerAgentId: string | null;
  frozenSpecDocumentKey: string;
  escalationAllowed: boolean;
}

export interface FrozenSpecOption {
  id: string;
  label: string;
  description?: string | null;
  specText: string;
}

export interface EscalateToHumanInput {
  issueId: string;
  conflictSummary: string;
  options: FrozenSpecOption[];
  reviewerAgentId: string;
  implementerAgentId: string;
}

export interface DecideEscalationInput {
  decisionId: string;
  optionId: string;
}

export interface FrozenSpecView {
  issueId: string;
  documentKey: string;
  revisionId: string;
  body: string;
  approvedByUserId: string;
  approvedAt: string;
  source: "initial" | "escalation_decision";
}
