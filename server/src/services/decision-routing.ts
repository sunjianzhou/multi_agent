import { and, desc, eq, isNull } from "drizzle-orm";
import {
  decisionRoutingPolicies,
  documentRevisions,
  frozenSpecApprovals,
  issues,
  type DecisionRoutingPolicyRow,
  type Db,
} from "@paperclipai/db";
import type {
  DecisionOption,
  DecisionRoutingPolicy,
  EscalateToHumanInput,
  FrozenSpecView,
} from "@paperclipai/shared";
import { forbidden } from "../errors.js";
import type { AuthorizationActor } from "./authorization.js";

function toPolicy(row: DecisionRoutingPolicyRow): DecisionRoutingPolicy {
  return {
    id: row.id,
    companyId: row.companyId,
    projectId: row.projectId,
    issueId: row.issueId,
    reviewerAgentId: row.reviewerAgentId,
    implementerAgentId: row.implementerAgentId,
    frozenSpecDocumentKey: row.frozenSpecDocumentKey,
    escalationAllowed: row.escalationAllowed,
  };
}

export async function resolveDecisionRoutingPolicy(
  db: Db,
  companyId: string,
  opts: { issueId?: string; projectId?: string },
): Promise<DecisionRoutingPolicy | null> {
  const { issueId, projectId } = opts;

  if (issueId) {
    const [row] = await db
      .select()
      .from(decisionRoutingPolicies)
      .where(
        and(
          eq(decisionRoutingPolicies.companyId, companyId),
          eq(decisionRoutingPolicies.issueId, issueId),
        ),
      )
      .limit(1);
    if (row) return toPolicy(row);
  }

  if (projectId) {
    const [row] = await db
      .select()
      .from(decisionRoutingPolicies)
      .where(
        and(
          eq(decisionRoutingPolicies.companyId, companyId),
          eq(decisionRoutingPolicies.projectId, projectId),
          isNull(decisionRoutingPolicies.issueId),
        ),
      )
      .limit(1);
    if (row) return toPolicy(row);
  }

  const [row] = await db
    .select()
    .from(decisionRoutingPolicies)
    .where(
      and(
        eq(decisionRoutingPolicies.companyId, companyId),
        isNull(decisionRoutingPolicies.projectId),
        isNull(decisionRoutingPolicies.issueId),
      ),
    )
    .limit(1);
  return row ? toPolicy(row) : null;
}

export async function getCurrentFrozenSpec(
  db: Db,
  companyId: string,
  issueId: string,
): Promise<FrozenSpecView | null> {
  const [row] = await db
    .select({
      issueId: frozenSpecApprovals.issueId,
      documentKey: frozenSpecApprovals.documentKey,
      revisionId: frozenSpecApprovals.revisionId,
      body: documentRevisions.body,
      approvedByUserId: frozenSpecApprovals.approvedByUserId,
      approvedAt: frozenSpecApprovals.approvedAt,
      source: frozenSpecApprovals.source,
    })
    .from(frozenSpecApprovals)
    .innerJoin(documentRevisions, eq(documentRevisions.id, frozenSpecApprovals.revisionId))
    .where(
      and(
        eq(frozenSpecApprovals.companyId, companyId),
        eq(frozenSpecApprovals.issueId, issueId),
      ),
    )
    .orderBy(desc(frozenSpecApprovals.approvedAt))
    .limit(1);

  if (!row) return null;

  return {
    issueId: row.issueId,
    documentKey: row.documentKey,
    revisionId: row.revisionId,
    body: row.body,
    approvedByUserId: row.approvedByUserId,
    approvedAt: row.approvedAt.toISOString(),
    source: row.source as "initial" | "escalation_decision",
  };
}

export function assertFrozenSpecWritableByActor(actor: {
  actorType: "user" | "agent";
}): void {
  if (actor.actorType === "agent") {
    throw forbidden("Frozen spec can only be changed by a human decision");
  }
}

const THIRTY_DAYS_MS = 30 * 86_400_000;

export type EscalateDecisionArgs = {
  companyId: string;
  actor: AuthorizationActor;
  agentId: string;
  runId: string;
  title: string;
  body: string;
  options: DecisionOption[];
  expiresAt: Date;
  continuationPolicy: "none";
  metadata: Record<string, unknown>;
};

export type EscalateDecisionDeps = {
  createDecision?: (args: EscalateDecisionArgs) => Promise<{ id: string }>;
};

export async function escalateToHuman(
  db: Db,
  companyId: string,
  input: EscalateToHumanInput,
  actor: AuthorizationActor,
  agentId: string,
  runId: string,
  deps?: EscalateDecisionDeps,
): Promise<{ decisionId: string }> {
  const policy = await resolveDecisionRoutingPolicy(db, companyId, { issueId: input.issueId });
  const frozenSpecDocumentKey = policy?.frozenSpecDocumentKey ?? "frozen_spec";

  const optionSpecs: Record<string, { specText: string; frozenSpecDocumentKey: string }> = {};
  const options: DecisionOption[] = input.options.map((opt) => {
    optionSpecs[opt.id] = { specText: opt.specText, frozenSpecDocumentKey };
    return {
      id: opt.id,
      label: opt.label,
      description: opt.description ?? null,
      effects: [
        {
          type: "update_issue_status",
          targetIssueId: input.issueId,
          staleness: "strict",
          status: "todo",
        },
        {
          type: "assign_issue",
          targetIssueId: input.issueId,
          staleness: "strict",
          assigneeAgentId: input.implementerAgentId,
        },
      ],
    };
  });

  const createDecision =
    deps?.createDecision ??
    (async (args: EscalateDecisionArgs) => {
      const { decisionService } = await import("./decisions.js");
      return decisionService(db, { wakeOriginAgent: async () => {} }).create(args);
    });

  const created = await createDecision({
    companyId,
    actor,
    agentId,
    runId,
    title: `Escalation: ${input.conflictSummary}`,
    body: input.conflictSummary,
    options,
    expiresAt: new Date(Date.now() + THIRTY_DAYS_MS),
    continuationPolicy: "none",
    metadata: {
      decisionRouting: {
        optionSpecs,
        implementerAgentId: input.implementerAgentId,
        reviewerAgentId: input.reviewerAgentId,
        issueId: input.issueId,
      },
    },
  });

  await db
    .update(issues)
    .set({ status: "blocked", updatedAt: new Date() })
    .where(and(eq(issues.companyId, companyId), eq(issues.id, input.issueId)));

  return { decisionId: created.id };
}
