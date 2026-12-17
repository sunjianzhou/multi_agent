import { randomUUID } from "node:crypto";
import { and, desc, eq, isNull } from "drizzle-orm";
import {
  decisionRoutingPolicies,
  decisions,
  documentRevisions,
  documents,
  frozenSpecApprovals,
  issueDocuments,
  issues,
  type DecisionRoutingPolicyRow,
  type Db,
} from "@paperclipai/db";
import type {
  DecisionOption,
  DecisionRoutingPolicy,
  DecideEscalationInput,
  EscalateToHumanInput,
  FrozenSpecView,
} from "@paperclipai/shared";
import { forbidden, notFound, unprocessable } from "../errors.js";
import { logger } from "../middleware/logger.js";
import type { AuthorizationActor } from "./authorization.js";
import { deriveEscalationConclusion, recordConclusion, type DistillationDeps } from "./distillation.js";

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

export async function resolveFrozenSpecDocumentKey(
  db: Db,
  companyId: string,
  issueId: string,
): Promise<string> {
  const [issue] = await db
    .select({ projectId: issues.projectId })
    .from(issues)
    .where(and(eq(issues.companyId, companyId), eq(issues.id, issueId)))
    .limit(1);
  const policy = await resolveDecisionRoutingPolicy(db, companyId, {
    issueId,
    projectId: issue?.projectId ?? undefined,
  });
  return policy?.frozenSpecDocumentKey ?? "frozen_spec";
}

export async function assertFrozenSpecDocumentWritable(
  db: Db,
  companyId: string,
  issueId: string,
  documentKey: string,
  actor: { actorType: "user" | "agent" },
): Promise<void> {
  if (actor.actorType === "user") return;
  const frozenKey = await resolveFrozenSpecDocumentKey(db, companyId, issueId);
  if (documentKey === frozenKey) {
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
  const frozenSpecDocumentKey = await resolveFrozenSpecDocumentKey(db, companyId, input.issueId);

  // Block the issue BEFORE the decision is created so the decision's `strict`
  // effect snapshots capture the blocked state and the effects run correctly.
  await db
    .update(issues)
    .set({ status: "blocked", updatedAt: new Date() })
    .where(and(eq(issues.companyId, companyId), eq(issues.id, input.issueId)));

  const optionSpecs: Record<string, { specText: string; frozenSpecDocumentKey: string }> = {};
  const options: DecisionOption[] = input.options.map((opt) => {
    optionSpecs[opt.id] = { specText: opt.specText, frozenSpecDocumentKey };
    return {
      id: opt.id,
      label: opt.label,
      description: opt.description ?? null,
      // No side-effect definitions. Escalating and deciding are pure spec
      // choices: `escalateToHuman` blocks the issue and `decideEscalation`
      // releases + reassigns + wakes the implementer explicitly, authorized by
      // the human's decision rather than the reviewer agent's `issue:mutate`.
      effects: [],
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

  return { decisionId: created.id };
}

type DecisionRoutingMetadata = {
  optionSpecs?: Record<string, { specText?: string; frozenSpecDocumentKey?: string }>;
  implementerAgentId?: string | null;
  reviewerAgentId?: string | null;
  issueId?: string;
};

export type DecideDecisionArgs = {
  id: string;
  optionId: string;
  decidedByUserId: string;
  userActor: AuthorizationActor;
};

export type WakeImplementerArgs = {
  companyId: string;
  issueId: string;
  implementerAgentId: string;
};

export type DecideEscalationDeps = {
  decideDecision?: (args: DecideDecisionArgs) => Promise<unknown>;
  wakeImplementer?: (args: WakeImplementerArgs) => Promise<unknown>;
  distillation?: DistillationDeps;
};

export async function decideEscalation(
  db: Db,
  companyId: string,
  input: DecideEscalationInput,
  actor: AuthorizationActor,
  deps?: DecideEscalationDeps,
): Promise<FrozenSpecView> {
  if (actor.type === "agent" || !actor.userId) {
    throw forbidden("Only a human can decide an escalation");
  }
  const approvedByUserId = actor.userId;

  const [decision] = await db
    .select()
    .from(decisions)
    .where(and(eq(decisions.companyId, companyId), eq(decisions.id, input.decisionId)))
    .limit(1);
  if (!decision) throw notFound("Decision not found");
  if (decision.status !== "open") throw unprocessable("Decision is not open");
  if (decision.expiresAt.getTime() <= Date.now()) throw unprocessable("Decision has expired");

  const routing = (decision.metadata as Record<string, unknown> | null)
    ?.decisionRouting as DecisionRoutingMetadata | undefined;

  const optionSpec = routing?.optionSpecs?.[input.optionId];
  if (!optionSpec?.specText) {
    throw unprocessable("Chosen option has no frozen spec text");
  }

  const documentKey = optionSpec.frozenSpecDocumentKey ?? "frozen_spec";
  const issueId = routing?.issueId ?? decision.originIssueId;

  // Freeze the chosen spec as a new revision of the issue document.
  const [existing] = await db
    .select({ documentId: issueDocuments.documentId })
    .from(issueDocuments)
    .where(
      and(
        eq(issueDocuments.companyId, companyId),
        eq(issueDocuments.issueId, issueId),
        eq(issueDocuments.key, documentKey),
      ),
    )
    .limit(1);

  let documentId = existing?.documentId;
  if (!documentId) {
    const [doc] = await db
      .insert(documents)
      .values({ companyId, latestBody: optionSpec.specText })
      .returning({ id: documents.id });
    documentId = doc!.id;
    await db.insert(issueDocuments).values({
      id: randomUUID(),
      companyId,
      issueId,
      documentId,
      key: documentKey,
    });
  }

  const [latest] = await db
    .select({ n: documentRevisions.revisionNumber })
    .from(documentRevisions)
    .where(eq(documentRevisions.documentId, documentId))
    .orderBy(desc(documentRevisions.revisionNumber))
    .limit(1);
  const nextNumber = (latest?.n ?? 0) + 1;

  const [revision] = await db
    .insert(documentRevisions)
    .values({
      id: randomUUID(),
      companyId,
      documentId,
      revisionNumber: nextNumber,
      body: optionSpec.specText,
    })
    .returning({ id: documentRevisions.id });

  await db
    .update(documents)
    .set({
      latestBody: optionSpec.specText,
      latestRevisionId: revision!.id,
      latestRevisionNumber: nextNumber,
      updatedAt: new Date(),
    })
    .where(eq(documents.id, documentId));

  const [approval] = await db
    .insert(frozenSpecApprovals)
    .values({
      id: randomUUID(),
      companyId,
      issueId,
      documentKey,
      revisionId: revision!.id,
      approvedByUserId,
      source: "escalation_decision",
      sourceDecisionId: input.decisionId,
    })
    .returning({ approvedAt: frozenSpecApprovals.approvedAt });

  const decideDecision =
    deps?.decideDecision ??
    (async (args: DecideDecisionArgs) => {
      const { decisionService } = await import("./decisions.js");
      return decisionService(db, { wakeOriginAgent: async () => {} }).decide(args);
    });

  const wakeImplementer =
    deps?.wakeImplementer ??
    (async (args: WakeImplementerArgs) => {
      const [{ heartbeatService }, { queueIssueAssignmentWakeup }] = await Promise.all([
        import("./heartbeat.js"),
        import("./issue-assignment-wakeup.js"),
      ]);
      await queueIssueAssignmentWakeup({
        heartbeat: heartbeatService(db),
        issue: { id: args.issueId, assigneeAgentId: args.implementerAgentId, status: "todo" },
        reason: "issue_assigned",
        mutation: "decision_routing.escalation_decided",
        contextSource: "decision_routing.escalation_decided",
        requestedByActorType: "user",
        requestedByActorId: approvedByUserId,
        requestedByActorCompanyId: companyId,
      });
    });

  await decideDecision({
    id: input.decisionId,
    optionId: input.optionId,
    decidedByUserId: approvedByUserId,
    userActor: actor,
  });

  // Explicitly release the issue and wake the implementer. The decision's own
  // effects can be skipped when the issue was blocked after the decision was
  // snapshotted, so we do not rely on them to unblock the lane.
  const implementerAgentId = routing?.implementerAgentId ?? null;
  if (issueId) {
    await db
      .update(issues)
      .set({
        status: "todo",
        ...(implementerAgentId ? { assigneeAgentId: implementerAgentId } : {}),
        updatedAt: new Date(),
      })
      .where(and(eq(issues.companyId, companyId), eq(issues.id, issueId)));
  }

  if (issueId && implementerAgentId) {
    await wakeImplementer({ companyId, issueId, implementerAgentId });
  }

  // Distill the human's escalation decision into a structured conclusion and
  // push it to the main agent. Best-effort: the decision is already committed,
  // released, and the implementer woken — a distillation failure must not fail
  // the caller.
  if (issueId) {
    try {
      await recordConclusion(
        db,
        companyId,
        {
          ...deriveEscalationConclusion(decision, input.optionId, optionSpec.specText),
          issueId,
        },
        {
          source: "escalation_decision",
          sourceDecisionId: input.decisionId,
          autoPublish: true,
          confirmedByUserId: approvedByUserId,
        },
        deps?.distillation,
      );
    } catch (err) {
      logger.warn({ err, decisionId: input.decisionId }, "failed to distill escalation decision");
    }
  }

  return {
    issueId,
    documentKey,
    revisionId: revision!.id,
    body: optionSpec.specText,
    approvedByUserId,
    approvedAt: approval!.approvedAt.toISOString(),
    source: "escalation_decision",
  };
}
