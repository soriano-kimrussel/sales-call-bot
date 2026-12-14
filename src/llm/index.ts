import { requireEnv, settings } from "../config";
import { GeminiProvider } from "./gemini";
import { OllamaProvider } from "./ollama";
import type { LlmProvider } from "./provider";
import type { BackoffOptions } from "./retry";

/**
 * The one place that decides which model the app uses, from AI_PROVIDER in .env.
 * To add another hosted model (OpenAI, Claude), write a class that implements
 * LlmProvider, add its name to AI_PROVIDERS in src/config.ts and a case here.
 *
 * `backoff` only applies to hosted providers with rate limits.
 */
export function createLlm(backoff?: BackoffOptions): LlmProvider {
  switch (settings.aiProvider) {
    case "ollama":
      // Local model: no API key and no rate limits.
      return new OllamaProvider({
        baseUrl: settings.ollamaBaseUrl,
        model: settings.ollamaModel,
        numCtx: settings.ollamaNumCtx,
        timeoutMs: settings.ollamaTimeoutMs,
      });
    case "gemini": {
      // The key is only required when Gemini is the selected provider.
      const { GEMINI_API_KEY } = requireEnv("GEMINI_API_KEY");
      return new GeminiProvider(GEMINI_API_KEY!, settings.geminiModel, backoff);
    }
  }
}
