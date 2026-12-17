import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import {
  agents,
  companies,
  createDb,
  decisionRoutingPolicies,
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
import {
  assertFrozenSpecDocumentWritable,
  decideEscalation,
  escalateToHuman,
  getCurrentFrozenSpec,
  resolveDecisionRoutingPolicy,
} from "../services/decision-routing.js";

const embeddedPostgresSupport = await getEmbeddedPostgresTestSupport();
const describeEmbeddedPostgres = embeddedPostgresSupport.supported ? describe : describe.skip;

if (!embeddedPostgresSupport.supported) {
  console.warn(
    `Skipping decision routing service tests on this host: ${embeddedPostgresSupport.reason ?? "unsupported environment"}`,
  );
}

describeEmbeddedPostgres("decision routing service", () => {
  let db!: ReturnType<typeof createDb>;
  let tempDb: Awaited<ReturnType<typeof startEmbeddedPostgresTestDatabase>> | null = null;

  beforeAll(async () => {
    tempDb = await startEmbeddedPostgresTestDatabase("paperclip-decision-routing-");
    db = createDb(tempDb.connectionString);
  }, 30_000);

  afterEach(async () => {
    await db.delete(distilledConclusions);
    await db.delete(frozenSpecApprovals);
    await db.delete(decisionRoutingPolicies);
    await db.delete(issueDocuments);
    await db.delete(documentRevisions);
    await db.delete(documents);
    await db.delete(decisions);
    await db.delete(heartbeatRuns);
    await db.delete(issues);
    await db.delete(projects);
    await db.delete(agents);
    await db.delete(companies);
  });

  afterAll(async () => {
    await tempDb?.cleanup();
  });

  async function seedLane() {
    const companyId = randomUUID();
    const reviewerAgentId = randomUUID();
    const implementerAgentId = randomUUID();
    const projectId = randomUUID();
    const issueId = randomUUID();

    await db.insert(companies).values({ id: companyId, name: "Decision routing lane" });
    await db.insert(agents).values({ id: reviewerAgentId, companyId, name: "Reviewer" });
    await db.insert(agents).values({ id: implementerAgentId, companyId, name: "Implementer" });
    await db.insert(projects).values({ id: projectId, companyId, name: "Lane project" });
    await db.insert(issues).values({ id: issueId, companyId, projectId, title: "Lane issue" });

    return { companyId, reviewerAgentId, implementerAgentId, projectId, issueId };
  }

  it("resolves issue override over project over company default", async () => {
    const { companyId, reviewerAgentId, projectId, issueId } = await seedLane();

    await db.insert(decisionRoutingPolicies).values({
      companyId,
      reviewerAgentId,
      projectId: null,
      issueId: null,
      frozenSpecDocumentKey: "company_key",
    });
    await db.insert(decisionRoutingPolicies).values({
      companyId,
      reviewerAgentId,
      projectId,
      issueId: null,
      frozenSpecDocumentKey: "project_key",
    });
    await db.insert(decisionRoutingPolicies).values({
      companyId,
      reviewerAgentId,
      projectId: null,
      issueId,
      frozenSpecDocumentKey: "issue_key",
    });

    const issueRes = await resolveDecisionRoutingPolicy(db, companyId, {
      issueId,
      projectId,
    });
    expect(issueRes?.frozenSpecDocumentKey).toBe("issue_key");

    const projectRes = await resolveDecisionRoutingPolicy(db, companyId, { projectId });
    expect(projectRes?.frozenSpecDocumentKey).toBe("project_key");

    const companyRes = await resolveDecisionRoutingPolicy(db, companyId, {});
    expect(companyRes?.frozenSpecDocumentKey).toBe("company_key");
  });

  it("getCurrentFrozenSpec returns the latest approved revision body", async () => {
    const { companyId, issueId } = await seedLane();
    const documentId = randomUUID();
    const revisionId = randomUUID();

    await db.insert(documents).values({
      id: documentId,
      companyId,
      latestBody: "frozen body",
    });
    await db.insert(documentRevisions).values({
      id: revisionId,
      companyId,
      documentId,
      revisionNumber: 1,
      body: "frozen body",
    });
    await db.insert(issueDocuments).values({
      id: randomUUID(),
      companyId,
      issueId,
      documentId,
      key: "frozen_spec",
    });
    await db.insert(frozenSpecApprovals).values({
      id: randomUUID(),
      companyId,
      issueId,
      documentKey: "frozen_spec",
      revisionId,
      approvedByUserId: "user-1",
      source: "initial",
    });

    const spec = await getCurrentFrozenSpec(db, companyId, issueId);
    expect(spec).not.toBeNull();
    expect(spec?.issueId).toBe(issueId);
    expect(spec?.documentKey).toBe("frozen_spec");
    expect(spec?.revisionId).toBe(revisionId);
    expect(spec?.body).toBe("frozen body");
    expect(spec?.approvedByUserId).toBe("user-1");
    expect(spec?.source).toBe("initial");
  });

  it("escalateToHuman creates a non-resuming decision and blocks the issue", async () => {
    const { companyId, reviewerAgentId, implementerAgentId, issueId } = await seedLane();

    const calls: Array<Record<string, unknown>> = [];
    const createDecision = async (args: Record<string, unknown>) => {
      calls.push(args);
      return { id: "decision-1" };
    };

    const result = await escalateToHuman(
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
      { type: "agent", companyId, agentId: reviewerAgentId },
      reviewerAgentId,
      "run-1",
      { createDecision },
    );

    expect(result.decisionId).toBe("decision-1");
    expect(calls).toHaveLength(1);

    const args = calls[0] as {
      continuationPolicy: string;
      expiresAt: string;
      options: Array<{
        effects: Array<Record<string, unknown>>;
      }>;
      metadata: { decisionRouting: { optionSpecs: Record<string, unknown> } };
    };

    expect(args.continuationPolicy).toBe("none");
    const expiresAtMs = new Date(args.expiresAt).getTime();
    expect(expiresAtMs).toBeGreaterThan(Date.now());
    expect(expiresAtMs).toBeLessThanOrEqual(Date.now() + 30 * 86_400_000);
    expect(args.options).toHaveLength(2);
    for (const opt of args.options) {
      expect(opt.effects).toEqual([]);
    }
    expect(args.metadata.decisionRouting.optionSpecs).toEqual({
      keep_drag: { specText: "drag spec", frozenSpecDocumentKey: "frozen_spec" },
      use_click: { specText: "click spec", frozenSpecDocumentKey: "frozen_spec" },
    });

    const [blocked] = await db
      .select({ status: issues.status })
      .from(issues)
      .where(eq(issues.id, issueId));
    expect(blocked?.status).toBe("blocked");
  });

  it("escalateToHuman applies the project-level policy's frozen spec key", async () => {
    const { companyId, reviewerAgentId, implementerAgentId, projectId, issueId } = await seedLane();

    await db.insert(decisionRoutingPolicies).values({
      companyId,
      reviewerAgentId,
      projectId,
      issueId: null,
      frozenSpecDocumentKey: "project_frozen",
    });

    const calls: Array<Record<string, unknown>> = [];
    await escalateToHuman(
      db,
      companyId,
      {
        issueId,
        conflictSummary: "conflict",
        options: [{ id: "a", label: "A", specText: "spec" }],
        reviewerAgentId,
        implementerAgentId,
      },
      { type: "agent", companyId, agentId: reviewerAgentId },
      reviewerAgentId,
      "run-1",
      {
        createDecision: async (args: Record<string, unknown>) => {
          calls.push(args);
          return { id: "d1" };
        },
      },
    );

    const metadata = (calls[0] as { metadata: { decisionRouting: { optionSpecs: Record<string, unknown> } } })
      .metadata.decisionRouting;
    expect(metadata.optionSpecs.a).toMatchObject({ frozenSpecDocumentKey: "project_frozen" });
  });

  it("decideEscalation freezes the chosen spec and records the decision", async () => {
    const { companyId, reviewerAgentId, implementerAgentId, issueId } = await seedLane();
    const runId = randomUUID();
    const decisionId = randomUUID();

    await db.insert(heartbeatRuns).values({ id: runId, companyId, agentId: reviewerAgentId });
    await db.insert(decisions).values({
      id: decisionId,
      companyId,
      originAgentId: reviewerAgentId,
      originIssueId: issueId,
      originRunId: runId,
      title: "Escalation",
      body: "conflict",
      options: [{ id: "use_click", label: "Use click", effects: [] }],
      expiresAt: new Date(Date.now() + 86_400_000),
      signedSpec: "{}",
      targetSnapshots: {},
      metadata: {
        decisionRouting: {
          optionSpecs: {
            use_click: { specText: "click spec", frozenSpecDocumentKey: "frozen_spec" },
          },
          implementerAgentId,
          reviewerAgentId,
          issueId,
        },
      },
    });

    const decided: Array<Record<string, unknown>> = [];
    const woken: Array<Record<string, unknown>> = [];
    const spec = await decideEscalation(
      db,
      companyId,
      { decisionId, optionId: "use_click" },
      { type: "board", userId: "user-1", source: "local_implicit", isInstanceAdmin: true },
      {
        decideDecision: async (args: Record<string, unknown>) => {
          decided.push(args);
          return {};
        },
        wakeImplementer: async (input: Record<string, unknown>) => {
          woken.push(input);
        },
      },
    );

    expect(decided).toHaveLength(1);
    expect(decided[0]).toMatchObject({
      id: decisionId,
      optionId: "use_click",
      decidedByUserId: "user-1",
    });

    expect(spec.body).toBe("click spec");
    expect(spec.source).toBe("escalation_decision");
    expect(spec.approvedByUserId).toBe("user-1");

    const current = await getCurrentFrozenSpec(db, companyId, issueId);
    expect(current?.body).toBe("click spec");
    expect(current?.source).toBe("escalation_decision");

    // The issue is released and reassigned to the implementer, and the wake is queued.
    const [released] = await db
      .select({ status: issues.status, assigneeAgentId: issues.assigneeAgentId })
      .from(issues)
      .where(eq(issues.id, issueId));
    expect(released?.status).toBe("todo");
    expect(released?.assigneeAgentId).toBe(implementerAgentId);
    expect(woken).toEqual([{ companyId, issueId, implementerAgentId }]);

    // The human's escalation decision is distilled into a published conclusion.
    const [conclusion] = await db
      .select()
      .from(distilledConclusions)
      .where(eq(distilledConclusions.sourceDecisionId, decisionId));
    expect(conclusion).toBeDefined();
    expect(conclusion?.source).toBe("escalation_decision");
    expect(conclusion?.status).toBe("published");
    expect(conclusion?.topic).toBe("Escalation");
    expect(conclusion?.humanDecision).toBe("Use click");
    expect(conclusion?.finalConclusion).toBe("click spec");
    expect(conclusion?.sourceDecisionId).toBe(decisionId);
    expect(conclusion?.issueId).toBe(issueId);
  });

  it("decideEscalation truncates over-long derived fields instead of throwing", async () => {
    const { companyId, reviewerAgentId, implementerAgentId, issueId } = await seedLane();
    const runId = randomUUID();
    const decisionId = randomUUID();
    const long = "x".repeat(600);

    await db.insert(heartbeatRuns).values({ id: runId, companyId, agentId: reviewerAgentId });
    await db.insert(decisions).values({
      id: decisionId,
      companyId,
      originAgentId: reviewerAgentId,
      originIssueId: issueId,
      originRunId: runId,
      title: `Escalation: ${long}`,
      body: long,
      options: [{ id: "use_click", label: "Use click", effects: [] }],
      expiresAt: new Date(Date.now() + 86_400_000),
      signedSpec: "{}",
      targetSnapshots: {},
      metadata: {
        decisionRouting: {
          optionSpecs: { use_click: { specText: "click spec", frozenSpecDocumentKey: "frozen_spec" } },
          implementerAgentId,
          reviewerAgentId,
          issueId,
        },
      },
    });

    const spec = await decideEscalation(
      db,
      companyId,
      { decisionId, optionId: "use_click" },
      { type: "board", userId: "user-1", source: "local_implicit", isInstanceAdmin: true },
      { decideDecision: async () => ({}), wakeImplementer: async () => {} },
    );
    expect(spec.body).toBe("click spec");

    const [conclusion] = await db
      .select()
      .from(distilledConclusions)
      .where(eq(distilledConclusions.sourceDecisionId, decisionId));
    expect(conclusion).toBeDefined();
    expect(conclusion!.topic.length).toBeLessThanOrEqual(500);
    expect(conclusion!.disagreement!.length).toBeLessThanOrEqual(4000);
  });

  it("decideEscalation rejects a non-open decision without writing a frozen spec", async () => {
    const { companyId, reviewerAgentId, issueId } = await seedLane();
    const runId = randomUUID();
    const decisionId = randomUUID();

    await db.insert(heartbeatRuns).values({ id: runId, companyId, agentId: reviewerAgentId });
    await db.insert(decisions).values({
      id: decisionId,
      companyId,
      originAgentId: reviewerAgentId,
      originIssueId: issueId,
      originRunId: runId,
      title: "Escalation",
      body: "conflict",
      options: [],
      expiresAt: new Date(Date.now() + 86_400_000),
      signedSpec: "{}",
      targetSnapshots: {},
      status: "cancelled",
      metadata: {
        decisionRouting: {
          optionSpecs: {
            use_click: { specText: "click spec", frozenSpecDocumentKey: "frozen_spec" },
          },
          implementerAgentId: reviewerAgentId,
          reviewerAgentId,
          issueId,
        },
      },
    });

    await expect(
      decideEscalation(
        db,
        companyId,
        { decisionId, optionId: "use_click" },
        { type: "board", userId: "user-1", source: "local_implicit", isInstanceAdmin: true },
        { decideDecision: async () => ({}) },
      ),
    ).rejects.toThrow(/not open/);

    const current = await getCurrentFrozenSpec(db, companyId, issueId);
    expect(current).toBeNull();
  });

  it("assertFrozenSpecDocumentWritable rejects an agent writing the frozen-spec key", async () => {
    const { companyId, issueId } = await seedLane();

    await expect(
      assertFrozenSpecDocumentWritable(db, companyId, issueId, "frozen_spec", {
        actorType: "agent",
      }),
    ).rejects.toThrow(/Frozen spec/);
    await expect(
      assertFrozenSpecDocumentWritable(db, companyId, issueId, "other_doc", {
        actorType: "agent",
      }),
    ).resolves.toBeUndefined();
    await expect(
      assertFrozenSpecDocumentWritable(db, companyId, issueId, "frozen_spec", {
        actorType: "user",
      }),
    ).resolves.toBeUndefined();
  });

  it("decideEscalation rejects an agent actor", async () => {
    const { companyId } = await seedLane();
    await expect(
      decideEscalation(
        db,
        companyId,
        { decisionId: randomUUID(), optionId: "x" },
        { type: "agent", agentId: randomUUID() },
      ),
    ).rejects.toThrow(/human/);
  });
});
