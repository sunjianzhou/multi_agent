export type DistilledConclusionSource =
  | "escalation_decision"
  | "review_approval"
  | "push_conclusion"
  | "manual";

export type DistilledConclusionStatus = "draft" | "confirmed" | "published";

export interface DistilledConclusion {
  id: string;
  companyId: string;
  issueId: string | null;
  projectId: string | null;
  topic: string;
  disagreement: string | null;
  humanDecision: string | null;
  finalConclusion: string;
  source: DistilledConclusionSource;
  sourceAgentId: string | null;
  sourceDecisionId: string | null;
  sourceRecordRequirementId: string | null;
  status: DistilledConclusionStatus;
  confirmedByUserId: string | null;
  confirmedAt: string | null;
  publishedAt: string | null;
  mainAgentNotifiedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface RecordConclusionInput {
  issueId?: string | null;
  topic: string;
  disagreement?: string | null;
  humanDecision?: string | null;
  finalConclusion: string;
}

export interface ConfirmConclusionInput {
  topic?: string;
  disagreement?: string | null;
  humanDecision?: string | null;
  finalConclusion?: string;
}
