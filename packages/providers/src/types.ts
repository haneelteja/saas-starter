export const AI_PROVIDER_IDS = ["anthropic", "openai", "gemini", "openrouter"] as const;
export type AiProviderId = (typeof AI_PROVIDER_IDS)[number];

/** Every integration a customer can connect. Add your own ids here (and a tester in registry.ts) to support more. */
export type ProviderId = AiProviderId;

export interface ConnectionTestResult {
  ok: boolean;
  accountLabel?: string;
  error?: string;
}

/**
 * Validates that a set of credentials actually works against the provider,
 * without sending anything. Credentials are plain JS objects here — the
 * encrypted-at-rest handling lives entirely in packages/db's vault and
 * apps/api's connections routes; testers never see ciphertext.
 */
export type ConnectionTester = (credentials: Record<string, string>) => Promise<ConnectionTestResult>;

export interface AiCompletionRequest {
  system?: string;
  user: string;
  maxTokens?: number;
  /** Multi-turn conversation history, for the copilot — when set, adapters
   * use this instead of `user` as the message list (with `user` ignored). */
  messages?: { role: "user" | "assistant"; content: string }[];
}

/** Returns the raw text completion — JSON parsing/validation is the caller's
 * job, same as the original prototype's S.sample.json() callers did. */
export type AiCompleter = (credentials: Record<string, string>, request: AiCompletionRequest) => Promise<string>;

/**
 * Only OpenAI implements this (see getEmbedder) — kb_items.embedding is a
 * fixed vector(1536) column matching text-embedding-3-small's native output
 * size exactly. Gemini's embeddings are 768-dimensional; mixing dimensions
 * in one pgvector column isn't viable, so Gemini/Anthropic connections fall
 * back to plain-text KB context instead of real similarity search.
 */
export type Embedder = (credentials: Record<string, string>, text: string) => Promise<number[]>;

export interface GeneratedImage {
  base64: string;
  mimeType: string;
}

/** Only OpenRouter implements this today (see ai/openrouterImage.ts) — none
 * of the other three providers in this file expose an image-generation API
 * of their own; OpenRouter proxies many image models behind one endpoint. */
export type ImageGenerator = (credentials: Record<string, string>, prompt: string) => Promise<GeneratedImage>;
