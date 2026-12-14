import { GoogleGenAI } from "@google/genai";
import type { JsonRequest, JsonSchema, LlmProvider, TextRequest } from "./provider";
import { withBackoff, type BackoffOptions } from "./retry";

/** Gemini's responseSchema uses the same shape with upper-case type names. */
export function toGeminiSchema(schema: JsonSchema): Record<string, unknown> {
  const out: Record<string, unknown> = { type: schema.type.toUpperCase() };
  if (schema.description) out.description = schema.description;
  if (schema.nullable) out.nullable = true;
  if (schema.enum) out.enum = schema.enum;
  if (schema.required) out.required = schema.required;
  if (schema.items) out.items = toGeminiSchema(schema.items);
  if (schema.properties) {
    out.properties = Object.fromEntries(
      Object.entries(schema.properties).map(([k, v]) => [k, toGeminiSchema(v)]),
    );
    out.propertyOrdering = Object.keys(schema.properties);
  }
  return out;
}

export class GeminiProvider implements LlmProvider {
  private readonly client: GoogleGenAI;

  constructor(
    apiKey: string,
    readonly model: string,
    private readonly backoff: BackoffOptions = {},
  ) {
    this.client = new GoogleGenAI({ apiKey });
  }

  async generateJson(req: JsonRequest): Promise<string> {
    return this.call(req.system, req.prompt, {
      responseMimeType: "application/json",
      responseSchema: toGeminiSchema(req.schema),
    });
  }

  async generateText(req: TextRequest): Promise<string> {
    return this.call(req.system, req.prompt, {});
  }

  private async call(system: string, prompt: string, extra: Record<string, unknown>): Promise<string> {
    const backoff: BackoffOptions = {
      onRetry: (attempt, waitMs) =>
        console.warn(`Gemini rate limit, retry ${attempt} in ${Math.round(waitMs / 1000)}s`),
      ...this.backoff,
    };
    const response = await withBackoff(
      () =>
        this.client.models.generateContent({
          model: this.model,
          contents: prompt,
          // Temperature is left at the model default: Google advises against
          // lowering it on current Gemini models. The schema keeps output strict.
          config: { systemInstruction: system, ...extra },
        }),
      backoff,
    );
    const text = response.text;
    if (!text) throw new Error("Gemini returned an empty response");
    return text;
  }
}
