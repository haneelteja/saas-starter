import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/apiClient", () => ({ apiFetch: async () => undefined }));
const { urlBase64ToBytes, pushSupported } = await import("./pushClient");

describe("urlBase64ToBytes", () => {
  it("reads the URL-safe base64 a VAPID public key comes in", () => {
    // "hello?>" encodes to "aGVsbG8_Pg" (URL-safe, unpadded); the standard form has + and / instead of - and _.
    expect(Array.from(urlBase64ToBytes("aGVsbG8_Pg"))).toEqual(Array.from(new TextEncoder().encode("hello?>")));
    expect(Array.from(urlBase64ToBytes("-_8"))).toEqual([251, 255]);
  });

  it("copes with padding that was left off", () => {
    expect(urlBase64ToBytes("YQ").length).toBe(1);
    expect(urlBase64ToBytes("YWI").length).toBe(2);
  });
});

describe("pushSupported", () => {
  it("is false where there is no browser", () => {
    expect(pushSupported()).toBe(false);
  });
});
