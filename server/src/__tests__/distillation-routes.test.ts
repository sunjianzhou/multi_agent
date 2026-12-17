import express from "express";
import request from "supertest";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { errorHandler } from "../middleware/error-handler.js";
import { distillationRoutes } from "../routes/distillation.js";

const mocks = vi.hoisted(() => ({
  list: vi.fn(),
  confirm: vi.fn(),
  create: vi.fn(),
}));

const mockLogActivity = vi.hoisted(() => vi.fn());

vi.mock("../services/distillation.js", () => ({
  listConclusions: (...args: unknown[]) => mocks.list(...args),
  confirmAndPublishConclusion: (...args: unknown[]) => mocks.confirm(...args),
  recordConclusion: (...args: unknown[]) => mocks.create(...args),
}));

vi.mock("../services/activity-log.js", () => ({
  logActivity: mockLogActivity,
}));

const companyId = "11111111-1111-4111-8111-111111111111";
const issueId = "22222222-2222-4222-8222-222222222222";
const conclusionId = "33333333-3333-4333-8333-333333333333";

const boardActor = {
  type: "board",
  source: "session",
  userId: "alice",
  companyIds: [companyId],
  memberships: [{ companyId, membershipRole: "owner", status: "active" }],
} as Express.Request["actor"];

const agentActor = {
  type: "agent",
  source: "agent_key",
  companyId,
  agentId: "44444444-4444-4444-8444-444444444444",
  runId: "run-1",
} as Express.Request["actor"];

function makeApp(identity: Express.Request["actor"]) {
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    req.actor = identity;
    next();
  });
  app.use("/api", distillationRoutes({} as never));
  app.use(errorHandler);
  return app;
}

describe("distillation routes", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockLogActivity.mockReset();
    mocks.list.mockResolvedValue([]);
    mocks.confirm.mockResolvedValue({ id: conclusionId, status: "published" });
    mocks.create.mockResolvedValue({ id: conclusionId, status: "draft" });
  });

  it("GET conclusions forwards to listConclusions", async () => {
    await request(makeApp(boardActor)).get(`/api/companies/${companyId}/conclusions`).expect(200);
    expect(mocks.list).toHaveBeenCalledWith({}, companyId, {});
  });

  it("POST confirm requires board and forwards the human actor", async () => {
    const res = await request(makeApp(boardActor))
      .post(`/api/companies/${companyId}/conclusions/${conclusionId}/confirm`)
      .send({ humanDecision: "approved" })
      .expect(200);

    expect(mocks.confirm).toHaveBeenCalledTimes(1);
    const [dbArg, coArg, id, body, actor] = mocks.confirm.mock.calls[0] as unknown[];
    expect(coArg).toBe(companyId);
    expect(id).toBe(conclusionId);
    expect(body).toEqual({ humanDecision: "approved" });
    expect(actor).toEqual({ userId: "alice" });
    expect(res.body.conclusion.id).toBe(conclusionId);

    expect(mockLogActivity).toHaveBeenCalledWith(
      {},
      expect.objectContaining({ action: "distillation.conclusion_published", entityType: "distilled_conclusion" }),
    );
  });

  it("POST confirm rejects an agent actor", async () => {
    await request(makeApp(agentActor))
      .post(`/api/companies/${companyId}/conclusions/${conclusionId}/confirm`)
      .send({})
      .expect(403);
    expect(mocks.confirm).not.toHaveBeenCalled();
  });

  it("POST conclusions creates a push_conclusion draft for an agent", async () => {
    const res = await request(makeApp(agentActor))
      .post(`/api/companies/${companyId}/conclusions`)
      .send({ issueId, topic: "t", finalConclusion: "c" })
      .expect(201);

    expect(mocks.create).toHaveBeenCalledTimes(1);
    const [dbArg, coArg, body, opts] = mocks.create.mock.calls[0] as unknown[];
    expect(coArg).toBe(companyId);
    expect(body).toEqual({ issueId, topic: "t", finalConclusion: "c" });
    expect(opts).toEqual({
      source: "push_conclusion",
      sourceAgentId: "44444444-4444-4444-8444-444444444444",
    });
    expect(res.body.conclusion.id).toBe(conclusionId);

    expect(mockLogActivity).toHaveBeenCalledWith(
      {},
      expect.objectContaining({ action: "distillation.conclusion_created", entityType: "distilled_conclusion" }),
    );
  });

  it("GET issue conclusions forwards the issueId filter", async () => {
    await request(makeApp(boardActor))
      .get(`/api/companies/${companyId}/issues/${issueId}/conclusions`)
      .expect(200);
    expect(mocks.list).toHaveBeenCalledWith({}, companyId, { issueId });
  });
});
