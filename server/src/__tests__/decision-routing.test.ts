import { randomUUID } from "node:crypto";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import {
  agents,
  companies,
  createDb,
  decisionRoutingPolicies,
  documentRevisions,
  documents,
  frozenSpecApprovals,
  issueDocuments,
  issues,
  projects,
} from "@paperclipai/db";
import {
  getEmbeddedPostgresTestSupport,
  startEmbeddedPostgresTestDatabase,
} from "./helpers/embedded-postgres.js";
import {
  assertFrozenSpecWritableByActor,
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
    await db.delete(frozenSpecApprovals);
    await db.delete(decisionRoutingPolicies);
    await db.delete(issueDocuments);
    await db.delete(documentRevisions);
    await db.delete(documents);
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
    await db.insert(issues).values({ id: issueId, companyId, title: "Lane issue" });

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

  it("assertFrozenSpecWritableByActor rejects agents and allows users", () => {
    expect(() => assertFrozenSpecWritableByActor({ actorType: "agent" })).toThrow(
      /Frozen spec/,
    );
    expect(() => assertFrozenSpecWritableByActor({ actorType: "user" })).not.toThrow();
  });
});
