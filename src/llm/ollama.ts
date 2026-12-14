import type { JsonRequest, JsonSchema, LlmProvider, TextRequest } from "./provider";

/**
 * Ollama's "format" field takes standard JSON Schema. Our small schema type
 * marks optional values with `nullable: true`, which standard JSON Schema
 * writes as a type list that includes "null" (and null in the enum, if any).
 */
export function toOllamaSchema(schema: JsonSchema): Record<string, unknown> {
  const out: Record<string, unknown> = {
    type: schema.nullable ? [schema.type, "null"] : schema.type,
  };
  if (schema.description) out.description = schema.description;
  if (schema.enum) out.enum = schema.nullable ? [...schema.enum, null] : schema.enum;
  if (schema.items) out.items = toOllamaSchema(schema.items);
  if (schema.properties) {
    out.properties = Object.fromEntries(
      Object.entries(schema.properties).map(([k, v]) => [k, toOllamaSchema(v)]),
    );
    out.additionalProperties = false;
  }
  if (schema.required) out.required = schema.required;
  return out;
}

export interface OllamaOptions {
  /** For example http://localhost:11434 */
  baseUrl: string;
  model: string;
  /** Context window in tokens. Ollama's default is too small for a long transcript. */
  numCtx?: number;
  /** A local model can be slow, especially on the first call while it loads. */
  timeoutMs?: number;
  /** Replaced in tests. */
  fetchFn?: typeof fetch;
}

interface ChatResponse {
  message?: { content?: string };
  error?: string;
}

/** Talks to a local Ollama server through its native /api/chat endpoint. */
export class OllamaProvider implements LlmProvider {
  readonly model: string;
  private readonly url: string;
  private readonly baseUrl: string;
  private readonly numCtx: number;
  private readonly timeoutMs: number;
  private readonly fetchFn: typeof fetch;

  constructor(options: OllamaOptions) {
    this.model = options.model;
    this.baseUrl = options.baseUrl.replace(/\/+$/, "");
    this.url = `${this.baseUrl}/api/chat`;
    this.numCtx = options.numCtx ?? 8192;
    this.timeoutMs = options.timeoutMs ?? 300_000;
    this.fetchFn = options.fetchFn ?? fetch;
  }

  async generateJson(req: JsonRequest): Promise<string> {
    // "format" makes Ollama constrain the output to this JSON schema.
    return this.chat(req.system, req.prompt, toOllamaSchema(req.schema));
  }

  async generateText(req: TextRequest): Promise<string> {
    return this.chat(req.system, req.prompt, undefined);
  }

  private async chat(system: string, prompt: string, format: Record<string, unknown> | undefined): Promise<string> {
    const body = {
      model: this.model,
      stream: false,
      messages: [
        { role: "system", content: system },
        { role: "user", content: prompt },
      ],
      ...(format ? { format } : {}),
      // Temperature 0: the same transcript should give the same analysis.
      options: { temperature: 0, num_ctx: this.numCtx },
    };

    let res: Response;
    try {
      res = await this.fetchFn(this.url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(this.timeoutMs),
      });
    } catch (err) {
      if (err instanceof Error && (err.name === "TimeoutError" || err.name === "AbortError")) {
        throw new Error(
          `Ollama did not answer within ${Math.round(this.timeoutMs / 1000)}s. ` +
            "The model may be too large for this machine; try a smaller OLLAMA_MODEL or raise OLLAMA_TIMEOUT_MS.",
        );
      }
      const cause = (err as { cause?: { code?: string; message?: string } }).cause;
      const reason = cause?.code ?? cause?.message ?? (err instanceof Error ? err.message : "");
      throw new Error(
        `Cannot reach Ollama at ${this.baseUrl}. Is it running? Start the Ollama app or run "ollama serve".` +
          (reason ? ` (${reason})` : ""),
      );
    }

    if (!res.ok) {
      const detail = (await res.text().catch(() => "")).slice(0, 300);
      if (res.status === 404) {
        throw new Error(
          `Ollama does not have the model "${this.model}". Run: ollama pull ${this.model}`,
        );
      }
      throw new Error(`Ollama request failed (${res.status}): ${detail}`);
    }

    const data = (await res.json()) as ChatResponse;
    if (data.error) throw new Error(`Ollama error: ${data.error}`);
    const text = data.message?.content;
    if (!text || text.trim() === "") throw new Error("Ollama returned an empty response");
    return text;
  }
}
