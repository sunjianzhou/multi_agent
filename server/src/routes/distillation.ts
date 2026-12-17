import { Router } from "express";
import type { Db } from "@paperclipai/db";
import {
  confirmConclusionInputSchema,
  recordConclusionInputSchema,
} from "@paperclipai/shared";
import { forbidden } from "../errors.js";
import { validate } from "../middleware/validate.js";
import { logActivity } from "../services/activity-log.js";
import { assertBoard, assertBoardOrAgent, assertCompanyAccess, getActorInfo } from "./authz.js";
import {
  confirmAndPublishConclusion,
  listConclusions,
  recordConclusion,
} from "../services/distillation.js";

export function distillationRoutes(db: Db) {
  const router = Router();

  router.get("/companies/:companyId/conclusions", async (req, res) => {
    const companyId = req.params.companyId as string;
    assertCompanyAccess(req, companyId);
    const opts = {
      ...(typeof req.query.status === "string" ? { status: req.query.status as never } : {}),
    };
    const conclusions = await listConclusions(db, companyId, opts);
    res.json({ conclusions });
  });

  router.post(
    "/companies/:companyId/conclusions",
    validate(recordConclusionInputSchema),
    async (req, res) => {
      const companyId = req.params.companyId as string;
      assertCompanyAccess(req, companyId);
      assertBoardOrAgent(req);
      const sourceAgentId = req.actor.type === "agent" ? req.actor.agentId : null;
      const conclusion = await recordConclusion(db, companyId, req.body, {
        source: "push_conclusion",
        sourceAgentId,
      });
      const actor = getActorInfo(req);
      await logActivity(db, {
        companyId,
        actorType: actor.actorType,
        actorId: actor.actorId,
        agentId: actor.agentId,
        runId: actor.runId,
        agentApiKeyId: actor.agentApiKeyId,
        action: "distillation.conclusion_created",
        entityType: "distilled_conclusion",
        entityId: conclusion.id,
      });
      res.status(201).json({ conclusion });
    },
  );

  router.get("/companies/:companyId/issues/:issueId/conclusions", async (req, res) => {
    const companyId = req.params.companyId as string;
    assertCompanyAccess(req, companyId);
    const conclusions = await listConclusions(db, companyId, {
      issueId: req.params.issueId as string,
    });
    res.json({ conclusions });
  });

  router.post(
    "/companies/:companyId/conclusions/:conclusionId/confirm",
    validate(confirmConclusionInputSchema),
    async (req, res) => {
      const companyId = req.params.companyId as string;
      assertCompanyAccess(req, companyId);
      assertBoard(req);
      const userId = req.actor.type === "board" ? req.actor.userId : null;
      if (!userId) throw forbidden("Board user id required");
      const conclusion = await confirmAndPublishConclusion(
        db,
        companyId,
        req.params.conclusionId as string,
        req.body,
        { userId },
      );
      const actor = getActorInfo(req);
      await logActivity(db, {
        companyId,
        actorType: actor.actorType,
        actorId: actor.actorId,
        agentId: actor.agentId,
        runId: actor.runId,
        agentApiKeyId: actor.agentApiKeyId,
        action: "distillation.conclusion_published",
        entityType: "distilled_conclusion",
        entityId: conclusion.id,
      });
      res.json({ conclusion });
    },
  );

  return router;
}
