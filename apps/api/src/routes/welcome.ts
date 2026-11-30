import type { FastifyPluginAsync } from "fastify";
import { createAdminClient } from "@app/db";
import { sendWelcomeEmail } from "../platformEmail.js";

/**
 * POST /me/welcome: the dashboard calls this once per browser session after
 * sign-in. The first call for a user claims their welcome_emails row
 * (migration 0073) and sends the welcome email; every later call is a no-op.
 * Works the same for magic link, Google, code and password sign-ins.
 */
export const welcomeRoutes: FastifyPluginAsync = async (app) => {
  app.post("/me/welcome", async (req) => {
    if (!req.userId || !req.userEmail) return { sent: false };
    // welcome_emails is service-role only and not in the generated types.
    const admin = createAdminClient() as any;

    // Insert-if-absent: only the request that actually creates the row sends.
    const { data: claimed, error } = await admin
      .from("welcome_emails")
      .upsert({ user_id: req.userId }, { onConflict: "user_id", ignoreDuplicates: true })
      .select("user_id");
    if (error) {
      req.log.error({ err: error }, "welcome email claim failed");
      return { sent: false };
    }
    if (!claimed?.length) return { sent: false };

    let name: string | null = null;
    try {
      const { data } = await admin.auth.admin.getUserById(req.userId);
      const meta = data?.user?.user_metadata ?? {};
      name = (meta.full_name || meta.name || null) as string | null;
    } catch {
      // A missing name only drops it from the greeting.
    }

    // The button needs an absolute URL; without WEB_PUBLIC_URL use the web
    // app's own origin (the browser sends it on this cross-origin call, and
    // CORS only lets allowed origins through).
    const origin = typeof req.headers.origin === "string" && /^https?:\/\/[^/\s]+$/.test(req.headers.origin) ? req.headers.origin : "";
    const webUrl = (process.env.WEB_PUBLIC_URL || origin).replace(/\/+$/, "");

    try {
      await sendWelcomeEmail({ to: req.userEmail, name, appUrl: `${webUrl}/dashboard` });
      return { sent: true };
    } catch (err) {
      // Release the claim so the next sign-in tries again.
      req.log.error({ err }, "failed to send welcome email");
      await admin.from("welcome_emails").delete().eq("user_id", req.userId);
      return { sent: false };
    }
  });
};
