import { createHash, randomUUID } from "node:crypto";
import express from "express";
import request from "supertest";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import {
  agentApiKeys,
  agents,
  authUsers,
  companies,
  companyMemberships,
  createDb,
  distilledConclusions,
  type Db,
} from "@paperclipai/db";
import { actorMiddleware } from "../middleware/auth.js";
import { errorHandler } from "../middleware/error-handler.js";
import { coordinationRoutes } from "../routes/coordination.js";
import { recordRoutes } from "../routes/records.js";
import { instanceSettingsService } from "../services/instance-settings.js";
import {
  getEmbeddedPostgresTestSupport,
  startEmbeddedPostgresTestDatabase,
} from "./helpers/embedded-postgres.js";

const embeddedPostgresSupport = await getEmbeddedPostgresTestSupport();
const describeEmbeddedPostgres = embeddedPostgresSupport.supported ? describe : describe.skip;

function sha256(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

describeEmbeddedPostgres("review-approval conclusion distillation (route level)", () => {
  let db!: Db;
  let tempDb: Awaited<ReturnType<typeof startEmbeddedPostgresTestDatabase>> | null = null;

  let companyId!: string;
  let ownerUserId!: string;
  let writerAgentId!: string;
  let writerAgentToken!: string;
  let reviewerAgentId!: string;
  let reviewerAgentToken!: string;

  beforeAll(async () => {
    tempDb = await startEmbeddedPostgresTestDatabase("paperclip-distillation-coordination-");
    db = createDb(tempDb.connectionString, { maxConnections: 10 });
  }, 30_000);

  afterAll(async () => {
    await db?.$client.end({ timeout: 1 });
    await tempDb?.cleanup();
  });

  beforeEach(async () => {
    await instanceSettingsService(db).updateExperimental({
      enableRecords: true,
      enableResponsibilities: true,
    });

    ownerUserId = `user-owner-${randomUUID()}`;
    const issuePrefix = `D${randomUUID().replace(/-/g, "").slice(0, 5).toUpperCase()}`;

    const [company] = await db
      .insert(companies)
      .values({ name: `Distill Co ${issuePrefix}`, issuePrefix })
      .returning();
    companyId = company!.id;

    await db.insert(authUsers).values({
      id: ownerUserId,
      name: "Board Owner",
      email: `${ownerUserId}@example.test`,
      emailVerified: true,
      createdAt: new Date(),
      updatedAt: new Date(),
    });

    await db.insert(companyMemberships).values({
      companyId,
      principalType: "user",
      principalId: ownerUserId,
      membershipRole: "owner",
      status: "active",
    });

    const [writerAgent, reviewerAgent] = await db
      .insert(agents)
      .values([
        { companyId, name: "campaign-writer", role: "marketer", adapterType: "process", status: "idle" },
        { companyId, name: "peer-reviewer", role: "qa", adapterType: "process", status: "idle" },
      ])
      .returning();

    writerAgentId = writerAgent!.id;
    reviewerAgentId = reviewerAgent!.id;
    writerAgentToken = `pck_writer_${randomUUID()}`;
    reviewerAgentToken = `pck_reviewer_${randomUUID()}`;

    await db.insert(agentApiKeys).values([
      {
        companyId,
        agentId: writerAgentId,
        name: "writer-key",
        keyHash: sha256(writerAgentToken),
        responsibleUserId: ownerUserId,
      },
      {
        companyId,
        agentId: reviewerAgentId,
        name: "reviewer-key",
        keyHash: sha256(reviewerAgentToken),
        responsibleUserId: ownerUserId,
      },
    ]);
  });

  function createTestApp() {
    const app = express();
    app.use(express.json());
    app.use(
      actorMiddleware(db, {
        deploymentMode: "authenticated",
        resolveSession: async (req) => {
          const uid = req.header("x-test-user-id");
          if (!uid) return null;
          return {
            session: { id: `sess-${uid}`, userId: uid },
            user: { id: uid, name: uid, email: `${uid}@example.test` },
          };
        },
      }),
    );
    app.use("/api", recordRoutes(db));
    app.use("/api", coordinationRoutes(db, { heartbeat: { wakeup: async () => null } }));
    app.use(errorHandler);
    return app;
  }

  // Each case gets its own record database so a single auto-attached requirement
  // is the only review attached to its record (avoids cross-contamination).
  async function setupReview(
    app: ReturnType<typeof createTestApp>,
    dbPath: string,
    reviewerKind: "human" | "agent",
    title: string,
    recordKey: string,
  ): Promise<string> {
    const dbRes = await request(app)
      .post(`/api/companies/${companyId}/record-databases`)
      .set("x-test-user-id", ownerUserId)
      .send({
        path: dbPath,
        name: dbPath.split("/").pop(),
        singularName: "Record",
        columns: [],
      })
      .expect(201);
    const databaseId = dbRes.body.id as string;

    await request(app)
      .post(`/api/companies/${companyId}/requirements`)
      .set("x-test-user-id", ownerUserId)
      .send({
        ownerDatabaseId: databaseId,
        key: `req_${randomUUID().replace(/-/g, "").slice(0, 8)}`,
        title,
        kind: "quality",
        strength: "required",
        reviewConfig: { reviewerKind, invalidateOnChange: { body: true } },
        autoAttach: { databaseId, appliesWhenCel: "true" },
      })
      .expect(201);

    const rec = await request(app)
      .post(`/api/companies/${companyId}/record-databases/${databaseId}/records/upsert`)
      .set("Authorization", `Bearer ${writerAgentToken}`)
      .send({ recordKey, title: recordKey, properties: {}, body: "Initial body." })
      .expect(201);

    const reqs = await request(app)
      .get(`/api/companies/${companyId}/records/${rec.body.record.id}/requirements`)
      .set("x-test-user-id", ownerUserId)
      .expect(200);
    const rrId = reqs.body.requirements[0].id as string;

    await request(app)
      .post(`/api/companies/${companyId}/records/${rec.body.record.id}/reviews/request`)
      .set("Authorization", `Bearer ${writerAgentToken}`)
      .send({ recordRequirementIds: [rrId] })
      .expect(200);

    return rrId;
  }

  async function listConclusions() {
    return db
      .select()
      .from(distilledConclusions)
      .where(eq(distilledConclusions.companyId, companyId));
  }

  it("distills a published conclusion on human approval, a draft on agent approval, and nothing on changes_requested/waived", async () => {
    const app = createTestApp();

    // 1. Human approval -> published conclusion (auto-confirmed).
    const humanRrId = await setupReview(
      app,
      "marketing/human-briefs",
      "human",
      "Human-approved brief",
      "human-brief",
    );
    await request(app)
      .post(`/api/companies/${companyId}/record-requirements/${humanRrId}/review-decision`)
      .set("x-test-user-id", ownerUserId)
      .send({ decision: "approved", note: "LGTM" })
      .expect(200);

    const afterHuman = await listConclusions();
    expect(afterHuman).toHaveLength(1);
    expect(afterHuman[0]!.source).toBe("review_approval");
    expect(afterHuman[0]!.status).toBe("published");
    expect(afterHuman[0]!.topic).toBe("Human-approved brief");
    expect(afterHuman[0]!.finalConclusion).toBe("LGTM");
    expect(afterHuman[0]!.confirmedByUserId).toBe(ownerUserId);
    expect(afterHuman[0]!.sourceRecordRequirementId).toBe(humanRrId);

    // 2. Agent approval -> draft conclusion (not auto-confirmed).
    const agentRrId = await setupReview(
      app,
      "marketing/peer-copies",
      "agent",
      "Peer-reviewed copy",
      "peer-copy",
    );
    await request(app)
      .post(`/api/companies/${companyId}/record-requirements/${agentRrId}/review-decision`)
      .set("Authorization", `Bearer ${reviewerAgentToken}`)
      .send({ decision: "approved", note: "Peer QA passed" })
      .expect(200);

    const afterAgent = await listConclusions();
    expect(afterAgent).toHaveLength(2);
    const agentConclusion = afterAgent.find((c) => c.topic === "Peer-reviewed copy")!;
    expect(agentConclusion.source).toBe("review_approval");
    expect(agentConclusion.status).toBe("draft");
    expect(agentConclusion.confirmedByUserId).toBeNull();
    expect(agentConclusion.sourceRecordRequirementId).toBe(agentRrId);

    // 3. changes_requested -> no conclusion row.
    const changesRrId = await setupReview(
      app,
      "marketing/changes-copies",
      "agent",
      "Changes-requested copy",
      "changes-copy",
    );
    await request(app)
      .post(`/api/companies/${companyId}/record-requirements/${changesRrId}/review-decision`)
      .set("Authorization", `Bearer ${reviewerAgentToken}`)
      .send({ decision: "changes_requested", note: "Revise this" })
      .expect(200);

    const afterChanges = await listConclusions();
    expect(afterChanges).toHaveLength(2);

    // 4. waived -> no conclusion row (a human waives a required gate).
    const waivedRrId = await setupReview(
      app,
      "marketing/waived-copies",
      "human",
      "Waived copy",
      "waived-copy",
    );
    await request(app)
      .post(`/api/companies/${companyId}/record-requirements/${waivedRrId}/review-decision`)
      .set("x-test-user-id", ownerUserId)
      .send({ decision: "waived", note: "Not needed" })
      .expect(200);

    const afterWaived = await listConclusions();
    expect(afterWaived).toHaveLength(2);
  });
});
