import { z } from "zod";
import type { JsonSchema } from "./provider";

export const OUTCOMES = ["closed", "not_closed", "unclear"] as const;
export const OBJECTIONS = [
  "pricing",
  "timing",
  "competitor",
  "need_approval",
  "no_need",
  "trust",
  "other",
  "none",
] as const;

export type Outcome = (typeof OUTCOMES)[number];
export type Objection = (typeof OBJECTIONS)[number];

export const analysisSchema = z.object({
  summary: z.string().min(1),
  outcome: z.enum(OUTCOMES),
  verbal_close: z.boolean(),
  main_objection: z.enum(OBJECTIONS),
  objection_details: z.string(),
  why_not_closed: z.string(),
  next_steps: z.string(),
  key_quotes: z.array(z.string()).max(8),
});

export type Analysis = z.infer<typeof analysisSchema>;

/**
 * Same shape, sent to the model as the required response schema.
 * The property order is deliberate: models write fields in this order, so the
 * evidence (summary, quotes, reasons) comes before the labels that depend on it.
 */
export const analysisJsonSchema: JsonSchema = {
  type: "object",
  properties: {
    summary: { type: "string", description: "2 or 3 sentences on what happened in the call." },
    key_quotes: {
      type: "array",
      items: { type: "string" },
      description: "1 to 3 short verbatim quotes from the prospect that show their decision.",
    },
    verbal_close: {
      type: "boolean",
      description: "true only if the prospect explicitly said yes to buying during the call.",
    },
    why_not_closed: {
      type: "string",
      description: "Why the prospect did not say yes on this call. Empty string if they said yes.",
    },
    objection_details: {
      type: "string",
      description: "What exactly the prospect objected to. Empty string if there was no objection.",
    },
    main_objection: {
      type: "string",
      enum: [...OBJECTIONS],
      description: "The main reason the prospect gave for not buying now. none if the prospect agreed without objection.",
    },
    outcome: {
      type: "string",
      enum: [...OUTCOMES],
      description:
        "closed = the prospect said yes on this call. not_closed = the call ended without a yes. unclear = the prospect gave no answer either way.",
    },
    next_steps: { type: "string", description: "Agreed next steps, or empty string if none." },
  },
  required: [
    "summary",
    "key_quotes",
    "verbal_close",
    "why_not_closed",
    "objection_details",
    "main_objection",
    "outcome",
    "next_steps",
  ],
};
