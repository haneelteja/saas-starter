import { createHash, timingSafeEqual } from "node:crypto";

/**
 * Easebuzz hosted checkout. The customer is sent to Easebuzz's own payment
 * page (no card details ever touch this app), and Easebuzz posts the result
 * back to us signed with a hash that only someone holding the merchant salt
 * can produce. We trust a result only after checking that hash.
 *
 * Hash formats, from Easebuzz's own PHP integration kit:
 *   request:  key|txnid|amount|productinfo|firstname|email|udf1..udf10|salt
 *   response: salt|status|udf10..udf1|email|firstname|productinfo|amount|txnid|key
 * (SHA-512, lowercase hex, every empty field still keeps its "|".)
 */

export type EasebuzzEnv = "test" | "prod";

const PAY_BASE: Record<EasebuzzEnv, string> = { test: "https://testpay.easebuzz.in", prod: "https://pay.easebuzz.in" };

const sha512 = (s: string) => createHash("sha512").update(s, "utf8").digest("hex");

/** Easebuzz wants a decimal point in the amount; the same string is hashed and sent. */
export function formatAmount(rupees: number): string {
  return rupees.toFixed(2);
}

export interface PaymentRequest {
  txnid: string;
  /** Already formatted with formatAmount. */
  amount: string;
  productinfo: string;
  firstname: string;
  email: string;
  phone: string;
  surl: string;
  furl: string;
}

export function requestHash(merchantKey: string, salt: string, r: Pick<PaymentRequest, "txnid" | "amount" | "productinfo" | "firstname" | "email">): string {
  const udf = Array(10).fill("");
  return sha512([merchantKey, r.txnid, r.amount, r.productinfo, r.firstname, r.email, ...udf, salt].join("|"));
}

/** The hash Easebuzz should have put on a response, from the fields it posted. */
export function expectedResponseHash(merchantKey: string, salt: string, body: Record<string, string | undefined>): string {
  const udf = ["udf10", "udf9", "udf8", "udf7", "udf6", "udf5", "udf4", "udf3", "udf2", "udf1"].map((k) => body[k] ?? "");
  return sha512([salt, body.status ?? "", ...udf, body.email ?? "", body.firstname ?? "", body.productinfo ?? "", body.amount ?? "", body.txnid ?? "", merchantKey].join("|"));
}

/** True only when the response was signed with our salt and is meant for our merchant key. */
export function verifyResponse(merchantKey: string, salt: string, body: Record<string, string | undefined>): boolean {
  const given = (body.hash ?? "").toLowerCase();
  if (!/^[a-f0-9]{128}$/.test(given)) return false;
  if (body.key !== undefined && body.key !== merchantKey) return false;
  const want = expectedResponseHash(merchantKey, salt, body);
  return timingSafeEqual(Buffer.from(given, "utf8"), Buffer.from(want, "utf8"));
}

/** Easebuzz only accepts plain characters in these fields. */
export const safeProductInfo = (s: string) => s.replace(/[^a-zA-Z0-9\-\s]/g, "").replace(/\s+/g, " ").trim().slice(0, 45) || "Plan";
export const safeFirstName = (s: string) => s.replace(/[^a-zA-Z0-9&'\-._ ()/,@]/g, "").trim().slice(0, 60) || "Customer";

/** A fresh, hard-to-guess transaction id of the shape Easebuzz accepts. */
export function newTxnId(uuid: string): string {
  return `ech${uuid.replace(/-/g, "")}`;
}

export class EasebuzzError extends Error {}

/** Asks Easebuzz for a checkout session and returns the address to send the customer to. */
export async function initiatePayment(merchantKey: string, salt: string, env: EasebuzzEnv, r: PaymentRequest, fetchImpl: typeof fetch = fetch): Promise<string> {
  const form = new URLSearchParams({
    key: merchantKey,
    txnid: r.txnid,
    amount: r.amount,
    productinfo: r.productinfo,
    firstname: r.firstname,
    email: r.email,
    phone: r.phone,
    surl: r.surl,
    furl: r.furl,
    hash: requestHash(merchantKey, salt, r),
  });
  let res: Response;
  try {
    res = await fetchImpl(`${PAY_BASE[env]}/payment/initiateLink`, {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded", accept: "application/json" },
      body: form.toString(),
      signal: AbortSignal.timeout(20_000),
    });
  } catch {
    throw new EasebuzzError("Couldn't reach the payment service. Please try again.");
  }
  const json = (await res.json().catch(() => null)) as { status?: number | string; data?: unknown } | null;
  const access = json?.data;
  if (Number(json?.status) === 1 && typeof access === "string" && /^[A-Za-z0-9]{20,128}$/.test(access)) {
    return `${PAY_BASE[env]}/pay/${access}`;
  }
  // Their reason is shown to the platform admin in logs only: it can name merchant settings.
  const reason = typeof access === "string" ? access : "";
  throw new EasebuzzError(reason ? `The payment service refused the request: ${reason.slice(0, 160)}` : "The payment service refused the request.");
}
