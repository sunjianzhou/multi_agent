import { Router } from "express";
import type { Db } from "@paperclipai/db";
import {
  decideEscalationInputSchema,
  escalateToHumanInputSchema,
} from "@paperclipai/shared";
import { validate } from "../middleware/validate.js";
import type { AuthorizationActor } from "../services/authorization.js";
import {
  decideEscalation,
  escalateToHuman,
  getCurrentFrozenSpec,
} from "../services/decision-routing.js";
import { assertBoard, assertBoardOrAgent, assertCompanyAccess } from "./authz.js";

const escalateBodySchema = escalateToHumanInputSchema.omit({ issueId: true });
const decideBodySchema = decideEscalationInputSchema.omit({ decisionId: true });

function agentContext(req: { actor: AuthorizationActor }) {
  if (req.actor.type !== "agent" || !req.actor.agentId || !req.actor.runId) {
    return null;
  }
  return { agentId: req.actor.agentId, runId: req.actor.runId };
}

export function decisionRoutingRoutes(db: Db) {
  const router = Router();

  router.get("/companies/:companyId/issues/:issueId/frozen-spec", async (req, res) => {
    const companyId = req.params.companyId as string;
    assertCompanyAccess(req, companyId);
    const spec = await getCurrentFrozenSpec(db, companyId, req.params.issueId as string);
    res.json({ frozenSpec: spec });
  });

  router.post(
    "/companies/:companyId/issues/:issueId/escalate",
    validate(escalateBodySchema),
    async (req, res) => {
      const companyId = req.params.companyId as string;
      assertCompanyAccess(req, companyId);
      assertBoardOrAgent(req);
      const agent = agentContext(req);
      if (!agent) {
        res.status(403).json({ error: "Agent run context required" });
        return;
      }
      const result = await escalateToHuman(
        db,
        companyId,
        { issueId: req.params.issueId as string, ...(req.body as object) },
        req.actor,
        agent.agentId,
        agent.runId,
      );
      res.status(201).json(result);
    },
  );

  router.post(
    "/companies/:companyId/decisions/:decisionId/decide-escalation",
    validate(decideBodySchema),
    async (req, res) => {
      const companyId = req.params.companyId as string;
      assertCompanyAccess(req, companyId);
      assertBoard(req);
      const result = await decideEscalation(
        db,
        companyId,
        { decisionId: req.params.decisionId as string, ...(req.body as object) },
        req.actor,
      );
      res.json({ frozenSpec: result });
    },
  );

  return router;
}
