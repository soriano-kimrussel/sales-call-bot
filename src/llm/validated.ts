import type { z } from "zod";
import type { JsonRequest, LlmProvider } from "./provider";

export class InvalidModelOutputError extends Error {}

function stripCodeFence(text: string): string {
  return text
    .trim()
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/, "");
}

function check<T>(raw: string, schema: z.ZodType<T>): { ok: true; value: T } | { ok: false; error: string } {
  let data: unknown;
  try {
    data = JSON.parse(stripCodeFence(raw));
  } catch {
    return { ok: false, error: "The response was not valid JSON." };
  }
  const parsed = schema.safeParse(data);
  if (parsed.success) return { ok: true, value: parsed.data };
  const issues = parsed.error.issues.map((i) => `${i.path.join(".") || "(root)"}: ${i.message}`);
  return { ok: false, error: issues.join("; ") };
}

/**
 * Asks the model for JSON, validates it with zod, and retries exactly once
 * (telling the model what was wrong) if the output is invalid.
 */
export async function generateValidated<T>(
  llm: LlmProvider,
  req: JsonRequest,
  schema: z.ZodType<T>,
): Promise<T> {
  const first = check(await llm.generateJson(req), schema);
  if (first.ok) return first.value;

  const retryPrompt =
    `${req.prompt}\n\n` +
    `Your previous answer was rejected: ${first.error}\n` +
    "Answer again with a single JSON object that follows the schema exactly.";
  const second = check(await llm.generateJson({ ...req, prompt: retryPrompt }), schema);
  if (second.ok) return second.value;

  throw new InvalidModelOutputError(`Model returned invalid output twice: ${second.error}`);
}
