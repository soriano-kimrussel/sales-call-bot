import "dotenv/config";

/** Reads an optional env var. Values are never logged anywhere in this app. */
export function env(name: string, fallback = ""): string {
  const value = process.env[name];
  return value === undefined || value.trim() === "" ? fallback : value.trim();
}

/** Throws an error that names the missing variables, never their values. */
export function requireEnv(...names: string[]): Record<string, string> {
  const missing = names.filter((n) => env(n) === "");
  if (missing.length > 0) {
    throw new Error(
      `Missing required settings in .env: ${missing.join(", ")}. See .env.example.`,
    );
  }
  return Object.fromEntries(names.map((n) => [n, env(n)]));
}

export const AI_PROVIDERS = ["ollama", "gemini"] as const;
export type AiProvider = (typeof AI_PROVIDERS)[number];

function positiveInt(name: string, fallback: number): number {
  const n = Number(env(name, String(fallback)));
  return Number.isInteger(n) && n > 0 ? n : fallback;
}

export const settings = {
  /** Which model runs the analysis and intent parsing. Default: local Ollama. */
  get aiProvider(): AiProvider {
    const value = env("AI_PROVIDER", "ollama").toLowerCase();
    if (!(AI_PROVIDERS as readonly string[]).includes(value)) {
      throw new Error(`AI_PROVIDER in .env must be one of: ${AI_PROVIDERS.join(", ")}`);
    }
    return value as AiProvider;
  },
  get ollamaBaseUrl() {
    return env("OLLAMA_BASE_URL", "http://localhost:11434");
  },
  get ollamaModel() {
    return env("OLLAMA_MODEL", "qwen2.5:7b");
  },
  get ollamaNumCtx() {
    return positiveInt("OLLAMA_NUM_CTX", 8192);
  },
  get ollamaTimeoutMs() {
    return positiveInt("OLLAMA_TIMEOUT_MS", 300_000);
  },
  /** Pause between transcripts during ingest. Only hosted free tiers need one. */
  get ingestDelayMs(): number {
    return this.aiProvider === "gemini" ? this.geminiDelayMs : 0;
  },
  get timezone() {
    return env("REPORT_TIMEZONE", "America/New_York");
  },
  get reportCron() {
    return env("REPORT_CRON", "0 9 * * 6");
  },
  get purchaseCheckCron() {
    // Every 3 hours: about 240 Airtable API calls a month, inside the free plan's monthly limit.
    return env("PURCHASE_CHECK_CRON", "0 */3 * * *");
  },
  get transcriptsDir() {
    return env("TRANSCRIPTS_DIR", "./transcripts");
  },
  get dbPath() {
    return env("DB_PATH", "./data/sales.db");
  },
  get geminiModel() {
    return env("GEMINI_MODEL", "gemini-3.8-flash");
  },
  get geminiDelayMs() {
    const n = Number(env("GEMINI_DELAY_MS", "4500"));
    return Number.isFinite(n) && n >= 0 ? n : 4500;
  },
  get airtableTable() {
    return env("AIRTABLE_TABLE", "Payments");
  },
  get airtableConfigured() {
    return env("AIRTABLE_TOKEN") !== "" && env("AIRTABLE_BASE_ID") !== "";
  },
};
