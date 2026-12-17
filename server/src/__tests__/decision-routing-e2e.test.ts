import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import {
  activityLog,
  agents,
  authUsers,
  companies,
  companyMemberships,
  createDb,
  decisionEffectExecutions,
  decisionTargetIssues,
  decisions,
  documentRevisions,
  documents,
  frozenSpecApprovals,
  heartbeatRuns,
  issueDocuments,
  issues,
  projects,
} from "@paperclipai/db";
import {
  getEmbeddedPostgresTestSupport,
  startEmbeddedPostgresTestDatabase,
} from "./helpers/embedded-postgres.js";
import {
  decideEscalation,
  escalateToHuman,
  getCurrentFrozenSpec,
} from "../services/decision-routing.js";

const support = await getEmbeddedPostgresTestSupport();
const describePg = support.supported ? describe : describe.skip;

if (!support.supported) {
  console.warn(
    `Skipping decision routing E2E tests on this host: ${support.reason ?? "unsupported environment"}`,
  );
}

describePg("decision routing end-to-end", () => {
  let db!: ReturnType<typeof createDb>;
  let tempDb: Awaited<ReturnType<typeof startEmbeddedPostgresTestDatabase>> | null = null;
  let companyId: string;
  let reviewerAgentId: string;
  let implementerAgentId: string;
  let projectId: string;
  let issueId: string;
  let runId: string;
  let originResponsibleUserId: string;
  let decidedByUserId: string;

  beforeAll(async () => {
    tempDb = await startEmbeddedPostgresTestDatabase("paperclip-decision-routing-e2e-");
    db = createDb(tempDb.connectionString);
  }, 30_000);

  beforeEach(async () => {
    process.env.PAPERCLIP_DECISION_SIGNING_SECRET = "0123456789abcdef0123456789abcdef";
    companyId = randomUUID();
    reviewerAgentId = randomUUID();
    implementerAgentId = randomUUID();
    projectId = randomUUID();
    issueId = randomUUID();
    runId = randomUUID();
    originResponsibleUserId = `origin-${randomUUID()}`;
    decidedByUserId = `decider-${randomUUID()}`;
    const now = new Date();

    await db.insert(companies).values({
      id: companyId,
      name: "Decision routing E2E",
      issuePrefix: `E${companyId.slice(0, 6)}`,
      requireBoardApprovalForNewAgents: false,
    });
    await db.insert(authUsers).values([
      { id: originResponsibleUserId, name: "Origin", email: `${originResponsibleUserId}@example.test`, createdAt: now, updatedAt: now },
      { id: decidedByUserId, name: "Decider", email: `${decidedByUserId}@example.test`, createdAt: now, updatedAt: now },
    ]);
    await db.insert(companyMemberships).values([
      { companyId, principalType: "user", principalId: originResponsibleUserId, status: "active", membershipRole: "member" },
      { companyId, principalType: "user", principalId: decidedByUserId, status: "active", membershipRole: "member" },
    ]);
    await db.insert(agents).values([
      { id: reviewerAgentId, companyId, name: "Reviewer", role: "engineer", status: "active", adapterType: "codex_local", adapterConfig: {}, runtimeConfig: {}, permissions: {} },
      { id: implementerAgentId, companyId, name: "Implementer", role: "engineer", status: "active", adapterType: "codex_local", adapterConfig: {}, runtimeConfig: {}, permissions: {} },
    ]);
    await db.insert(projects).values({ id: projectId, companyId, name: "E2E project" });
    await db.insert(issues).values({
      id: issueId,
      companyId,
      projectId,
      title: "Escalated issue",
      status: "in_progress",
      priority: "medium",
      assigneeAgentId: implementerAgentId,
      responsibleUserId: originResponsibleUserId,
    });
    await db.insert(heartbeatRuns).values({
      id: runId,
      companyId,
      agentId: reviewerAgentId,
      status: "running",
      responsibleUserId: originResponsibleUserId,
      contextSnapshot: { issueId },
    });
  });

  afterEach(async () => {
    delete process.env.PAPERCLIP_DECISION_SIGNING_SECRET;
    await db.delete(frozenSpecApprovals);
    await db.delete(issueDocuments);
    await db.delete(documentRevisions);
    await db.delete(documents);
    await db.delete(decisionEffectExecutions);
    await db.delete(decisionTargetIssues);
    await db.delete(decisions);
    await db.delete(activityLog);
    await db.delete(heartbeatRuns);
    await db.delete(issues);
    await db.delete(projects);
    await db.delete(agents);
    await db.delete(companyMemberships);
    await db.delete(authUsers);
    await db.delete(companies);
  });

  afterAll(async () => {
    await tempDb?.cleanup();
  });

  const agentActor = () => ({
    type: "agent" as const,
    companyId,
    agentId: reviewerAgentId,
    runId,
    source: "agent_jwt" as const,
    onBehalfOfUserId: originResponsibleUserId,
    onBehalfOfMemberships: [{ companyId, membershipRole: "member", status: "active" }],
  });
  const boardActor = () => ({
    type: "board" as const,
    userId: decidedByUserId,
    companyIds: [companyId],
    source: "session" as const,
    memberships: [{ companyId, membershipRole: "member", status: "active" }],
  });

  it("escalates through the real decision engine, and the human decision freezes the spec and releases the issue", async () => {
    // Real decision engine — no injected createDecision.
    const { decisionId } = await escalateToHuman(
      db,
      companyId,
      {
        issueId,
        conflictSummary: "drag conflicts with click",
        options: [
          { id: "keep_drag", label: "Keep drag", specText: "drag spec" },
          { id: "use_click", label: "Use click", specText: "click spec" },
        ],
        reviewerAgentId,
        implementerAgentId,
      },
      agentActor(),
      reviewerAgentId,
      runId,
    );

    // A real, non-resuming decision row exists and the issue is blocked.
    const [decision] = await db.select().from(decisions).where(eq(decisions.id, decisionId));
    expect(decision).toBeDefined();
    expect(decision!.status).toBe("open");
    expect(decision!.continuationPolicy).toBe("none");
    expect(decision!.originAgentId).toBe(reviewerAgentId);
    expect(decision!.originIssueId).toBe(issueId);
    expect(decision!.options).toHaveLength(2);
    for (const option of decision!.options) expect(option.effects).toEqual([]);

    const [blocked] = await db
      .select({ status: issues.status })
      .from(issues)
      .where(eq(issues.id, issueId));
    expect(blocked?.status).toBe("blocked");

    // Real decision engine + real release; only the wake is spied so the E2E
    // stays independent of the full heartbeat wake machinery (covered upstream).
    const woken: Array<Record<string, unknown>> = [];
    const spec = await decideEscalation(
      db,
      companyId,
      { decisionId, optionId: "use_click" },
      boardActor(),
      { wakeImplementer: async (input: Record<string, unknown>) => { woken.push(input); } },
    );

    expect(spec.body).toBe("click spec");
    expect(spec.source).toBe("escalation_decision");
    expect(spec.approvedByUserId).toBe(decidedByUserId);

    // The frozen spec is persisted as an approval + revision, linked to the decision.
    const current = await getCurrentFrozenSpec(db, companyId, issueId);
    expect(current?.body).toBe("click spec");
    const approvals = await db
      .select()
      .from(frozenSpecApprovals)
      .where(eq(frozenSpecApprovals.issueId, issueId));
    expect(approvals).toHaveLength(1);
    expect(approvals[0]?.source).toBe("escalation_decision");
    expect(approvals[0]?.sourceDecisionId).toBe(decisionId);
    expect(approvals[0]?.approvedByUserId).toBe(decidedByUserId);

    // The decision is decided with the chosen option.
    const [decided] = await db.select().from(decisions).where(eq(decisions.id, decisionId));
    expect(decided?.status).toBe("decided");
    expect(decided?.chosenOptionId).toBe("use_click");

    // The issue is released and reassigned to the implementer, and the wake is triggered.
    const [released] = await db
      .select({ status: issues.status, assigneeAgentId: issues.assigneeAgentId })
      .from(issues)
      .where(eq(issues.id, issueId));
    expect(released?.status).toBe("todo");
    expect(released?.assigneeAgentId).toBe(implementerAgentId);
    expect(woken).toEqual([{ companyId, issueId, implementerAgentId }]);
  });
});
