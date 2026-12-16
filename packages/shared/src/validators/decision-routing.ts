import { z } from "zod";

export const frozenSpecOptionSchema = z.object({
  id: z.string().trim().min(1),
  label: z.string().trim().min(1),
  description: z.string().nullable().optional(),
  specText: z.string().trim().min(1),
});

export const escalateToHumanInputSchema = z.object({
  issueId: z.string().min(1),
  conflictSummary: z.string().trim().min(1),
  options: z.array(frozenSpecOptionSchema).min(1),
  reviewerAgentId: z.string().guid(),
  implementerAgentId: z.string().guid(),
});

export const decideEscalationInputSchema = z.object({
  decisionId: z.string().guid(),
  optionId: z.string().trim().min(1),
});
