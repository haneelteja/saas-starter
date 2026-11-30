import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/supabase/client", () => ({ createClient: () => ({ auth: { getSession: async () => ({ data: { session: { access_token: "tok" } } }) } }) }));
const { ApiError, InvalidResponseError, NetworkError, TimeoutError, errorMessage, rawApiFetch } = await import("./apiClient");

const reply = (status: number, body: string, type = "application/json") => new Response(body, { status, headers: { "content-type": type } });

beforeEach(() => {
  vi.spyOn(console, "error").mockImplementation(() => undefined);
});
afterEach(() => vi.restoreAllMocks());

describe("rawApiFetch failures", () => {
  it("turns an error reply into an ApiError carrying the code and request id", async () => {
    vi.stubGlobal("fetch", async () => reply(403, JSON.stringify({ status: "error", errorCode: "API_FORBIDDEN", requestId: "r9", message: "No." })));
    const err = await rawApiFetch("/v1/x", { method: "PATCH", body: JSON.stringify({ password: "p" }) }).catch((e) => e);
    expect(err).toBeInstanceOf(ApiError);
    expect(err).toMatchObject({ status: 403, errorCode: "API_FORBIDDEN", requestId: "r9", message: "No." });
    // logged once, with the secret redacted
    const record = vi.mocked(console.error).mock.calls[0][1] as { errorCode: string; requestId: string; params: Record<string, unknown> };
    expect(record).toMatchObject({ errorCode: "API_FORBIDDEN", requestId: "r9", params: { password: "[redacted]" } });
  });

  it("reports a network failure", async () => {
    vi.stubGlobal("fetch", async () => {
      throw new TypeError("Failed to fetch");
    });
    const err = await rawApiFetch("/v1/x", {}).catch((e) => e);
    expect(err).toBeInstanceOf(NetworkError);
    expect(vi.mocked(console.error).mock.calls[0][1]).toMatchObject({ errorCode: "CLIENT_NETWORK_FAILURE" });
  });

  it("reports a timeout", async () => {
    vi.stubGlobal("fetch", async () => {
      throw new DOMException("timed out", "TimeoutError");
    });
    const err = await rawApiFetch("/v1/x", {}).catch((e) => e);
    expect(err).toBeInstanceOf(TimeoutError);
    expect(vi.mocked(console.error).mock.calls[0][1]).toMatchObject({ errorCode: "CLIENT_TIMEOUT" });
  });

  it("passes a deliberate cancel through without logging it", async () => {
    vi.stubGlobal("fetch", async () => {
      throw new DOMException("cancelled", "AbortError");
    });
    const err = await rawApiFetch("/v1/x", {}).catch((e) => e);
    expect(err).toBeInstanceOf(DOMException);
    expect(console.error).not.toHaveBeenCalled();
  });

  it("rejects a success reply that is not JSON", async () => {
    vi.stubGlobal("fetch", async () => reply(200, "<html>maintenance</html>", "text/html"));
    const err = await rawApiFetch("/v1/x", {}).catch((e) => e);
    expect(err).toBeInstanceOf(InvalidResponseError);
    expect(vi.mocked(console.error).mock.calls[0][1]).toMatchObject({ errorCode: "CLIENT_INVALID_RESPONSE", metadata: { preview: "<html>maintenance</html>" } });
  });

  it("returns the data of a good reply, and nothing for a 204", async () => {
    vi.stubGlobal("fetch", async () => reply(200, JSON.stringify({ ok: 1 })));
    expect(await rawApiFetch("/v1/x", {})).toEqual({ ok: 1 });
    vi.stubGlobal("fetch", async () => new Response(null, { status: 204 }));
    expect(await rawApiFetch("/v1/x", {})).toBeUndefined();
  });
});

describe("errorMessage (what a person reads)", () => {
  it("is plain words for each kind of failure, never a code or endpoint", () => {
    expect(errorMessage(new ApiError(401, {}))).toMatch(/sign in again/);
    expect(errorMessage(new ApiError(403, {}))).toMatch(/permission/);
    expect(errorMessage(new ApiError(429, {}))).toMatch(/Too many/);
    expect(errorMessage(new ApiError(500, { message: "relation \"x\" does not exist" }))).toBe("Something went wrong on our side. Please try again.");
    expect(errorMessage(new ApiError(409, { message: "That email is already invited." }))).toBe("That email is already invited.");
    expect(errorMessage(new NetworkError("Unable to reach the server. Check your connection and try again."))).toMatch(/Unable to reach/);
    expect(errorMessage(new TypeError("x is undefined"))).toBe("Something went wrong. Please try again.");
  });
});
