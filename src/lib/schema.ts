import { z } from "zod";
import { STRENGTHS, TONES } from "./prompts";

const termList = z
  .array(z.string().trim().min(1, "Terms cannot be empty").max(100, "Terms must be 100 characters or fewer"))
  .max(50, "At most 50 terms")
  .optional()
  .default([]);

export const humanizeSchema = z.object({
  text: z
    .string({ error: "text is required" })
    .trim()
    .min(10, "Text must be at least 10 characters")
    .max(15_000, "Text must be at most 15,000 characters"),
  tone: z.enum(TONES, { error: `tone must be one of: ${TONES.join(", ")}` }),
  strength: z.enum(STRENGTHS, { error: `strength must be one of: ${STRENGTHS.join(", ")}` }),
  freezeKeywords: termList,
  customBannedWords: termList,
  preserveParagraphs: z.boolean().optional().default(true),
});

export type HumanizeInput = z.infer<typeof humanizeSchema>;
