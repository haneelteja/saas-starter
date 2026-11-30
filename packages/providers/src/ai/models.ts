// Model lists for the Connections page's model picker, plus a shared way to
// turn a provider's HTTP error into something a person can act on.

export interface AiModelOption {
  id: string;
  name: string;
  /** USD per million input tokens, when the provider publishes it. Negative = varies (routers). */
  promptPerMillion?: number;
  /** USD per million output tokens, when the provider publishes it. */
  completionPerMillion?: number;
  /** Max input tokens the model accepts, when the provider publishes it. */
  contextLength?: number;
}

/** What each AI adapter uses when the connection has no model set. Mirrors
 * the DEFAULT_MODEL constants in anthropic.ts / openai.ts / gemini.ts /
 * openrouter.ts. */
export const AI_DEFAULT_MODELS: Record<string, string> = {
  anthropic: "claude-sonnet-5-5",
  openai: "gpt-4o",
  gemini: "gemini-2.0-flash",
  openrouter: "openai/gpt-4o-mini",
};

/** "OpenRouter responded 401: User not found." — the provider's own message
 * when its body has one, so a bad key and an empty balance read differently. */
export async function describeHttpError(label: string, res: Response): Promise<string> {
  const text = await res.text().catch(() => "");
  let message = "";
  try {
    const body = JSON.parse(text) as { error?: { message?: string } | string; message?: string };
    message = typeof body.error === "string" ? body.error : body.error?.message ?? body.message ?? "";
  } catch {
    message = text.slice(0, 200);
  }
  const hint =
    res.status === 401
      ? " The API key is invalid or was deleted. Create a new key and paste it in with Edit."
      : res.status === 402
        ? " The account is out of credits."
        : res.status === 403
          ? " The key isn't allowed to do this."
          : "";
  return `${label} responded ${res.status}${message ? `: ${message.trim()}` : ""}.${hint}`.replace(/\.\./g, ".");
}

async function listOpenRouter(credentials: Record<string, string>): Promise<AiModelOption[]> {
  // The model list is public: it loads even when the stored key is broken,
  // which is exactly when someone opens this picker.
  const res = await fetch("https://openrouter.ai/api/v1/models", {
    headers: credentials.apiKey ? { Authorization: `Bearer ${credentials.apiKey}` } : {},
  });
  const finalRes = res.status === 401 ? await fetch("https://openrouter.ai/api/v1/models") : res;
  if (!finalRes.ok) throw new Error(await describeHttpError("OpenRouter", finalRes));
  const body = (await finalRes.json()) as {
    data?: {
      id: string;
      name?: string;
      context_length?: number | null;
      pricing?: { prompt?: string; completion?: string };
      architecture?: { output_modalities?: string[] };
    }[];
  };
  return (body.data ?? [])
    .filter((m) => !m.id.endsWith(":batch") && (m.architecture?.output_modalities ?? ["text"]).includes("text"))
    .map((m) => ({
      id: m.id,
      name: m.name ?? m.id,
      // OpenRouter prices are USD per token as strings ("0.00000015").
      promptPerMillion: Number(m.pricing?.prompt ?? 0) * 1_000_000,
      completionPerMillion: Number(m.pricing?.completion ?? 0) * 1_000_000,
      contextLength: m.context_length ?? undefined,
    }));
}

async function listAnthropic(credentials: Record<string, string>): Promise<AiModelOption[]> {
  const res = await fetch("https://api.anthropic.com/v1/models?limit=100", {
    headers: { "x-api-key": credentials.apiKey ?? "", "anthropic-version": "2023-06-01" },
  });
  if (!res.ok) throw new Error(await describeHttpError("Anthropic", res));
  const body = (await res.json()) as { data?: { id: string; display_name?: string }[] };
  return (body.data ?? []).map((m) => ({ id: m.id, name: m.display_name ?? m.id }));
}

async function listOpenAi(credentials: Record<string, string>): Promise<AiModelOption[]> {
  const res = await fetch("https://api.openai.com/v1/models", { headers: { Authorization: `Bearer ${credentials.apiKey ?? ""}` } });
  if (!res.ok) throw new Error(await describeHttpError("OpenAI", res));
  const body = (await res.json()) as { data?: { id: string }[] };
  // Chat-capable families only; the raw list also has embeddings, audio, image and moderation models.
  return (body.data ?? [])
    .filter((m) => /^(gpt-|o\d|chatgpt-)/.test(m.id) && !/(audio|realtime|transcribe|tts|image|search|embedding)/.test(m.id))
    .map((m) => ({ id: m.id, name: m.id }))
    .sort((a, b) => a.id.localeCompare(b.id));
}

async function listGemini(credentials: Record<string, string>): Promise<AiModelOption[]> {
  const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models?pageSize=200&key=${encodeURIComponent(credentials.apiKey ?? "")}`);
  if (!res.ok) throw new Error(await describeHttpError("Gemini", res));
  const body = (await res.json()) as {
    models?: { name: string; displayName?: string; inputTokenLimit?: number; supportedGenerationMethods?: string[] }[];
  };
  // Gemini publishes context limits but not prices.
  return (body.models ?? [])
    .filter((m) => (m.supportedGenerationMethods ?? []).includes("generateContent"))
    .map((m) => ({ id: m.name.replace(/^models\//, ""), name: m.displayName ?? m.name, contextLength: m.inputTokenLimit }));
}

const LISTERS: Record<string, (credentials: Record<string, string>) => Promise<AiModelOption[]>> = {
  openrouter: listOpenRouter,
  anthropic: listAnthropic,
  openai: listOpenAi,
  gemini: listGemini,
};

export async function listAiModels(provider: string, credentials: Record<string, string>): Promise<AiModelOption[]> {
  const lister = LISTERS[provider];
  if (!lister) throw new Error(`No model list for ${provider}`);
  return lister(credentials);
}
