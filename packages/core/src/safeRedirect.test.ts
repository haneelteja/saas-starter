import { describe, expect, it } from "vitest";
import { safeNextPath, sameOriginRedirect } from "./safeRedirect";

describe("safeNextPath", () => {
  it.each(["/dashboard", "/contacts?view=invalid", "/sequence#step-2", "/a/b/c"])("keeps same-origin path %s", (p) => {
    expect(safeNextPath(p)).toBe(p);
  });

  it.each([
    null,
    "",
    "dashboard",
    "https://evil.example/x",
    "//evil.example",
    "///evil.example",
    "/\\evil.example",
    "\\\\evil.example",
    "/\tevil",
    "/\n/evil.example",
    "javascript:alert(1)",
  ])("falls back for %j", (p) => {
    expect(safeNextPath(p as string | null)).toBe("/dashboard");
  });
});

describe("sameOriginRedirect", () => {
  const origin = "https://app.example.com";
  it("builds an absolute URL on the same origin", () => {
    expect(sameOriginRedirect(origin, "/contacts")).toBe("https://app.example.com/contacts");
  });
  it("never leaves the origin", () => {
    expect(sameOriginRedirect(origin, "//evil.example/x")).toBe("https://app.example.com/dashboard");
    expect(sameOriginRedirect(origin, "/\\evil.example")).toBe("https://app.example.com/dashboard");
  });
});
