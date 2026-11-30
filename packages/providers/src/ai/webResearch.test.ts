import { afterEach, describe, expect, it, vi } from "vitest";
import { researchAnthropic, researchGemini, researchOpenAi, researchOpenRouter } from "./webResearch";

const req = { system: "sys", user: "research Acme" };

function mockFetch(...bodies: unknown[]) {
  const fn = vi.fn();
  for (const b of bodies) fn.mockResolvedValueOnce(new Response(JSON.stringify(b), { status: 200 }));
  vi.stubGlobal("fetch", fn);
  return fn;
}

afterEach(() => vi.unstubAllGlobals());

describe("researchAnthropic", () => {
  it("uses the web search tool variant the model supports", async () => {
    const fn = mockFetch({ stop_reason: "end_turn", content: [{ type: "text", text: "{}" }] });
    await researchAnthropic({ apiKey: "k", model: "claude-opus-5-5" }, req);
    expect(JSON.parse(fn.mock.calls[0][1].body).tools[0].type).toBe("web_search_20260209");
    mockFetch({ stop_reason: "end_turn", content: [] });
    await researchAnthropic({ apiKey: "k", model: "claude-sonnet-4-5" }, req);
    expect(JSON.parse((fetch as any).mock.calls[0][1].body).tools[0].type).toBe("web_search_20250305");
    // The default model is a current one, so it gets the newer tool.
    mockFetch({ stop_reason: "end_turn", content: [] });
    await researchAnthropic({ apiKey: "k" }, req);
    expect(JSON.parse((fetch as any).mock.calls[0][1].body).tools[0].type).toBe("web_search_20260209");
  });

  it("collects search results and citations, and continues after pause_turn", async () => {
    const first = [
      { type: "server_tool_use", id: "s1", name: "web_search", input: { query: "Acme" } },
      { type: "web_search_tool_result", tool_use_id: "s1", content: [{ type: "web_search_result", url: "https://acme.in/", title: "Acme" }] },
    ];
    const fn = mockFetch(
      { stop_reason: "pause_turn", content: first },
      {
        stop_reason: "end_turn",
        content: [
          { type: "web_search_tool_result", tool_use_id: "s2", content: { type: "web_search_tool_result_error", error_code: "max_uses_exceeded" } },
          { type: "text", text: "Done ", citations: [{ type: "web_search_result_location", url: "https://news.in/a", title: "News" }] },
          { type: "text", text: "```json\n{}\n```" },
        ],
      }
    );
    const out = await researchAnthropic({ apiKey: "k" }, req);
    expect(out.text).toBe("Done ```json\n{}\n```");
    expect(out.sources).toEqual([
      { url: "https://acme.in/", title: "Acme" },
      { url: "https://news.in/a", title: "News" },
    ]);
    const second = JSON.parse(fn.mock.calls[1][1].body);
    expect(second.messages).toEqual([{ role: "user", content: "research Acme" }, { role: "assistant", content: first }]);
  });

  it("throws on a refusal", async () => {
    mockFetch({ stop_reason: "refusal", content: [] });
    await expect(researchAnthropic({ apiKey: "k" }, req)).rejects.toThrow(/declined/);
  });

  it("reports an HTTP error with its status", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response("bad key", { status: 401 })));
    await expect(researchAnthropic({ apiKey: "k" }, req)).rejects.toThrow("(401)");
  });
});

describe("other providers", () => {
  it("OpenAI: output_text and url_citation annotations", async () => {
    mockFetch({
      output: [
        { type: "web_search_call", action: { sources: [{ url: "https://a.in" }] } },
        { type: "message", content: [{ type: "output_text", text: "hi", annotations: [{ type: "url_citation", url: "https://b.in", title: "B" }] }] },
      ],
    });
    const out = await researchOpenAi({ apiKey: "k" }, req);
    expect(out.text).toBe("hi");
    expect(out.sources.map((s) => s.url)).toEqual(["https://a.in", "https://b.in"]);
  });

  it("Gemini: grounding chunks", async () => {
    mockFetch({ candidates: [{ content: { parts: [{ text: "a" }, { text: "b" }] }, groundingMetadata: { groundingChunks: [{ web: { uri: "https://r/1", title: "justdial.com" } }] } }] });
    const out = await researchGemini({ apiKey: "k" }, req);
    expect(out).toMatchObject({ text: "ab", sources: [{ url: "https://r/1", title: "justdial.com" }] });
  });

  it("OpenRouter: web plugin annotations", async () => {
    const fn = mockFetch({ choices: [{ message: { content: "x", annotations: [{ type: "url_citation", url_citation: { url: "https://c.in", title: "C" } }] } }] });
    const out = await researchOpenRouter({ apiKey: "k" }, req);
    expect(out.sources).toEqual([{ url: "https://c.in", title: "C" }]);
    expect(JSON.parse(fn.mock.calls[0][1].body).plugins[0].id).toBe("web");
  });
});
