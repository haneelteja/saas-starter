/**
 * The platform's own transactional email (team invites, welcome messages, alerts), sent through Resend.
 * Swap this file for another provider (SES, SendGrid, SMTP) if you prefer; the rest of the app only calls
 * `getEmailSender("resend")` from apps/api/src/platformEmail.ts.
 */
export interface SendResult {
  providerMessageId: string;
}

export interface EmailAttachment {
  filename: string;
  /** Base64-encoded file content. */
  content: string;
  contentType: string;
}

export interface EmailMessage {
  from: string;
  to: string;
  cc?: string;
  subject: string;
  html: string;
  text: string;
  /** e.g. List-Unsubscribe */
  headers?: Record<string, string>;
  /** Where replies should land, if different from `from`. */
  replyTo?: string;
  attachments?: EmailAttachment[];
}

export type EmailSender = (credentials: Record<string, string>, message: EmailMessage) => Promise<SendResult>;

export const sendResend: EmailSender = async (credentials, message) => {
  const apiKey = credentials.apiKey;
  if (!apiKey) throw new Error("apiKey is required");
  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      from: message.from,
      to: [message.to],
      cc: message.cc ? [message.cc] : undefined,
      reply_to: message.replyTo,
      subject: message.subject,
      html: message.html,
      text: message.text,
      headers: message.headers,
      attachments: message.attachments?.map((a) => ({ filename: a.filename, content: a.content })),
    }),
  });
  if (!res.ok) {
    const body = await res.text().catch(() => "");
    throw new Error(`Resend send failed (${res.status}): ${body}`);
  }
  const data = (await res.json()) as { id?: string };
  return { providerMessageId: data.id ?? `resend-${Date.now()}` };
};

const emailSenders: Record<string, EmailSender> = { resend: sendResend };

export function getEmailSender(providerId: string): EmailSender | undefined {
  return emailSenders[providerId];
}
