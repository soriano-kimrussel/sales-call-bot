export interface BackoffOptions {
  /** Retries after the first attempt. */
  retries?: number;
  baseMs?: number;
  maxMs?: number;
  sleep?: (ms: number) => Promise<void>;
  onRetry?: (attempt: number, waitMs: number) => void;
}

export const realSleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

function errorStatus(err: unknown): number | undefined {
  if (typeof err === "object" && err !== null) {
    const e = err as { status?: unknown; code?: unknown };
    if (typeof e.status === "number") return e.status;
    if (typeof e.code === "number") return e.code;
  }
  return undefined;
}

function errorMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

/** 429 (rate limit / quota) and 503 (overloaded) are worth retrying. */
export function isRetryable(err: unknown): boolean {
  const status = errorStatus(err);
  if (status === 429 || status === 503) return true;
  return /\b(429|503)\b|RESOURCE_EXHAUSTED|UNAVAILABLE|rate limit/i.test(errorMessage(err));
}

/** Gemini puts a hint like "retryDelay":"23s" (or "retry in 23.5s") in 429 errors. */
export function retryDelayHintMs(err: unknown): number | undefined {
  const m =
    /"retryDelay"\s*:\s*"(\d+(?:\.\d+)?)s"/.exec(errorMessage(err)) ??
    /retry in (\d+(?:\.\d+)?)\s*s/i.exec(errorMessage(err));
  return m ? Math.ceil(Number(m[1]) * 1000) : undefined;
}

/** Runs fn, retrying rate-limit errors with exponential backoff. */
export async function withBackoff<T>(fn: () => Promise<T>, options: BackoffOptions = {}): Promise<T> {
  const { retries = 4, baseMs = 2000, maxMs = 60_000, sleep = realSleep, onRetry } = options;
  for (let attempt = 0; ; attempt++) {
    try {
      return await fn();
    } catch (err) {
      if (attempt >= retries || !isRetryable(err)) throw err;
      const hint = retryDelayHintMs(err);
      const waitMs = Math.min(maxMs, Math.max(hint ?? 0, baseMs * 2 ** attempt));
      onRetry?.(attempt + 1, waitMs);
      await sleep(waitMs);
    }
  }
}
