import { getEmailSender } from "@app/providers";
import { appName, appTagline } from "./appInfo.js";
import { createAdminClient, fillPlaceholders, getEmailOverride, getPlatformEmailSettings } from "@app/db";

const ROLE_LABEL: Record<string, string> = {
  admin: "Admin",
  viewer: "Viewer",
  project_viewer: "Project viewer",
};

const ROLE_BLURB: Record<string, string> = {
  admin: "Full access — manage connections, invite others, and edit everything in this organization.",
  viewer: "Can view everything in this organization, read-only.",
  project_viewer: "Can view the specific projects they're given access to, read-only.",
};

/**
 * The platform's own transactional email — distinct from every per-project
 * provider_connections row (Resend/SMTP/etc.), which send to *leads*, not
 * teammates. Needs its own credential since no org has a platform-wide one.
 */
export interface PlatformEmailAttachment {
  filename: string;
  /** Base64-encoded — matches @app/providers' EmailAttachment shape. */
  content: string;
  contentType: string;
}

/** What a platform admin changed in the platform console for one email, or nothing (the built-in wording) if unset or unreadable. */
async function wording(key: "invite" | "welcome"): Promise<{ subject: string; body: string | null } | null> {
  try {
    return await getEmailOverride(createAdminClient(), key);
  } catch {
    return null;
  }
}

async function platformSender() {
  const apiKey = process.env.PLATFORM_RESEND_API_KEY;
  let from = process.env.PLATFORM_EMAIL_FROM;
  if (!apiKey || !from) return null;
  // The address is fixed (set with the deployment); only the name beside it is chosen in the platform console.
  if (!from.includes("<")) {
    try {
      const name = (await getPlatformEmailSettings(createAdminClient())).fromName.trim().replace(/[<>"\r\n]/g, "");
      if (name) from = `${name} <${from}>`;
    } catch {
      /* the plain address works */
    }
  }
  const sender = getEmailSender("resend");
  if (!sender) return null;
  return {
    send: (to: string, subject: string, html: string, text: string, attachments?: PlatformEmailAttachment[]) =>
      sender({ apiKey }, { from, to, subject, html, text, attachments }),
  };
}

/** Shared by anything sending through the platform's own transactional
 * email rather than a project's connected provider — reports (see
 * routes/reportConfigs.ts) alongside invites. */
export async function sendPlatformEmail(opts: {
  to: string;
  subject: string;
  html: string;
  text: string;
  attachments?: PlatformEmailAttachment[];
}): Promise<void> {
  const sender = await platformSender();
  if (!sender) throw new Error("Platform email isn't configured (PLATFORM_RESEND_API_KEY/PLATFORM_EMAIL_FROM)");
  await sender.send(opts.to, opts.subject, opts.html, opts.text, opts.attachments);
}

export async function sendInviteEmail(opts: {
  to: string;
  orgName: string;
  inviterEmail: string;
  role: string;
  acceptUrl: string;
}): Promise<void> {
  const sender = await platformSender();
  if (!sender) throw new Error("Platform email isn't configured (PLATFORM_RESEND_API_KEY/PLATFORM_EMAIL_FROM)");

  const roleLabel = ROLE_LABEL[opts.role] ?? opts.role;
  const roleBlurb = ROLE_BLURB[opts.role] ?? "";
  const custom = await wording("invite");
  const vars = { org: opts.orgName, inviter: opts.inviterEmail, role: roleLabel };
  const subject = custom ? fillPlaceholders(custom.subject, vars) : `${opts.inviterEmail} invited you to join ${opts.orgName} on ${appName()}`;
  const introHtml = custom?.body ? escapeHtml(fillPlaceholders(custom.body, vars)) : `<strong>${escapeHtml(opts.inviterEmail)}</strong> has invited you to join their organization on ${appName()}.`;
  const introText = custom?.body ? fillPlaceholders(custom.body, vars) : `${opts.inviterEmail} invited you to join ${opts.orgName} on ${appName()} as ${roleLabel}.`;

  const html = `<!doctype html>
<html>
  <body style="margin:0;padding:0;background:#F3F5F8;font-family:'Segoe UI',Manrope,Arial,sans-serif;">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#F3F5F8;padding:40px 16px;">
      <tr>
        <td align="center">
          <table role="presentation" width="100%" style="max-width:520px;background:#FFFFFF;border-radius:16px;overflow:hidden;box-shadow:0 1px 3px rgba(23,32,51,0.08);">
            <tr>
              <td style="background:#172033;padding:28px 36px;">
                <span style="color:#FFFFFF;font-size:20px;font-weight:700;letter-spacing:-0.01em;">${escapeHtml(appName())}</span>
                ${appTagline() ? `<div style="color:#8C96AB;font-size:12px;margin-top:2px;">${escapeHtml(appTagline())}</div>` : ""}
              </td>
            </tr>
            <tr>
              <td style="padding:36px 36px 8px;">
                <h1 style="margin:0 0 16px;font-size:22px;line-height:1.3;color:#172033;">You're invited to <span style="color:#4C5BD4;">${escapeHtml(opts.orgName)}</span></h1>
                <p style="margin:0 0 20px;font-size:15px;line-height:1.6;color:#4A5468;">
                  ${introHtml}
                </p>
                <table role="presentation" width="100%" style="background:#F3F5F8;border-radius:10px;margin:0 0 24px;">
                  <tr>
                    <td style="padding:16px 18px;">
                      <div style="font-size:11px;font-weight:700;text-transform:uppercase;letter-spacing:0.04em;color:#7A8396;margin-bottom:4px;">Your role</div>
                      <div style="font-size:16px;font-weight:700;color:#172033;">${escapeHtml(roleLabel)}</div>
                      <div style="font-size:13px;color:#4A5468;margin-top:2px;">${escapeHtml(roleBlurb)}</div>
                    </td>
                  </tr>
                </table>
                <table role="presentation" cellpadding="0" cellspacing="0" style="margin:0 0 28px;">
                  <tr>
                    <td style="border-radius:999px;background:#4C5BD4;">
                      <a href="${opts.acceptUrl}" style="display:inline-block;padding:13px 30px;font-size:15px;font-weight:700;color:#FFFFFF;text-decoration:none;border-radius:999px;">Accept invite</a>
                    </td>
                  </tr>
                </table>
                <p style="margin:0 0 4px;font-size:13px;color:#7A8396;">Or paste this link into your browser:</p>
                <p style="margin:0 0 24px;font-size:12px;color:#8C96AB;word-break:break-all;">${opts.acceptUrl}</p>
                <p style="margin:0;font-size:12px;color:#8C96AB;">This invite expires in 7 days. If you weren't expecting this, you can safely ignore this email.</p>
              </td>
            </tr>
            <tr>
              <td style="padding:20px 36px 28px;border-top:1px solid #E6E3F0;">
                <p style="margin:0;font-size:12px;color:#8C96AB;">Sent by ${escapeHtml(appName())} on behalf of ${escapeHtml(opts.orgName)}.</p>
              </td>
            </tr>
          </table>
        </td>
      </tr>
    </table>
  </body>
</html>`;

  const text = `${introText}\n\nAccept the invite: ${opts.acceptUrl}\n\nThis invite expires in 7 days.`;

  await sender.send(opts.to, subject, html, text);
}

/** One-time welcome email after a user's first sign-in (routes/welcome.ts). */
export async function sendWelcomeEmail(opts: { to: string; name: string | null; appUrl: string }): Promise<void> {
  const sender = await platformSender();
  if (!sender) throw new Error("Platform email isn't configured (PLATFORM_RESEND_API_KEY/PLATFORM_EMAIL_FROM)");

  const first = opts.name?.trim().split(/\s+/)[0] || null;
  const custom = await wording("welcome");
  const subject = custom ? fillPlaceholders(custom.subject, { name: first ?? "" }).replace(/\s+,/g, ",").trim() : first ? `Welcome to ${appName()}, ${first}` : `Welcome to ${appName()}`;
  const welcomeIntro = custom?.body ? fillPlaceholders(custom.body, { name: first ?? "" }) : `Your account is ready. Sign in to ${appName()} to get started.`;
  const url = escapeHtml(opts.appUrl);
  const font = "font-family:Arial,Helvetica,sans-serif";
  // Edit these to match your product's first steps.
  const steps: [string, string][] = [
    ["Create a project", "A project is a workspace for one brand or team."],
    ["Connect your integrations", "Add your AI provider keys under Organization."],
    ["Invite your team", "Add teammates and choose what each of them can do."],
  ];
  const stepRows = steps
    .map(
      ([title, body], i) => `
              <tr>
                <td valign="top" width="34" style="padding:0 0 16px">
                  <div style="width:24px;height:24px;border-radius:12px;background:#f1f5f9;border:1px solid #e2e8f0;${font};font-size:12px;font-weight:bold;line-height:24px;text-align:center;color:#0f172a">${i + 1}</div>
                </td>
                <td valign="top" style="padding:2px 0 16px;${font};font-size:14px;line-height:1.55;color:#475569">
                  <strong style="color:#0f172a">${title}</strong><br>${body}
                </td>
              </tr>`
    )
    .join("");

  const html = `<!DOCTYPE html>
<html lang="en">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="color-scheme" content="light"><title>Welcome to ${escapeHtml(appName())}</title></head>
<body style="margin:0;padding:0;background:#f1f5f9;-webkit-text-size-adjust:100%">
  <div style="display:none;max-height:0;overflow:hidden;opacity:0;color:transparent">Your account is ready. Here&#39;s how to get started.</div>
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:#f1f5f9">
    <tr><td align="center" style="padding:32px 16px">
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:560px">
        <tr><td style="padding:0 4px 16px;${font};font-size:18px;font-weight:bold;color:#0f172a"><span style="color:#8b7cff">&#9679;</span><span style="color:#3ccb9a">&#9679;</span>&nbsp;${escapeHtml(appName())}</td></tr>
        <tr><td style="background:#ffffff;border:1px solid #e2e8f0;border-radius:12px;overflow:hidden">
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr>
            <td width="50%" height="4" style="background:#8b7cff;font-size:0;line-height:0">&nbsp;</td>
            <td width="50%" height="4" style="background:#3ccb9a;font-size:0;line-height:0">&nbsp;</td>
          </tr></table>
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr><td style="padding:32px 36px 36px">
            <h1 style="margin:0 0 12px;${font};font-size:22px;line-height:1.3;color:#0f172a">${escapeHtml(subject)}</h1>
            <p style="margin:0 0 24px;${font};font-size:15px;line-height:1.6;color:#475569">${escapeHtml(welcomeIntro)}</p>
            <p style="margin:0 0 14px;${font};font-size:12px;font-weight:bold;letter-spacing:0.06em;text-transform:uppercase;color:#94a3b8">Get started in three steps</p>
            <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">${stepRows}
            </table>
            <table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:12px 0 0"><tr>
              <td bgcolor="#0f172a" style="border-radius:8px"><a href="${url}" target="_blank" style="display:inline-block;padding:13px 26px;${font};font-size:15px;font-weight:bold;line-height:1;color:#ffffff;text-decoration:none;border-radius:8px">Open ${escapeHtml(appName())}</a></td>
            </tr></table>
          </td></tr></table>
        </td></tr>
        <tr><td style="padding:20px 8px 0;${font};font-size:12px;line-height:1.6;color:#94a3b8;text-align:center">
          You&#39;re getting this because you just created a ${escapeHtml(appName())} account with ${escapeHtml(opts.to)}.${appTagline() ? `<br>${escapeHtml(appName())} &middot; ${escapeHtml(appTagline())}` : ""}
        </td></tr>
      </table>
    </td></tr>
  </table>
</body>
</html>`;

  const text = `${subject}

${welcomeIntro}
Get started in three steps:
${steps.map(([t, b], i) => `${i + 1}. ${t}: ${b}`).join("\n")}

Open ${appName()}: ${opts.appUrl}`;

  await sender.send(opts.to, subject, html, text);
}

function escapeHtml(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}
