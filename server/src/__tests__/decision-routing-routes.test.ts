import express from "express";
import request from "supertest";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { errorHandler } from "../middleware/error-handler.js";
import { decisionRoutingRoutes } from "../routes/decision-routing.js";

const mocks = vi.hoisted(() => ({
  getFrozenSpec: vi.fn(),
  escalate: vi.fn(),
  decide: vi.fn(),
}));

vi.mock("../services/decision-routing.js", () => ({
  getCurrentFrozenSpec: (...args: unknown[]) => mocks.getFrozenSpec(...args),
  escalateToHuman: (...args: unknown[]) => mocks.escalate(...args),
  decideEscalation: (...args: unknown[]) => mocks.decide(...args),
}));

const companyId = "11111111-1111-4111-8111-111111111111";
const issueId = "22222222-2222-4222-8222-222222222222";
const decisionId = "33333333-3333-4333-8333-333333333333";
const reviewerAgentId = "44444444-4444-4444-8444-444444444444";
const implementerAgentId = "55555555-5555-4555-8555-555555555555";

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
  agentId: reviewerAgentId,
  runId: "run-1",
} as Express.Request["actor"];

function makeApp(identity: Express.Request["actor"]) {
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    req.actor = identity;
    next();
  });
  app.use("/api", decisionRoutingRoutes({} as never));
  app.use(errorHandler);
  return app;
}

describe("decision routing routes", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.getFrozenSpec.mockResolvedValue({
      issueId,
      documentKey: "frozen_spec",
      revisionId: "rev-1",
      body: "frozen body",
      approvedByUserId: "alice",
      approvedAt: "2026-12-16T00:00:00.000Z",
      source: "initial",
    });
    mocks.escalate.mockResolvedValue({ decisionId });
    mocks.decide.mockResolvedValue({
      issueId,
      documentKey: "frozen_spec",
      revisionId: "rev-2",
      body: "click spec",
      approvedByUserId: "alice",
      approvedAt: "2026-12-16T00:00:00.000Z",
      source: "escalation_decision",
    });
  });

  it("GET frozen-spec returns the current frozen spec", async () => {
    const res = await request(makeApp(boardActor))
      .get(`/api/companies/${companyId}/issues/${issueId}/frozen-spec`)
      .expect(200);
    expect(mocks.getFrozenSpec).toHaveBeenCalledWith({}, companyId, issueId);
    expect(res.body.frozenSpec.body).toBe("frozen body");
  });

  it("POST escalate requires an agent run context and forwards to the service", async () => {
    const res = await request(makeApp(agentActor))
      .post(`/api/companies/${companyId}/issues/${issueId}/escalate`)
      .send({
        conflictSummary: "drag conflicts with click",
        options: [
          { id: "keep_drag", label: "Keep drag", specText: "drag spec" },
          { id: "use_click", label: "Use click", specText: "click spec" },
        ],
        reviewerAgentId,
        implementerAgentId,
      })
      .expect(201);

    expect(mocks.escalate).toHaveBeenCalledTimes(1);
    const [dbArg, coArg, input, actor, agentId, runId] = mocks.escalate.mock.calls[0] as unknown[];
    expect(coArg).toBe(companyId);
    expect(input).toMatchObject({ issueId, conflictSummary: "drag conflicts with click" });
    expect(actor).toEqual(agentActor);
    expect(agentId).toBe(reviewerAgentId);
    expect(runId).toBe("run-1");
    expect(res.body.decisionId).toBe(decisionId);
  });

  it("POST escalate rejects a board actor (no agent run)", async () => {
    await request(makeApp(boardActor))
      .post(`/api/companies/${companyId}/issues/${issueId}/escalate`)
      .send({
        conflictSummary: "x",
        options: [{ id: "a", label: "A", specText: "spec" }],
        reviewerAgentId,
        implementerAgentId,
      })
      .expect(403);
    expect(mocks.escalate).not.toHaveBeenCalled();
  });

  it("POST decide-escalation requires a board actor and forwards to the service", async () => {
    const res = await request(makeApp(boardActor))
      .post(`/api/companies/${companyId}/decisions/${decisionId}/decide-escalation`)
      .send({ optionId: "use_click" })
      .expect(200);

    expect(mocks.decide).toHaveBeenCalledTimes(1);
    const [_dbArg, coArg, input, actor] = mocks.decide.mock.calls[0] as unknown[];
    expect(coArg).toBe(companyId);
    expect(input).toEqual({ decisionId, optionId: "use_click" });
    expect(actor).toEqual(boardActor);
    expect(res.body.frozenSpec.body).toBe("click spec");
  });

  it("POST decide-escalation rejects an agent actor", async () => {
    await request(makeApp(agentActor))
      .post(`/api/companies/${companyId}/decisions/${decisionId}/decide-escalation`)
      .send({ optionId: "use_click" })
      .expect(403);
    expect(mocks.decide).not.toHaveBeenCalled();
  });
});
