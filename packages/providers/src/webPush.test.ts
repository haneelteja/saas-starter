import { afterEach, describe, expect, it, vi } from "vitest";
import { isAllowedPushEndpoint, sendWebPush, webPushConfigured } from "./webPush";

afterEach(() => vi.unstubAllEnvs());

describe("isAllowedPushEndpoint", () => {
  it("accepts the real push services over https", () => {
    for (const u of [
      "https://fcm.googleapis.com/fcm/send/abc",
      "https://updates.push.services.mozilla.com/wpush/v2/abc",
      "https://web.push.apple.com/abc",
      "https://wns2-par02p.notify.windows.com/?token=abc",
    ]) {
      expect(isAllowedPushEndpoint(u)).toBe(true);
    }
  });

  it("refuses anything else, so the server cannot be pointed at an internal address", () => {
    for (const u of [
      "http://fcm.googleapis.com/x",
      "https://169.254.169.254/latest/meta-data",
      "https://localhost/x",
      "https://evilgoogleapis.com/x",
      "https://storage.googleapis.com/some-bucket/x",
      "https://firebasestorage.googleapis.com/x",
      "https://fcm.googleapis.com.evil.com/x",
      "https://user:pw@fcm.googleapis.com/x",
      "https://fcm.googleapis.com:8443/x",
      "not a url",
    ]) {
      expect(isAllowedPushEndpoint(u)).toBe(false);
    }
  });
});

describe("sendWebPush", () => {
  const sub = { endpoint: "https://fcm.googleapis.com/fcm/send/abc", p256dh: "p", auth: "a" };

  it("says so when the keys are not set, without trying to send", async () => {
    vi.stubEnv("VAPID_PUBLIC_KEY", "");
    vi.stubEnv("VAPID_PRIVATE_KEY", "");
    expect(webPushConfigured()).toBe(false);
    expect(await sendWebPush(sub, { title: "t", body: "b" })).toMatchObject({ ok: false, gone: false });
  });

  it("treats a disallowed address as gone", async () => {
    vi.stubEnv("VAPID_PUBLIC_KEY", "k");
    vi.stubEnv("VAPID_PRIVATE_KEY", "k");
    expect(await sendWebPush({ ...sub, endpoint: "https://internal.example/x" }, { title: "t", body: "b" })).toMatchObject({ ok: false, gone: true });
  });
});

describe("web-push package", () => {
  it("exposes the named export this code imports (version 4 is ES-module only and has no default export)", async () => {
    const mod = await import("web-push");
    expect(typeof mod.sendNotification).toBe("function");
    expect((mod as { default?: unknown }).default).toBeUndefined();
  });
});
