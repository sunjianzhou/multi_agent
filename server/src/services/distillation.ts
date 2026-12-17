import { randomUUID } from "node:crypto";
import { and, desc, eq, sql } from "drizzle-orm";
import {
  agents,
  distilledConclusions,
  type Db,
  type DistilledConclusionRow,
} from "@paperclipai/db";
import {
  confirmConclusionInputSchema,
  recordConclusionInputSchema,
  type ConfirmConclusionInput,
  type DistilledConclusion,
  type DistilledConclusionSource,
  type DistilledConclusionStatus,
  type RecordConclusionInput,
} from "@paperclipai/shared";
import { notFound } from "../errors.js";
import { logger } from "../middleware/logger.js";

export type WakeMainAgentArgs = {
  companyId: string;
  mainAgentId: string;
  conclusion: DistilledConclusion;
};

export type DistillationDeps = {
  wakeMainAgent?: (args: WakeMainAgentArgs) => Promise<unknown>;
};

export type RecordConclusionOptions = {
  source: DistilledConclusionSource;
  projectId?: string | null;
  sourceAgentId?: string | null;
  sourceDecisionId?: string | null;
  sourceRecordRequirementId?: string | null;
  autoPublish?: boolean;
  confirmedByUserId?: string | null;
};

function toView(row: DistilledConclusionRow): DistilledConclusion {
  return {
    id: row.id,
    companyId: row.companyId,
    issueId: row.issueId,
    projectId: row.projectId,
    topic: row.topic,
    disagreement: row.disagreement,
    humanDecision: row.humanDecision,
    finalConclusion: row.finalConclusion,
    source: row.source,
    sourceAgentId: row.sourceAgentId,
    sourceDecisionId: row.sourceDecisionId,
    sourceRecordRequirementId: row.sourceRecordRequirementId,
    status: row.status,
    confirmedByUserId: row.confirmedByUserId,
    confirmedAt: row.confirmedAt?.toISOString() ?? null,
    publishedAt: row.publishedAt?.toISOString() ?? null,
    mainAgentNotifiedAt: row.mainAgentNotifiedAt?.toISOString() ?? null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

export async function findMainAgent(
  db: Db,
  companyId: string,
): Promise<{ id: string } | null> {
  const [agent] = await db
    .select({ id: agents.id })
    .from(agents)
    .where(
      and(
        eq(agents.companyId, companyId),
        sql`${agents.metadata}->>'isMainCoordinator' = 'true'`,
      ),
    )
    .limit(1);
  return agent ?? null;
}

export async function listConclusions(
  db: Db,
  companyId: string,
  opts: { issueId?: string; status?: DistilledConclusionStatus; limit?: number } = {},
): Promise<DistilledConclusion[]> {
  const conditions = [eq(distilledConclusions.companyId, companyId)];
  if (opts.issueId) conditions.push(eq(distilledConclusions.issueId, opts.issueId));
  if (opts.status) conditions.push(eq(distilledConclusions.status, opts.status));
  const rows = await db
    .select()
    .from(distilledConclusions)
    .where(and(...conditions))
    .orderBy(desc(distilledConclusions.createdAt))
    .limit(opts.limit ?? 100);
  return rows.map(toView);
}

async function findExistingSourceConclusion(
  db: Db,
  companyId: string,
  opts: RecordConclusionOptions,
): Promise<DistilledConclusionRow | null> {
  if (opts.source === "escalation_decision" && opts.sourceDecisionId) {
    const [row] = await db
      .select()
      .from(distilledConclusions)
      .where(
        and(
          eq(distilledConclusions.companyId, companyId),
          eq(distilledConclusions.source, "escalation_decision"),
          eq(distilledConclusions.sourceDecisionId, opts.sourceDecisionId),
        ),
      )
      .limit(1);
    return row ?? null;
  }
  if (opts.source === "review_approval" && opts.sourceRecordRequirementId) {
    const [row] = await db
      .select()
      .from(distilledConclusions)
      .where(
        and(
          eq(distilledConclusions.companyId, companyId),
          eq(distilledConclusions.source, "review_approval"),
          eq(distilledConclusions.sourceRecordRequirementId, opts.sourceRecordRequirementId),
        ),
      )
      .limit(1);
    return row ?? null;
  }
  return null;
}

async function publish(
  db: Db,
  companyId: string,
  conclusion: DistilledConclusion,
  deps?: DistillationDeps,
): Promise<DistilledConclusion> {
  const mainAgent = await findMainAgent(db, companyId);
  if (!mainAgent) return conclusion;

  const notifiedAt = new Date();
  await db
    .update(distilledConclusions)
    .set({ mainAgentNotifiedAt: notifiedAt, updatedAt: notifiedAt })
    .where(eq(distilledConclusions.id, conclusion.id));

  const view: DistilledConclusion = { ...conclusion, mainAgentNotifiedAt: notifiedAt.toISOString() };
  const wake =
    deps?.wakeMainAgent ??
    (async (args: WakeMainAgentArgs) => {
      const { heartbeatService } = await import("./heartbeat.js");
      try {
        await heartbeatService(db).wakeup(args.mainAgentId, {
          source: "on_demand",
          triggerDetail: "system",
          reason: "distilled_conclusion",
          payload: {
            conclusionId: args.conclusion.id,
            topic: args.conclusion.topic,
            humanDecision: args.conclusion.humanDecision,
            finalConclusion: args.conclusion.finalConclusion,
          },
          contextSnapshot: { source: "distilled_conclusion" },
        });
      } catch (err) {
        // Best-effort: the conclusion is already published; a failed main-agent
        // wake must not roll back the conclusion or fail the caller.
        logger.warn(
          { err, conclusionId: args.conclusion.id, mainAgentId: args.mainAgentId },
          "failed to wake the main agent on a distilled conclusion",
        );
        return null;
      }
    });
  await wake({ companyId, mainAgentId: mainAgent.id, conclusion: view });
  return view;
}

export async function recordConclusion(
  db: Db,
  companyId: string,
  input: RecordConclusionInput,
  opts: RecordConclusionOptions,
  deps?: DistillationDeps,
): Promise<DistilledConclusion> {
  const parsed = recordConclusionInputSchema.parse(input);

  const existing = await findExistingSourceConclusion(db, companyId, opts);
  if (existing) return toView(existing);

  const now = new Date();
  const [row] = await db
    .insert(distilledConclusions)
    .values({
      id: randomUUID(),
      companyId,
      issueId: parsed.issueId ?? null,
      projectId: opts.projectId ?? null,
      topic: parsed.topic,
      disagreement: parsed.disagreement ?? null,
      humanDecision: parsed.humanDecision ?? null,
      finalConclusion: parsed.finalConclusion,
      source: opts.source,
      sourceAgentId: opts.sourceAgentId ?? null,
      sourceDecisionId: opts.sourceDecisionId ?? null,
      sourceRecordRequirementId: opts.sourceRecordRequirementId ?? null,
      status: opts.autoPublish ? "published" : "draft",
      confirmedByUserId: opts.autoPublish ? opts.confirmedByUserId ?? null : null,
      confirmedAt: opts.autoPublish ? now : null,
      publishedAt: opts.autoPublish ? now : null,
    })
    .returning();

  const view = toView(row!);
  if (opts.autoPublish) {
    return publish(db, companyId, view, deps);
  }
  return view;
}

export async function confirmAndPublishConclusion(
  db: Db,
  companyId: string,
  conclusionId: string,
  input: ConfirmConclusionInput,
  actor: { userId: string },
  deps?: DistillationDeps,
): Promise<DistilledConclusion> {
  const parsed = confirmConclusionInputSchema.parse(input);

  const [existing] = await db
    .select()
    .from(distilledConclusions)
    .where(
      and(
        eq(distilledConclusions.companyId, companyId),
        eq(distilledConclusions.id, conclusionId),
      ),
    )
    .limit(1);
  if (!existing) throw notFound("Conclusion not found");
  if (existing.status === "published") return toView(existing);

  const now = new Date();
  const [updated] = await db
    .update(distilledConclusions)
    .set({
      topic: parsed.topic ?? existing.topic,
      disagreement: parsed.disagreement !== undefined ? parsed.disagreement : existing.disagreement,
      humanDecision: parsed.humanDecision !== undefined ? parsed.humanDecision : existing.humanDecision,
      finalConclusion: parsed.finalConclusion ?? existing.finalConclusion,
      status: "published",
      confirmedByUserId: actor.userId,
      confirmedAt: now,
      publishedAt: now,
      updatedAt: now,
    })
    .where(eq(distilledConclusions.id, conclusionId))
    .returning();

  return publish(db, companyId, toView(updated!), deps);
}

function clip(value: string, max: number): string {
  return value.length <= max ? value : value.slice(0, max);
}

export function deriveEscalationConclusion(
  decision: { title: string; body: string; options: Array<{ id: string; label: string }> },
  optionId: string,
  specBody: string,
): RecordConclusionInput {
  const chosen = decision.options.find((option) => option.id === optionId);
  return {
    topic: clip(decision.title, 500),
    disagreement: decision.body ? clip(decision.body, 4000) : null,
    humanDecision: clip(chosen?.label ?? optionId, 4000),
    finalConclusion: clip(specBody, 8000),
  };
}

export function deriveReviewApprovalConclusion(
  item: { requirement: { title: string }; lastReviewNote: string | null },
): RecordConclusionInput {
  return {
    topic: clip(item.requirement.title, 500),
    disagreement: null,
    humanDecision: "approved",
    finalConclusion: clip(item.lastReviewNote ?? "Approved", 8000),
  };
}

export async function recordReviewApprovalConclusion(
  db: Db,
  companyId: string,
  item: {
    id: string;
    reviewPhase: string | null;
    lastReviewedByUserId: string | null;
    requirement: { title: string };
    lastReviewNote: string | null;
  },
  deps?: DistillationDeps,
): Promise<DistilledConclusion | null> {
  if (item.reviewPhase !== "approved") return null;
  const isHuman = item.lastReviewedByUserId != null;
  return recordConclusion(
    db,
    companyId,
    deriveReviewApprovalConclusion(item),
    {
      source: "review_approval",
      sourceRecordRequirementId: item.id,
      autoPublish: isHuman,
      confirmedByUserId: isHuman ? item.lastReviewedByUserId : null,
    },
    deps,
  );
}
