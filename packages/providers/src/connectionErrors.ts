/**
 * Telling "this account must be reconnected" from "something hiccuped".
 *
 * A connection that's marked as needing a reconnect stops sending, and the
 * organization's owner gets an email. So that must only happen for real
 * credential problems (a revoked Google token, an API key that was deleted),
 * never for a network blip, a timeout, a rate limit, the provider having a
 * bad minute, or a mail server being briefly unreachable.
 *
 * Two questions, answered on the error text the providers return:
 *   - isPermanentAuthFailure: a recognised "the credentials are no good" error.
 *   - isTransientFailure: clearly temporary (network, timeout, rate limit, 5xx,
 *     a mail server we couldn't reach).
 * An OAuth refresh failure is decided by isRefreshFailurePermanent: the token
 * endpoint answering with an error code is a definite rejection, so anything
 * that isn't clearly temporary counts.
 */

/** The credentials are no good any more and only the person can fix it. */
const PERMANENT = [
  /invalid[_ ]grant/i,
  /invalid[_ ]client/i,
  /unauthori[sz]ed[_ ]client/i,
  /invalid[_ ]token/i,
  /token has been (?:expired|revoked)/i,
  /\brevoked\b/i,
  /refresh token (?:is )?(?:expired|invalid)/i,
  /interaction[_ ]required/i,
  /consent[_ ]required/i,
  /access[_ ]denied/i,
  /deleted[_ ]client/i,
  /admin[_ ]policy[_ ]enforced/i,
  // Microsoft Entra: expired/invalid grant, MFA or Conditional Access needed,
  // consent, user disabled or not found, app or secret problems.
  /AADSTS(?:70000|70008|700082|50173|50076|50079|50132|50034|50057|53003|65001|700016|7000215|7000222|9002313)\b/i,
];

/** Temporary trouble that says nothing about whether the credentials still work. */
const TRANSIENT = [
  /fetch failed/i,
  /network/i,
  /time(?:d)?[ -]?out/i,
  /\bE(?:TIMEDOUT|CONNRESET|CONNREFUSED|NOTFOUND|AI_AGAIN|PIPE)\b/i,
  /socket hang up/i,
  /\bsocket\b/i,
  /rate[ -]?limit/i,
  /too many requests/i,
  /temporar(?:y|ily)/i,
  /service unavailable/i,
  /server[_ ]error/i,
  // An HTTP status, but only where the providers' messages put one
  // ("X responded 503", "... failed (503): ...", "OAuth error: 503"), so a
  // 500 inside an unrelated number or response body isn't mistaken for one.
  /\b(?:responded|status|error:?|failed \(?)\s*(?:408|425|429|500|502|503|504)\b/i,
  // The SMTP/IMAP testers return these on purpose, with no raw detail (see
  // email/hostGuard.ts). A mail server we couldn't reach is an outage or a
  // blip, not proof the password changed.
  /couldn't connect to the (?:SMTP|IMAP) server/i,
  /(?:SMTP|IMAP) connection failed/i,
];

export function isPermanentAuthFailure(message: string | null | undefined): boolean {
  const m = message ?? "";
  return PERMANENT.some((re) => re.test(m));
}

export function isTransientFailure(message: string | null | undefined): boolean {
  const m = message ?? "";
  // A message can mention both ("invalid_grant ... try again later"): permanent wins.
  if (isPermanentAuthFailure(m)) return false;
  return TRANSIENT.some((re) => re.test(m));
}

/**
 * A failed OAuth token refresh: should the account be marked as needing a
 * reconnect? Yes unless it was clearly a temporary problem. (Listing every
 * code Google and Microsoft can return for "this grant is dead" never ends;
 * the token endpoint rejecting the grant is what matters.)
 */
export function isRefreshFailurePermanent(message: string | null | undefined): boolean {
  return isPermanentAuthFailure(message) || !isTransientFailure(message);
}
