/**
 * Small subset of JSON Schema that every provider adapter must understand.
 * Adapters translate it to their own structured-output format.
 */
export interface JsonSchema {
  type: "object" | "string" | "boolean" | "array" | "number" | "integer";
  description?: string;
  nullable?: boolean;
  enum?: string[];
  properties?: Record<string, JsonSchema>;
  required?: string[];
  items?: JsonSchema;
}

export interface JsonRequest {
  system: string;
  prompt: string;
  schema: JsonSchema;
}

export interface TextRequest {
  system: string;
  prompt: string;
}

/**
 * The only thing the rest of the app knows about a model. To swap Gemini for
 * another model, write one more class that implements this interface and
 * return it from createLlm() in src/llm/index.ts.
 */
export interface LlmProvider {
  /** Model identifier, stored with each analysis. */
  readonly model: string;
  /** Returns the raw text of a JSON response (validated by the caller). */
  generateJson(req: JsonRequest): Promise<string>;
  generateText(req: TextRequest): Promise<string>;
}
