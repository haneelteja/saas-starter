import type { AiCompleter, AiProviderId, ConnectionTester, Embedder, ImageGenerator, ProviderId } from "./types";
import { testAnthropic, completeAnthropic } from "./ai/anthropic";
import { testOpenAi, completeOpenAi, embedOpenAi } from "./ai/openai";
import { testGemini, completeGemini } from "./ai/gemini";
import { testOpenRouter, completeOpenRouter } from "./ai/openrouter";
import { generateImage } from "./ai/openrouterImage";

export const connectionTesters: Record<ProviderId, ConnectionTester> = {
  anthropic: testAnthropic,
  openai: testOpenAi,
  gemini: testGemini,
  openrouter: testOpenRouter,
};

export function getConnectionTester(providerId: string): ConnectionTester | undefined {
  return connectionTesters[providerId as ProviderId];
}

export const aiCompleters: Record<AiProviderId, AiCompleter> = {
  anthropic: completeAnthropic,
  openai: completeOpenAi,
  gemini: completeGemini,
  openrouter: completeOpenRouter,
};

export function getAiCompleter(providerId: string): AiCompleter | undefined {
  return aiCompleters[providerId as AiProviderId];
}

// Only OpenAI — see Embedder's own doc comment in types.ts for why Gemini
// isn't here despite having an embeddings API of its own.
export const embedders: Partial<Record<AiProviderId, Embedder>> = {
  openai: embedOpenAi,
};

export function getEmbedder(providerId: string): Embedder | undefined {
  return embedders[providerId as AiProviderId];
}

// Only OpenRouter — see ImageGenerator's own doc comment in types.ts.
export const imageGenerators: Partial<Record<AiProviderId, ImageGenerator>> = {
  openrouter: generateImage,
};

export function getImageGenerator(providerId: string): ImageGenerator | undefined {
  return imageGenerators[providerId as AiProviderId];
}
