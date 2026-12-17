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
  distilledConclusions,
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
import { decideEscalation, escalateToHuman } from "../services/decision-routing.js";

const support = await getEmbeddedPostgresTestSupport();
const describePg = support.supported ? describe : describe.skip;

describePg("decision distillation end-to-end", () => {
  let db!: ReturnType<typeof createDb>;
  let tempDb: Awaited<ReturnType<typeof startEmbeddedPostgresTestDatabase>> | null = null;
  let companyId: string;
  let reviewerAgentId: string;
  let implementerAgentId: string;
  let mainAgentId: string;
  let projectId: string;
  let issueId: string;
  let runId: string;
  let originResponsibleUserId: string;
  let decidedByUserId: string;

  beforeAll(async () => {
    tempDb = await startEmbeddedPostgresTestDatabase("paperclip-distillation-e2e-");
    db = createDb(tempDb.connectionString);
  }, 30_000);

  beforeEach(async () => {
    process.env.PAPERCLIP_DECISION_SIGNING_SECRET = "0123456789abcdef0123456789abcdef";
    companyId = randomUUID();
    reviewerAgentId = randomUUID();
    implementerAgentId = randomUUID();
    mainAgentId = randomUUID();
    projectId = randomUUID();
    issueId = randomUUID();
    runId = randomUUID();
    originResponsibleUserId = `origin-${randomUUID()}`;
    decidedByUserId = `decider-${randomUUID()}`;
    const now = new Date();

    await db.insert(companies).values({
      id: companyId,
      name: "Distillation E2E",
      issuePrefix: `D${companyId.slice(0, 6)}`,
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
      { id: mainAgentId, companyId, name: "Main", role: "engineer", status: "active", adapterType: "codex_local", adapterConfig: {}, runtimeConfig: {}, permissions: {}, metadata: { isMainCoordinator: true } },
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
    await db.delete(distilledConclusions);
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

  it("escalating and deciding distills a published conclusion and notifies the main agent", async () => {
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

    const wokenMain: Array<Record<string, unknown>> = [];
    const spec = await decideEscalation(
      db,
      companyId,
      { decisionId, optionId: "use_click" },
      boardActor(),
      {
        wakeImplementer: async () => {},
        distillation: {
          wakeMainAgent: async (args: Record<string, unknown>) => { wokenMain.push(args); },
        },
      },
    );
    expect(spec.body).toBe("click spec");

    // The human's decision is distilled into a published conclusion…
    const [conclusion] = await db
      .select()
      .from(distilledConclusions)
      .where(eq(distilledConclusions.sourceDecisionId, decisionId));
    expect(conclusion).toBeDefined();
    expect(conclusion?.source).toBe("escalation_decision");
    expect(conclusion?.status).toBe("published");
    expect(conclusion?.topic).toBe("Escalation: drag conflicts with click");
    expect(conclusion?.humanDecision).toBe("Use click");
    expect(conclusion?.finalConclusion).toBe("click spec");
    expect(conclusion?.confirmedByUserId).toBe(decidedByUserId);
    expect(conclusion?.issueId).toBe(issueId);

    // …and the main agent is notified.
    expect(conclusion?.mainAgentNotifiedAt).not.toBeNull();
    expect(wokenMain).toHaveLength(1);
    expect((wokenMain[0] as { mainAgentId: string }).mainAgentId).toBe(mainAgentId);
  });
});
