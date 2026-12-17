import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import {
  agents,
  companies,
  createDb,
  distilledConclusions,
  issues,
  projects,
} from "@paperclipai/db";
import {
  getEmbeddedPostgresTestSupport,
  startEmbeddedPostgresTestDatabase,
} from "./helpers/embedded-postgres.js";
import {
  confirmAndPublishConclusion,
  findMainAgent,
  recordConclusion,
  recordReviewApprovalConclusion,
} from "../services/distillation.js";

const support = await getEmbeddedPostgresTestSupport();
const describePg = support.supported ? describe : describe.skip;

describePg("distillation service", () => {
  let db!: ReturnType<typeof createDb>;
  let tempDb: Awaited<ReturnType<typeof startEmbeddedPostgresTestDatabase>> | null = null;
  let companyId: string;
  let mainAgentId: string;
  let issueId: string;
  let projectId: string;

  beforeAll(async () => {
    tempDb = await startEmbeddedPostgresTestDatabase("paperclip-distillation-");
    db = createDb(tempDb.connectionString);
  }, 30_000);

  beforeEach(async () => {
    companyId = randomUUID();
    mainAgentId = randomUUID();
    issueId = randomUUID();
    projectId = randomUUID();
    await db.insert(companies).values({ id: companyId, name: "Distillation" });
    await db.insert(agents).values({ id: mainAgentId, companyId, name: "Main", metadata: { isMainCoordinator: true } });
    await db.insert(projects).values({ id: projectId, companyId, name: "P" });
    await db.insert(issues).values({ id: issueId, companyId, projectId, title: "I" });
  });

  afterEach(async () => {
    await db.delete(distilledConclusions);
    await db.delete(issues);
    await db.delete(projects);
    await db.delete(agents);
    await db.delete(companies);
  });

  afterAll(async () => {
    await tempDb?.cleanup();
  });

  it("findMainAgent returns the agent flagged isMainCoordinator", async () => {
    const main = await findMainAgent(db, companyId);
    expect(main?.id).toBe(mainAgentId);
  });

  it("recordConclusion writes a draft with the four fields and traceability", async () => {
    const c = await recordConclusion(
      db,
      companyId,
      { issueId, topic: "t", disagreement: "d", humanDecision: null, finalConclusion: "c" },
      { source: "push_conclusion", sourceAgentId: mainAgentId },
    );
    expect(c.status).toBe("draft");
    expect(c.topic).toBe("t");
    expect(c.disagreement).toBe("d");
    expect(c.finalConclusion).toBe("c");
    expect(c.source).toBe("push_conclusion");
    expect(c.issueId).toBe(issueId);
    expect(c.sourceAgentId).toBe(mainAgentId);
  });

  it("confirmAndPublishConclusion publishes and wakes the main agent", async () => {
    const c = await recordConclusion(
      db,
      companyId,
      { topic: "t", finalConclusion: "c" },
      { source: "push_conclusion" },
    );
    const woken: Array<Record<string, unknown>> = [];
    const published = await confirmAndPublishConclusion(
      db,
      companyId,
      c.id,
      { humanDecision: "approved" },
      { userId: "user-1" },
      { wakeMainAgent: async (args: Record<string, unknown>) => { woken.push(args); } },
    );
    expect(published.status).toBe("published");
    expect(published.confirmedByUserId).toBe("user-1");
    expect(published.humanDecision).toBe("approved");

    expect(woken).toHaveLength(1);
    expect((woken[0] as { mainAgentId: string }).mainAgentId).toBe(mainAgentId);
    expect((woken[0] as { conclusion: { id: string } }).conclusion.id).toBe(c.id);

    const [row] = await db.select().from(distilledConclusions).where(eq(distilledConclusions.id, c.id));
    expect(row?.mainAgentNotifiedAt).not.toBeNull();
  });

  it("publishing without a main agent skips the wake", async () => {
    await db.delete(agents).where(eq(agents.id, mainAgentId));
    const c = await recordConclusion(
      db,
      companyId,
      { topic: "t", finalConclusion: "c" },
      { source: "push_conclusion" },
    );
    const woken: Array<Record<string, unknown>> = [];
    const published = await confirmAndPublishConclusion(
      db,
      companyId,
      c.id,
      {},
      { userId: "user-1" },
      { wakeMainAgent: async (args: Record<string, unknown>) => { woken.push(args); } },
    );
    expect(published.status).toBe("published");
    expect(published.mainAgentNotifiedAt).toBeNull();
    expect(woken).toHaveLength(0);
  });

  it("recordConclusion is idempotent per source + sourceId", async () => {
    const sourceDecisionId = randomUUID();
    const opts = { source: "escalation_decision" as const, sourceDecisionId };
    const a = await recordConclusion(db, companyId, { topic: "t", finalConclusion: "c" }, opts);
    const b = await recordConclusion(db, companyId, { topic: "t2", finalConclusion: "c2" }, opts);
    expect(b.id).toBe(a.id);
    const rows = await db
      .select()
      .from(distilledConclusions)
      .where(eq(distilledConclusions.source, "escalation_decision"));
    expect(rows).toHaveLength(1);
  });

  it("confirming an already-published conclusion does not wake again", async () => {
    const c = await recordConclusion(
      db,
      companyId,
      { topic: "t", finalConclusion: "c" },
      { source: "push_conclusion" },
    );
    const woken: Array<Record<string, unknown>> = [];
    const deps = { wakeMainAgent: async (args: Record<string, unknown>) => { woken.push(args); } };
    await confirmAndPublishConclusion(db, companyId, c.id, {}, { userId: "user-1" }, deps);
    await confirmAndPublishConclusion(db, companyId, c.id, {}, { userId: "user-1" }, deps);
    expect(woken).toHaveLength(1);
  });

  it("rejects an empty finalConclusion", async () => {
    await expect(
      recordConclusion(db, companyId, { topic: "t", finalConclusion: "  " }, { source: "manual" }),
    ).rejects.toThrow();
  });

  it("recordReviewApprovalConclusion publishes a human-approved review conclusion", async () => {
    const item = {
      id: randomUUID(),
      reviewPhase: "approved",
      lastReviewedByUserId: "user-1",
      requirement: { title: "Quality gate" },
      lastReviewNote: "Looks good",
    };
    const woken: Array<Record<string, unknown>> = [];
    const c = await recordReviewApprovalConclusion(db, companyId, item, {
      wakeMainAgent: async (args: Record<string, unknown>) => { woken.push(args); },
    });
    expect(c).not.toBeNull();
    expect(c!.source).toBe("review_approval");
    expect(c!.status).toBe("published");
    expect(c!.humanDecision).toBe("approved");
    expect(c!.topic).toBe("Quality gate");
    expect(c!.finalConclusion).toBe("Looks good");
    expect(c!.confirmedByUserId).toBe("user-1");
    expect(c!.sourceRecordRequirementId).toBe(item.id);
    expect(woken).toHaveLength(1);
  });

  it("recordReviewApprovalConclusion leaves an agent-approved review as a draft", async () => {
    const item = {
      id: randomUUID(),
      reviewPhase: "approved",
      lastReviewedByUserId: null,
      requirement: { title: "Quality gate" },
      lastReviewNote: null,
    };
    const c = await recordReviewApprovalConclusion(db, companyId, item);
    expect(c!.status).toBe("draft");
    expect(c!.confirmedByUserId).toBeNull();
    expect(c!.humanDecision).toBe("approved");
  });

  it("recordReviewApprovalConclusion skips a non-approved review", async () => {
    const c = await recordReviewApprovalConclusion(db, companyId, {
      id: randomUUID(),
      reviewPhase: "changes_requested",
      lastReviewedByUserId: null,
      requirement: { title: "Quality gate" },
      lastReviewNote: null,
    });
    expect(c).toBeNull();
  });
});
