import type { AiProviderId } from "../types";

/**
 * One AI completion that is allowed to search the live web, used for lead
 * research. Each provider has its own built-in search tool; this normalises
 * them to the same shape: the model's final text, plus the URLs the search
 * actually returned. Those URLs are what research claims are checked
 * against (see @app/core's leadResearch.ts), so a claim the model makes
 * without a real source can be flagged instead of trusted.
 */
export interface WebResearchRequest {
  system: string;
  user: string;
  maxTokens?: number;
  /** Upper bound on searches in one run (cost control). */
  maxSearches?: number;
  timeoutMs?: number;
}

export interface WebSource {
  url: string;
  title: string;
}

export interface WebResearchResult {
  text: string;
  sources: WebSource[];
  model: string;
}

export type WebResearcher = (credentials: Record<string, string>, request: WebResearchRequest) => Promise<WebResearchResult>;

const DEFAULT_TIMEOUT_MS = 5 * 60 * 1000;
const DEFAULT_MAX_SEARCHES = 8;

function dedupe(sources: WebSource[]): WebSource[] {
  const seen = new Set<string>();
  const out: WebSource[] = [];
  for (const s of sources) {
    if (!s.url || seen.has(s.url)) continue;
    seen.add(s.url);
    out.push({ url: s.url, title: s.title || s.url });
  }
  return out;
}

async function postJson(url: string, headers: Record<string, string>, body: unknown, timeoutMs: number, label: string): Promise<any> {
  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...headers },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!res.ok) {
    const text = await res.text().catch(() => "");
    throw new Error(`${label} research request failed (${res.status}): ${text.slice(0, 500)}`);
  }
  return res.json();
}

// ---------------------------------------------------------------- Anthropic

const ANTHROPIC_DEFAULT_MODEL = "claude-sonnet-5-5";
/** Models that support the dynamic-filtering web search tool; older ones get the basic variant. */
const ANTHROPIC_NEW_SEARCH = /^claude-(fable|mythos)|^claude-(opus|sonnet)-(4-[6-9]|5)/;
const MAX_PAUSE_CONTINUATIONS = 5;

export const researchAnthropic: WebResearcher = async (credentials, request) => {
  const apiKey = credentials.apiKey;
  if (!apiKey) throw new Error("apiKey is required");
  const model = credentials.model || ANTHROPIC_DEFAULT_MODEL;
  const timeoutMs = request.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const tool = {
    type: ANTHROPIC_NEW_SEARCH.test(model) ? "web_search_20260209" : "web_search_20250305",
    name: "web_search",
    max_uses: request.maxSearches ?? DEFAULT_MAX_SEARCHES,
  };

  const messages: Array<{ role: "user" | "assistant"; content: unknown }> = [{ role: "user", content: request.user }];
  const sources: WebSource[] = [];
  let text = "";

  for (let i = 0; i <= MAX_PAUSE_CONTINUATIONS; i++) {
    const data = await postJson(
      "https://api.anthropic.com/v1/messages",
      { "x-api-key": apiKey, "anthropic-version": "2023-06-01" },
      { model, max_tokens: request.maxTokens ?? 16000, system: request.system, messages, tools: [tool] },
      timeoutMs,
      "Anthropic"
    );
    if (data.stop_reason === "refusal") throw new Error("The AI provider declined this research request.");

    for (const block of (data.content ?? []) as any[]) {
      if (block.type === "text" && typeof block.text === "string") {
        text += block.text;
        for (const c of block.citations ?? []) if (c?.url) sources.push({ url: c.url, title: c.title ?? "" });
      } else if (block.type === "web_search_tool_result" && Array.isArray(block.content)) {
        // A list is a success; an error comes back as a single object.
        for (const r of block.content) if (r?.type === "web_search_result" && r.url) sources.push({ url: r.url, title: r.title ?? "" });
      }
    }

    // The server-side search loop hit its iteration limit: send the turn back to continue.
    // The assistant turn so far is everything returned across continuations.
    if (data.stop_reason === "pause_turn") {
      const prior = messages.length > 1 ? (messages[1].content as unknown[]) : [];
      messages.splice(1, messages.length - 1, { role: "assistant", content: [...prior, ...(data.content ?? [])] });
      continue;
    }
    return { text, sources: dedupe(sources), model };
  }
  return { text, sources: dedupe(sources), model };
};

// ------------------------------------------------------------------- OpenAI

const OPENAI_DEFAULT_MODEL = "gpt-4o";

export const researchOpenAi: WebResearcher = async (credentials, request) => {
  const apiKey = credentials.apiKey;
  if (!apiKey) throw new Error("apiKey is required");
  const model = credentials.model || OPENAI_DEFAULT_MODEL;
  const data = await postJson(
    "https://api.openai.com/v1/responses",
    { Authorization: `Bearer ${apiKey}` },
    {
      model,
      instructions: request.system,
      input: request.user,
      tools: [{ type: "web_search" }],
      max_output_tokens: request.maxTokens ?? 16000,
    },
    request.timeoutMs ?? DEFAULT_TIMEOUT_MS,
    "OpenAI"
  );
  let text = "";
  const sources: WebSource[] = [];
  for (const item of (data.output ?? []) as any[]) {
    if (item.type === "message") {
      for (const part of item.content ?? []) {
        if (part.type !== "output_text") continue;
        text += part.text ?? "";
        for (const a of part.annotations ?? []) if (a.type === "url_citation" && a.url) sources.push({ url: a.url, title: a.title ?? "" });
      }
    } else if (item.type === "web_search_call") {
      for (const s of item.action?.sources ?? []) if (s?.url) sources.push({ url: s.url, title: s.title ?? "" });
    }
  }
  return { text, sources: dedupe(sources), model };
};

// ------------------------------------------------------------------- Gemini

const GEMINI_DEFAULT_MODEL = "gemini-2.0-flash";

export const researchGemini: WebResearcher = async (credentials, request) => {
  const apiKey = credentials.apiKey;
  if (!apiKey) throw new Error("apiKey is required");
  const model = credentials.model || GEMINI_DEFAULT_MODEL;
  const data = await postJson(
    `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`,
    {},
    {
      systemInstruction: { parts: [{ text: request.system }] },
      contents: [{ role: "user", parts: [{ text: request.user }] }],
      tools: [{ google_search: {} }],
      generationConfig: { maxOutputTokens: request.maxTokens ?? 8192 },
    },
    request.timeoutMs ?? DEFAULT_TIMEOUT_MS,
    "Gemini"
  );
  const candidate = data.candidates?.[0];
  const text = ((candidate?.content?.parts ?? []) as any[]).map((p) => p.text ?? "").join("");
  // Grounding links are Google redirect URLs; the title is the site's domain.
  const sources: WebSource[] = ((candidate?.groundingMetadata?.groundingChunks ?? []) as any[])
    .map((c) => ({ url: c.web?.uri ?? "", title: c.web?.title ?? "" }))
    .filter((s) => s.url);
  return { text, sources: dedupe(sources), model };
};

// --------------------------------------------------------------- OpenRouter

const OPENROUTER_DEFAULT_MODEL = "openai/gpt-4o-mini";

export const researchOpenRouter: WebResearcher = async (credentials, request) => {
  const apiKey = credentials.apiKey;
  if (!apiKey) throw new Error("apiKey is required");
  const model = credentials.model || OPENROUTER_DEFAULT_MODEL;
  const data = await postJson(
    "https://openrouter.ai/api/v1/chat/completions",
    { Authorization: `Bearer ${apiKey}`, "X-Title": process.env.APP_NAME ?? "App" },
    {
      model,
      max_tokens: request.maxTokens ?? 8000,
      plugins: [{ id: "web", max_results: request.maxSearches ?? DEFAULT_MAX_SEARCHES }],
      messages: [
        { role: "system", content: request.system },
        { role: "user", content: request.user },
      ],
    },
    request.timeoutMs ?? DEFAULT_TIMEOUT_MS,
    "OpenRouter"
  );
  const message = data.choices?.[0]?.message ?? {};
  const sources: WebSource[] = ((message.annotations ?? []) as any[])
    .filter((a) => a.type === "url_citation" && a.url_citation?.url)
    .map((a) => ({ url: a.url_citation.url, title: a.url_citation.title ?? "" }));
  return { text: typeof message.content === "string" ? message.content : "", sources: dedupe(sources), model };
};

export const webResearchers: Record<AiProviderId, WebResearcher> = {
  anthropic: researchAnthropic,
  openai: researchOpenAi,
  gemini: researchGemini,
  openrouter: researchOpenRouter,
};

/** Which connected provider runs research, best first: Anthropic and OpenAI
 * have the strongest built-in search, OpenRouter's web plugin the weakest. */
export const WEB_RESEARCH_PREFERENCE: AiProviderId[] = ["anthropic", "openai", "gemini", "openrouter"];

export function getWebResearcher(provider: string): WebResearcher | undefined {
  return webResearchers[provider as AiProviderId];
}
