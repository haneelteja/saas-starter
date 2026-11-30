import { NextResponse } from "next/server";
import type { EmailOtpType } from "@supabase/supabase-js";
import { sameOriginRedirect } from "@app/core";
import { createClient } from "@/lib/supabase/server";

export async function GET(request: Request) {
  const { searchParams, origin } = new URL(request.url);
  const code = searchParams.get("code");
  // Supabase's default magic-link email template links here with token_hash+type
  // rather than a PKCE `code` — handle both.
  const tokenHash = searchParams.get("token_hash");
  const type = searchParams.get("type") as EmailOtpType | null;
  // Same rule as the login page: `next` must be a same-origin path, and the
  // final URL is re-checked to still be on this origin (no open redirect).
  const target = sameOriginRedirect(origin, searchParams.get("next"));

  const supabase = createClient();

  if (code) {
    const { error } = await supabase.auth.exchangeCodeForSession(code);
    if (!error) return NextResponse.redirect(target);
  } else if (tokenHash && type) {
    const { error } = await supabase.auth.verifyOtp({ token_hash: tokenHash, type });
    if (!error) return NextResponse.redirect(target);
  }

  // A reset link that can't be used (expired, used already, or opened in a different browser from the one that
  // asked for it) gets its own message, since "send yourself a sign-in link" would be the wrong advice.
  const wasReset = (searchParams.get("next") ?? "").startsWith("/reset-password");
  return NextResponse.redirect(`${origin}/login?error=${wasReset ? "reset_failed" : "auth_failed"}`);
}
