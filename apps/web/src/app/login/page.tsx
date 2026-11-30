"use client";
import { useEffect, useState } from "react";
import { safeNextPath } from "@app/core";
import type { EmailOtpType } from "@supabase/supabase-js";
import { createClient } from "@/lib/supabase/client";
import { LogoMark } from "@/components/LogoMark";
import { APP_NAME, APP_TAGLINE } from "@/lib/appInfo";

type Step = "email" | "sent" | "otp" | "completing" | "forgot" | "reset_sent";

// The server-side /auth/callback route already reads/forwards `?next=`
// correctly (it was already built, just never fed a value) — this page
// never used it at all, always hardcoding "/dashboard". Only a same-origin
// relative path is accepted (must start with "/", not "//") so this can
// never become an open redirect via a crafted `?next=` value.
// Shared with app/auth/callback/route.ts (packages/core safeRedirect.ts).
const safeNext = (raw: string | null) => safeNextPath(raw);

export default function LoginPage() {
  const supabase = createClient();
  const [step, setStep] = useState<Step>("email");
  const [next, setNext] = useState("/dashboard");
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Email and password is the default way in. An account gets a password once its owner sets one (the "Set a
  // password" prompt after a first sign-in by link); anyone without one, or who forgot theirs, chooses
  // "Continue with a magic link" below, which also creates the account the first time.
  const [usePassword, setUsePassword] = useState(true);
  const [password, setPassword] = useState("");

  async function signInWithPassword() {
    setBusy(true);
    setError(null);
    const { error } = await supabase.auth.signInWithPassword({ email, password });
    setBusy(false);
    if (error) return setError(error.message);
    window.location.href = next;
  }

  // Supabase's Site URL / Redirect URL allow-list controls where the email link
  // actually lands — until those are configured in the dashboard it may land
  // here on /login (with ?code=... or ?token_hash=...&type=...) instead of
  // /auth/callback. Handle both so sign-in completes either way.
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    setNext(safeNext(params.get("next")));
    if (params.get("error") === "reset_failed") {
      setError("That password reset link has expired, was already used, or was opened in a different browser from the one you asked from. Ask for a new one here, and open it in this browser.");
      setStep("forgot");
    }
    if (params.get("error") === "auth_failed") {
      setError("That sign-in link has expired or was already used. Send yourself a new one below.");
      setUsePassword(false);
    }
    const code = params.get("code");
    const tokenHash = params.get("token_hash");
    const type = params.get("type") as EmailOtpType | null;
    if (!code && !(tokenHash && type)) return;

    setStep("completing");
    (async () => {
      const result = code
        ? await supabase.auth.exchangeCodeForSession(code)
        : await supabase.auth.verifyOtp({ token_hash: tokenHash!, type: type! });
      if (result.error) {
        setError(result.error.message);
        setStep("email");
        return;
      }
      window.location.href = safeNext(params.get("next"));
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function sendCode() {
    setBusy(true);
    setError(null);
    const { error } = await supabase.auth.signInWithOtp({
      email,
      options: { shouldCreateUser: true, emailRedirectTo: `${window.location.origin}/auth/callback?next=${encodeURIComponent(next)}` },
    });
    setBusy(false);
    if (error) return setError(error.message);
    setStep("sent");
  }

  // Sends a "choose a new password" link. The same answer is given whether or not the address has an account,
  // so this can't be used to find out who is registered.
  async function sendResetLink() {
    setBusy(true);
    setError(null);
    const { error } = await supabase.auth.resetPasswordForEmail(email, { redirectTo: `${window.location.origin}/auth/callback?next=${encodeURIComponent("/reset-password")}` });
    setBusy(false);
    if (error) return setError(error.message);
    setStep("reset_sent");
  }

  async function verifyCode() {
    setBusy(true);
    setError(null);
    const { error } = await supabase.auth.verifyOtp({ email, token: code, type: "email" });
    setBusy(false);
    if (error) return setError(error.message);
    window.location.href = next;
  }

  async function signInWithGoogle() {
    setBusy(true);
    setError(null);
    const { error } = await supabase.auth.signInWithOAuth({
      provider: "google",
      options: { redirectTo: `${window.location.origin}/auth/callback?next=${encodeURIComponent(next)}` },
    });
    if (error) {
      setBusy(false);
      setError(error.message);
    }
  }

  if (step === "completing") {
    return (
      <div className="auth-screen">
        <div className="auth-card">
          <h1>Signing you in…</h1>
        </div>
      </div>
    );
  }

  return (
    <div className="auth-screen">
      <div className="auth-card">
        <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 2 }}>
          <span style={{ display: "inline-flex", background: "var(--side, #0F172A)", borderRadius: 10, padding: 6 }}>
            <LogoMark size={22} />
          </span>
          <h1 style={{ margin: 0 }}>{APP_NAME}</h1>
        </div>
        <p className="sub">{APP_TAGLINE}</p>

        <button className="btn" style={{ width: "100%", justifyContent: "center", gap: 10 }} onClick={signInWithGoogle} disabled={busy}>
          <GoogleLogo />
          Continue with Google
        </button>
        <div className="divider">or</div>

        {step === "email" ? (
          <>
            <div className="field">
              <label htmlFor="email">Email</label>
              <input
                id="email"
                type="email"
                autoComplete="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@company.com"
                onKeyDown={(e) => e.key === "Enter" && email && !usePassword && sendCode()}
              />
            </div>
            {usePassword && (
              <div className="field">
                <label htmlFor="password">Password</label>
                <input
                  id="password"
                  type="password"
                  autoComplete="current-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••"
                  onKeyDown={(e) => e.key === "Enter" && email && password && signInWithPassword()}
                />
              </div>
            )}
            {usePassword && (
              <div style={{ textAlign: "right", marginTop: -4, marginBottom: 10 }}>
                <button
                  type="button"
                  className="small"
                  style={{ background: "none", border: 0, padding: 0, cursor: "pointer", color: "var(--brand-ink, var(--brand))", textDecoration: "underline" }}
                  onClick={() => {
                    setStep("forgot");
                    setError(null);
                  }}
                >
                  Forgot password?
                </button>
              </div>
            )}
            <button
              className="btn primary"
              style={{ width: "100%", justifyContent: "center" }}
              onClick={usePassword ? signInWithPassword : sendCode}
              disabled={busy || !email || (usePassword && !password)}
            >
              {usePassword ? "Sign in" : "Send sign-in link"}
            </button>
            <button
              className="btn"
              style={{ width: "100%", justifyContent: "center", marginTop: 8 }}
              onClick={() => {
                setUsePassword((v) => !v);
                setError(null);
              }}
              disabled={busy}
            >
              {usePassword ? "Continue with a magic link" : "Sign in with password instead"}
            </button>
            {usePassword && (
              <p className="hint" style={{ marginTop: 8, textAlign: "center" }}>
                No password yet, or forgot it? A magic link signs you in by email.
              </p>
            )}
          </>
        ) : step === "forgot" ? (
          <>
            <p className="hint" style={{ marginBottom: 10 }}>
              Enter your email and we&apos;ll send you a link to choose a new password.
            </p>
            <div className="field">
              <label htmlFor="reset-email">Email</label>
              <input
                id="reset-email"
                type="email"
                autoComplete="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@company.com"
                onKeyDown={(e) => e.key === "Enter" && email && !busy && sendResetLink()}
              />
            </div>
            <button className="btn primary" style={{ width: "100%", justifyContent: "center" }} onClick={sendResetLink} disabled={busy || !email}>
              {busy ? "Sending…" : "Send reset link"}
            </button>
            <button
              className="btn small"
              style={{ marginTop: 8 }}
              onClick={() => {
                setStep("email");
                setError(null);
              }}
            >
              Back to sign in
            </button>
          </>
        ) : step === "reset_sent" ? (
          <>
            <p className="hint" style={{ marginBottom: 10 }}>
              If there&apos;s an account for <b>{email}</b>, we&apos;ve sent a link to choose a new password. Open it on this device. It works once and expires after a short while.
            </p>
            <button
              className="btn small"
              onClick={() => {
                setStep("email");
                setError(null);
              }}
            >
              Back to sign in
            </button>
          </>
        ) : step === "sent" ? (
          <>
            <p className="hint" style={{ marginBottom: 10 }}>
              We sent a sign-in link to <b>{email}</b>. Open it on this device to finish signing in.
            </p>
            <button className="btn small" onClick={() => setStep("otp")}>
              I have a code instead
            </button>
          </>
        ) : (
          <>
            <p className="hint" style={{ marginBottom: 10 }}>
              Enter the 6-digit code sent to {email}, if your project&apos;s email template includes one.
            </p>
            <div className="field">
              <label htmlFor="code">Code</label>
              <input id="code" value={code} onChange={(e) => setCode(e.target.value)} placeholder="123456" />
            </div>
            <button className="btn primary" style={{ width: "100%", justifyContent: "center" }} onClick={verifyCode} disabled={busy || code.length < 6}>
              Verify &amp; sign in
            </button>
          </>
        )}
        {error && (
          <p className="small" style={{ color: "var(--bad-ink)", marginTop: 12 }}>
            {error}
          </p>
        )}
        <p className="hint" style={{ marginTop: 18, textAlign: "center" }}>
          By continuing you agree to the <a href="/terms" style={{ textDecoration: "underline" }}>Terms of service</a> and{" "}
          <a href="/privacy" style={{ textDecoration: "underline" }}>Privacy policy</a>.
        </p>
      </div>
    </div>
  );
}

/** Google's multicolour "G", drawn inline so the button needs no image file. */
function GoogleLogo() {
  return (
    <svg width="18" height="18" viewBox="0 0 48 48" aria-hidden="true" focusable="false">
      <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z" />
      <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z" />
      <path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z" />
      <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z" />
    </svg>
  );
}
