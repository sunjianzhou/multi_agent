import { z } from "zod";

export const recordConclusionInputSchema = z.object({
  issueId: z.string().guid().nullable().optional(),
  topic: z.string().trim().min(1).max(500),
  disagreement: z.string().trim().max(4000).nullable().optional(),
  humanDecision: z.string().trim().max(4000).nullable().optional(),
  finalConclusion: z.string().trim().min(1).max(8000),
});

export const confirmConclusionInputSchema = z.object({
  topic: z.string().trim().min(1).max(500).optional(),
  disagreement: z.string().trim().max(4000).nullable().optional(),
  humanDecision: z.string().trim().max(4000).nullable().optional(),
  finalConclusion: z.string().trim().min(1).max(8000).optional(),
});
