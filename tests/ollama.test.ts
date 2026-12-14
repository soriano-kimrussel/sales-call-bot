import { afterEach, describe, expect, it, vi } from "vitest";
import { intentSchema, parseIntent } from "../src/bot/intent";
import { settings } from "../src/config";
import { createLlm } from "../src/llm";
import { analyzeTranscript } from "../src/llm/analyze";
import { GeminiProvider } from "../src/llm/gemini";
import { OllamaProvider, toOllamaSchema } from "../src/llm/ollama";
import { analysisJsonSchema } from "../src/llm/schemas";
import { analysis, intent } from "./helpers";

interface SentRequest {
  url: string;
  body: {
    model: string;
    stream: boolean;
    messages: { role: string; content: string }[];
    format?: Record<string, unknown>;
    options: { temperature: number; num_ctx: number };
  };
}

/** A fake Ollama server: answers each /api/chat call with the next reply. */
function fakeOllama(...replies: (string | object | Response | Error)[]) {
  const requests: SentRequest[] = [];
  const fetchFn = (async (url: string | URL | Request, init?: RequestInit) => {
    requests.push({ url: String(url), body: JSON.parse(String(init?.body)) as SentRequest["body"] });
    const reply = replies.length > 1 ? replies.shift()! : replies[0]!;
    if (reply instanceof Error) throw reply;
    if (reply instanceof Response) return reply;
    const content = typeof reply === "string" ? reply : JSON.stringify(reply);
    return new Response(
      JSON.stringify({ model: "qwen2.5:7b", message: { role: "assistant", content }, done: true }),
      { status: 200, headers: { "Content-Type": "application/json" } },
    );
  }) as typeof fetch;
  const provider = new OllamaProvider({ baseUrl: "http://localhost:11434/", model: "qwen2.5:7b", fetchFn });
  return { provider, requests };
}

const CALL = { repName: "John Carter", prospectName: "Robert Hayes", date: "2026-12-08", body: "Robert Hayes: Too expensive." };

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("OllamaProvider request", () => {
  it("posts to /api/chat with the schema in format, temperature 0 and no streaming", async () => {
    const { provider, requests } = fakeOllama(analysis());
    await provider.generateJson({ system: "SYSTEM", prompt: "PROMPT", schema: analysisJsonSchema });

    expect(requests).toHaveLength(1);
    const { url, body } = requests[0]!;
    expect(url).toBe("http://localhost:11434/api/chat");
    expect(body.model).toBe("qwen2.5:7b");
    expect(body.stream).toBe(false);
    expect(body.options.temperature).toBe(0);
    expect(body.options.num_ctx).toBe(8192);
    expect(body.messages).toEqual([
      { role: "system", content: "SYSTEM" },
      { role: "user", content: "PROMPT" },
    ]);
    expect(body.format).toMatchObject({
      type: "object",
      required: analysisJsonSchema.required,
      properties: {
        outcome: { type: "string", enum: ["closed", "not_closed", "unclear"] },
        verbal_close: { type: "boolean" },
        key_quotes: { type: "array", items: { type: "string" } },
      },
    });
  });

  it("sends plain text requests without a format, still at temperature 0", async () => {
    const { provider, requests } = fakeOllama("Robert said the price was too high.");
    const text = await provider.generateText({ system: "S", prompt: "P" });
    expect(text).toBe("Robert said the price was too high.");
    expect(requests[0]!.body.format).toBeUndefined();
    expect(requests[0]!.body.options.temperature).toBe(0);
  });

  it("writes nullable fields as standard JSON Schema", () => {
    expect(toOllamaSchema({ type: "string", nullable: true })).toEqual({ type: ["string", "null"] });
    expect(toOllamaSchema({ type: "string", nullable: true, enum: ["pricing", "timing"] })).toEqual({
      type: ["string", "null"],
      enum: ["pricing", "timing", null],
    });
    expect(toOllamaSchema({ type: "object", properties: { a: { type: "boolean" } }, required: ["a"] })).toEqual({
      type: "object",
      properties: { a: { type: "boolean" } },
      additionalProperties: false,
      required: ["a"],
    });
  });
});

describe("call analysis with Ollama", () => {
  it("returns an analysis that passes the zod schema", async () => {
    const { provider } = fakeOllama(analysis({ main_objection: "pricing" }));
    const result = await analyzeTranscript(provider, CALL);
    expect(result).toMatchObject({ outcome: "not_closed", main_objection: "pricing", verbal_close: false });
  });

  it("retries once on invalid output and sends the same schema again", async () => {
    const { provider, requests } = fakeOllama({ ...analysis(), outcome: "won" }, analysis());
    const result = await analyzeTranscript(provider, CALL);

    expect(result.outcome).toBe("not_closed");
    expect(requests).toHaveLength(2);
    expect(requests[1]!.body.format).toEqual(requests[0]!.body.format);
    expect(requests[1]!.body.messages[1]!.content).toContain("previous answer was rejected");
    expect(requests[1]!.body.options.temperature).toBe(0);
  });

  it("fails after exactly one retry when the output stays invalid", async () => {
    const { provider, requests } = fakeOllama("Sure! Here is my analysis of the call...");
    await expect(analyzeTranscript(provider, CALL)).rejects.toThrow(/invalid output twice/);
    expect(requests).toHaveLength(2);
  });

  it("accepts JSON wrapped in a markdown code fence", async () => {
    const { provider } = fakeOllama("```json\n" + JSON.stringify(analysis()) + "\n```");
    await expect(analyzeTranscript(provider, CALL)).resolves.toMatchObject({ outcome: "not_closed" });
  });
});

describe("question intent parsing with Ollama", () => {
  const context = { today: "2026-12-11" };

  it("returns an intent that passes the zod schema", async () => {
    const { provider, requests } = fakeOllama(intent({ intent: "count_calls", rep_name: "John", date_preset: "this_week" }));
    const parsed = await parseIntent(provider, "How many calls did John make this week?", context);

    expect(parsed).toEqual(intentSchema.parse(intent({ intent: "count_calls", rep_name: "John", date_preset: "this_week" })));
    // Optional fields are sent as nullable so the model can answer null instead of inventing a value.
    const properties = requests[0]!.body.format!.properties as Record<string, { type: unknown; enum?: unknown[] }>;
    expect(properties.rep_name!.type).toEqual(["string", "null"]);
    expect(properties.objection!.enum).toContain(null);
    expect(properties.intent!.enum).toContain("filter_by_objection");
  });

  it("retries once when the intent is not one of the allowed values", async () => {
    const { provider, requests } = fakeOllama(
      intent({ intent: "count_everything" }),
      intent({ intent: "filter_by_objection", objection: "pricing" }),
    );
    const parsed = await parseIntent(provider, "Show me all calls where pricing was the main objection.", context);
    expect(parsed).toMatchObject({ intent: "filter_by_objection", objection: "pricing" });
    expect(requests).toHaveLength(2);
  });

  it("treats empty strings from the model as null", async () => {
    const { provider } = fakeOllama(intent({ intent: "summarize_call", prospect_name: "  ", call_id: "" }));
    const parsed = await parseIntent(provider, "Summarize this call.", context);
    expect(parsed).toMatchObject({ prospect_name: null, call_id: null });
  });
});

describe("OllamaProvider errors", () => {
  it("explains how to start Ollama when it is not running", async () => {
    const { provider } = fakeOllama(new TypeError("fetch failed"));
    await expect(provider.generateText({ system: "S", prompt: "P" })).rejects.toThrow(
      /Cannot reach Ollama at http:\/\/localhost:11434\. Is it running\?/,
    );
  });

  it("explains how to download a missing model", async () => {
    const { provider } = fakeOllama(new Response('{"error":"model \\"qwen2.5:7b\\" not found"}', { status: 404 }));
    await expect(provider.generateText({ system: "S", prompt: "P" })).rejects.toThrow("ollama pull qwen2.5:7b");
  });

  it("reports other HTTP errors and empty answers", async () => {
    const broken = fakeOllama(new Response("out of memory", { status: 500 }));
    await expect(broken.provider.generateText({ system: "S", prompt: "P" })).rejects.toThrow("Ollama request failed (500)");
    const empty = fakeOllama("   ");
    await expect(empty.provider.generateText({ system: "S", prompt: "P" })).rejects.toThrow("empty response");
  });

  it("explains a timeout", async () => {
    const { provider } = fakeOllama(Object.assign(new Error("timed out"), { name: "TimeoutError" }));
    await expect(provider.generateText({ system: "S", prompt: "P" })).rejects.toThrow(/did not answer within 300s/);
  });
});

describe("provider selection from .env", () => {
  it("defaults to Ollama with the default URL and model, and needs no Gemini key", () => {
    vi.stubEnv("AI_PROVIDER", "");
    vi.stubEnv("OLLAMA_BASE_URL", "");
    vi.stubEnv("OLLAMA_MODEL", "");
    vi.stubEnv("GEMINI_API_KEY", "");
    expect(settings.aiProvider).toBe("ollama");
    expect(settings.ollamaBaseUrl).toBe("http://localhost:11434");
    const llm = createLlm();
    expect(llm).toBeInstanceOf(OllamaProvider);
    expect(llm.model).toBe("qwen2.5:7b");
  });

  it("reads OLLAMA_MODEL and OLLAMA_BASE_URL", () => {
    vi.stubEnv("AI_PROVIDER", "ollama");
    vi.stubEnv("OLLAMA_BASE_URL", "http://127.0.0.1:9999");
    vi.stubEnv("OLLAMA_MODEL", "llama3.1:8b");
    expect(settings.ollamaBaseUrl).toBe("http://127.0.0.1:9999");
    expect(createLlm().model).toBe("llama3.1:8b");
  });

  it("requires GEMINI_API_KEY only when AI_PROVIDER=gemini", () => {
    vi.stubEnv("AI_PROVIDER", "gemini");
    vi.stubEnv("GEMINI_API_KEY", "");
    expect(() => createLlm()).toThrow("Missing required settings in .env: GEMINI_API_KEY");

    vi.stubEnv("GEMINI_API_KEY", "test-key-not-real");
    expect(createLlm()).toBeInstanceOf(GeminiProvider);
  });

  it("rejects an unknown provider name", () => {
    vi.stubEnv("AI_PROVIDER", "chatgpt");
    expect(() => createLlm()).toThrow("AI_PROVIDER in .env must be one of: ollama, gemini");
  });

  it("does not wait between transcripts with Ollama, but does with Gemini", () => {
    vi.stubEnv("GEMINI_DELAY_MS", "4500");
    vi.stubEnv("AI_PROVIDER", "ollama");
    expect(settings.ingestDelayMs).toBe(0);
    vi.stubEnv("AI_PROVIDER", "gemini");
    expect(settings.ingestDelayMs).toBe(4500);
  });
});
