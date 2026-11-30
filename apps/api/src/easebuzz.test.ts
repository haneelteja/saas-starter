import { createHash } from "node:crypto";
import { describe, expect, it, vi } from "vitest";
import { EasebuzzError, expectedResponseHash, formatAmount, initiatePayment, newTxnId, requestHash, safeFirstName, safeProductInfo, verifyResponse } from "./easebuzz.js";

const sha = (s: string) => createHash("sha512").update(s).digest("hex");
const KEY = "MERCHANTKEY";
const SALT = "MERCHANTSALT";

describe("the request signature", () => {
  it("is key|txnid|amount|productinfo|firstname|email, ten empty udf slots, then the salt", () => {
    const got = requestHash(KEY, SALT, { txnid: "tx1", amount: "2500.00", productinfo: "Acme Basic plan", firstname: "Asha", email: "a@b.co" });
    expect(got).toBe(sha(`${KEY}|tx1|2500.00|Acme Basic plan|Asha|a@b.co${"|".repeat(11)}${SALT}`));
  });
});

describe("checking what Easebuzz sends back", () => {
  const signed = (over: Record<string, string> = {}) => {
    const body: Record<string, string> = { status: "success", txnid: "tx1", amount: "2500.00", productinfo: "Acme Basic plan", firstname: "Asha", email: "a@b.co", key: KEY, easepayid: "E1", ...over };
    // salt|status|udf10..udf1|email|firstname|productinfo|amount|txnid|key
    const hash = sha(`${SALT}|${body.status}${"|".repeat(11)}${body.email}|${body.firstname}|${body.productinfo}|${body.amount}|${body.txnid}|${body.key}`);
    return { ...body, hash };
  };

  it("accepts a result signed with our salt", () => {
    expect(verifyResponse(KEY, SALT, signed())).toBe(true);
    expect(expectedResponseHash(KEY, SALT, signed())).toBe(signed().hash);
  });

  it("refuses a result whose amount, status or transaction was changed", () => {
    for (const change of [{ amount: "1.00" }, { status: "failure" }, { txnid: "tx2" }, { email: "x@y.co" }]) {
      const ok = signed();
      expect(verifyResponse(KEY, SALT, { ...ok, ...change })).toBe(false);
    }
  });

  it("refuses a result signed with another salt, or for another merchant, or with no signature", () => {
    expect(verifyResponse(KEY, "OTHERSALT", signed())).toBe(false);
    expect(verifyResponse(KEY, SALT, signed({ key: "SOMEONEELSE" }))).toBe(false);
    expect(verifyResponse(KEY, SALT, { ...signed(), hash: undefined })).toBe(false);
    expect(verifyResponse(KEY, SALT, { ...signed(), hash: "abc" })).toBe(false);
  });
});

describe("starting a payment", () => {
  const req = { txnid: "tx1", amount: "2500.00", productinfo: "Acme Basic plan", firstname: "Asha", email: "a@b.co", phone: "9876543210", surl: "https://api/x", furl: "https://api/x" };

  it("sends a signed form and returns the checkout address", async () => {
    const fetchImpl = vi.fn(async () => new Response(JSON.stringify({ status: 1, data: "a".repeat(64) }), { status: 200 }));
    const url = await initiatePayment(KEY, SALT, "test", req, fetchImpl as never);
    expect(url).toBe(`https://testpay.easebuzz.in/pay/${"a".repeat(64)}`);
    const [target, init] = fetchImpl.mock.calls[0] as unknown as [string, { body: string }];
    expect(target).toBe("https://testpay.easebuzz.in/payment/initiateLink");
    const sent = new URLSearchParams(init.body);
    expect(sent.get("key")).toBe(KEY);
    expect(sent.get("amount")).toBe("2500.00");
    expect(sent.get("hash")).toBe(requestHash(KEY, SALT, req));
    expect(init.body).not.toContain(SALT); // the salt is only ever hashed, never sent
  });

  it("uses the live address for the live environment", async () => {
    const fetchImpl = vi.fn(async () => new Response(JSON.stringify({ status: 1, data: "b".repeat(64) }), { status: 200 }));
    expect(await initiatePayment(KEY, SALT, "prod", req, fetchImpl as never)).toBe(`https://pay.easebuzz.in/pay/${"b".repeat(64)}`);
  });

  it("fails clearly when Easebuzz refuses, answers oddly, or can't be reached", async () => {
    await expect(initiatePayment(KEY, SALT, "test", req, (async () => new Response(JSON.stringify({ status: 0, data: "Invalid hash" }))) as never)).rejects.toThrow(/refused/);
    await expect(initiatePayment(KEY, SALT, "test", req, (async () => new Response("<html>oops</html>")) as never)).rejects.toBeInstanceOf(EasebuzzError);
    await expect(initiatePayment(KEY, SALT, "test", req, (async () => Promise.reject(new Error("down"))) as never)).rejects.toThrow(/reach/);
  });
});

describe("what Easebuzz accepts in fields", () => {
  it("formats the amount with a decimal point", () => expect(formatAmount(2500)).toBe("2500.00"));
  it("cleans product and name text", () => {
    expect(safeProductInfo("Acme <Pro> plan!")).toBe("Acme Pro plan");
    expect(safeProductInfo("!!!")).toBe("Plan");
    expect(safeFirstName("ja$ne+test")).toBe("janetest");
  });
  it("makes a transaction id of plain characters, within the length limit", () => {
    const id = newTxnId("123e4567-e89b-12d3-a456-426614174000");
    expect(id).toMatch(/^[a-zA-Z0-9_|\-/]{1,40}$/);
  });
});
