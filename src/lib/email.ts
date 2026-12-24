import "server-only";
import { emailSenderFrom } from "@/lib/email-config";

/**
 * Outgoing e-mail (decided 21 Nov 2026: sign-in codes and every alert go by e-mail).
 *
 * Two ways to send, whichever is set up (Microsoft 365 first):
 * - Microsoft 365 (asked for on 23 Dec 2026: mail from a sangeetha.com mailbox): M365_TENANT_ID,
 *   M365_CLIENT_ID, M365_CLIENT_SECRET and M365_SENDER (the mailbox, e.g. storelaunch@sangeetha.com).
 *   Sangeetha's IT registers an app in Microsoft Entra with the Mail.Send application permission,
 *   gives admin consent, and limits the app to that one mailbox.
 * - Resend: EMAIL_FROM and RESEND_API_KEY (installed through the Vercel Marketplace).
 *
 * With neither, nothing is sent; in development the message is printed to the server console.
 */
const sender = () => emailSenderFrom(process.env);

export function emailConfigured(): boolean {
  return sender() !== null;
}

/** Demo accounts (…@…test) can never receive mail. */
export function deliverable(address: string): boolean {
  return !/\.(test|example|invalid|localhost)$/i.test(address.trim());
}

export type OutgoingEmail = { to: string; subject: string; text: string; html?: string };

export async function sendEmail(mail: OutgoingEmail): Promise<boolean> {
  if (!deliverable(mail.to)) return false;
  const via = sender();
  if (!via) {
    if (process.env.NODE_ENV !== "production") console.info(`[email not configured] to=${mail.to} subject=${mail.subject}\n${mail.text}`);
    return false;
  }
  try {
    const res = via === "m365" ? await sendWithM365(mail) : await sendWithResend(mail);
    if (!res.ok) {
      console.error(`E-mail to ${mail.to} failed (${via}): ${res.status} ${(await res.text()).slice(0, 300)}`);
      return false;
    }
    return true;
  } catch (e) {
    console.error(`E-mail to ${mail.to} failed (${via}): ${e instanceof Error ? e.message : String(e)}`);
    return false;
  }
}

function sendWithResend(mail: OutgoingEmail): Promise<Response> {
  return fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${process.env.RESEND_API_KEY}`, "Content-Type": "application/json" },
    body: JSON.stringify({ from: process.env.EMAIL_FROM, to: [mail.to], subject: mail.subject, text: mail.text, ...(mail.html ? { html: mail.html } : {}) }),
    signal: AbortSignal.timeout(15_000),
  });
}

/** Microsoft Graph: an app-only token (kept until shortly before it runs out), then sendMail as the mailbox. */
let graphToken: { value: string; until: number } | null = null;

async function m365Token(): Promise<string> {
  if (graphToken && graphToken.until > Date.now()) return graphToken.value;
  const e = process.env;
  const res = await fetch(`https://login.microsoftonline.com/${encodeURIComponent(e.M365_TENANT_ID ?? "")}/oauth2/v2.0/token`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ grant_type: "client_credentials", client_id: e.M365_CLIENT_ID ?? "", client_secret: e.M365_CLIENT_SECRET ?? "", scope: "https://graph.microsoft.com/.default" }),
    signal: AbortSignal.timeout(15_000),
  });
  if (!res.ok) throw new Error(`Microsoft 365 sign-in refused: ${res.status} ${(await res.text()).slice(0, 200)}`);
  const body = (await res.json()) as { access_token?: string; expires_in?: number };
  if (!body.access_token) throw new Error("Microsoft 365 sign-in gave no token");
  graphToken = { value: body.access_token, until: Date.now() + Math.max(60, (body.expires_in ?? 3600) - 300) * 1000 };
  return graphToken.value;
}

async function sendWithM365(mail: OutgoingEmail): Promise<Response> {
  const token = await m365Token();
  const res = await fetch(`https://graph.microsoft.com/v1.0/users/${encodeURIComponent(process.env.M365_SENDER ?? "")}/sendMail`, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      message: {
        subject: mail.subject,
        body: mail.html ? { contentType: "HTML", content: mail.html } : { contentType: "Text", content: mail.text },
        toRecipients: [{ emailAddress: { address: mail.to } }],
      },
      saveToSentItems: false,
    }),
    signal: AbortSignal.timeout(15_000),
  });
  // A token Microsoft no longer accepts: forget it so the next e-mail signs in again.
  if (res.status === 401) graphToken = null;
  return res;
}

export function escapeHtml(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}
