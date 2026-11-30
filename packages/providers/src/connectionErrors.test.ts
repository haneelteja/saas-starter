import { describe, expect, it } from "vitest";
import { isPermanentAuthFailure, isRefreshFailurePermanent, isTransientFailure } from "./connectionErrors";

describe("isPermanentAuthFailure", () => {
  it.each([
    "Google OAuth error: invalid_grant Token has been expired or revoked.",
    "Token refresh failed: invalid_client",
    "AADSTS70008: The provided authorization code or refresh token has expired due to inactivity.",
    "AADSTS700082: The refresh token has expired due to inactivity.",
    "Access revoked by the user",
  ])("%s", (m) => expect(isPermanentAuthFailure(m)).toBe(true));

  it.each(["Google OAuth request failed: fetch failed", "Resend responded 503", "Meta Graph API responded 429", "", null, undefined])(
    "isn't one: %s",
    (m) => expect(isPermanentAuthFailure(m)).toBe(false)
  );
});

describe("isTransientFailure", () => {
  it.each([
    "fetch failed",
    "connect ETIMEDOUT 142.250.0.1:443",
    "getaddrinfo ENOTFOUND oauth2.googleapis.com",
    "Request timed out after 10s",
    "Resend responded 503",
    "Meta Graph API responded 429",
    "Too many requests, slow down",
    "socket hang up",
  ])("%s", (m) => expect(isTransientFailure(m)).toBe(true));

  it.each(["Resend responded 401", "Meta Graph API responded 400", "Twilio responded 403", "apiKey is required"])("isn't one: %s", (m) =>
    expect(isTransientFailure(m)).toBe(false)
  );

  it("a permanent failure is never called transient, even if it also says 'try again'", () => {
    expect(isTransientFailure("invalid_grant: token revoked, please try again later (503)")).toBe(false);
  });
});

describe("mail servers", () => {
  it("an SMTP/IMAP server we couldn't reach is temporary, not a changed password", () => {
    expect(isTransientFailure("Couldn't connect to the SMTP server. Check the host, port and security setting.")).toBe(true);
    expect(isTransientFailure("IMAP connection failed.")).toBe(true);
    expect(isTransientFailure("SMTP authentication failed. Check the username and password.")).toBe(false);
  });
});

describe("a status number only counts where providers put one", () => {
  it("doesn't read 500 out of an unrelated number or a response body", () => {
    expect(isTransientFailure("Resend responded 401")).toBe(false);
    expect(isTransientFailure("360Messenger send failed (400): account 5003 not found, balance 500")).toBe(false);
    expect(isTransientFailure("Twilio responded 401 for account AC9500abc")).toBe(false);
  });
  it("still reads one where it belongs", () => {
    expect(isTransientFailure("360Messenger send failed (503): upstream")).toBe(true);
    expect(isTransientFailure("Microsoft OAuth error: 503")).toBe(true);
  });
});

describe("isRefreshFailurePermanent", () => {
  it.each([
    "Google OAuth error: invalid_grant Token has been expired or revoked.",
    "Microsoft OAuth error: interaction_required AADSTS50076: multi-factor authentication is required",
    "Microsoft OAuth error: invalid_request AADSTS50034: The user account does not exist in the directory",
    "Google OAuth error: access_denied",
    "Google OAuth error: 400",
    "Microsoft OAuth error: consent_required AADSTS65001",
  ])("%s: the account must be reconnected", (m) => expect(isRefreshFailurePermanent(m)).toBe(true));

  it.each([
    "fetch failed",
    "Google OAuth error: 503",
    "Google OAuth error: temporarily_unavailable",
    "Microsoft OAuth error: server_error",
    "connect ETIMEDOUT 142.250.0.1:443",
  ])("%s: temporary, leave the account alone", (m) => expect(isRefreshFailurePermanent(m)).toBe(false));
});
