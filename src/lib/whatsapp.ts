/**
 * WhatsApp alerts (decided 14 Dec 2026: alerts also go on WhatsApp). Sent through the WhatsApp
 * Business Platform (Meta Cloud API) from Sangeetha's own WhatsApp Business number, using one
 * approved "Utility" message template. Off until these are set:
 *   WHATSAPP_TOKEN            permanent access token of the Meta system user
 *   WHATSAPP_PHONE_NUMBER_ID  the sending number's ID (WhatsApp Manager → Phone numbers)
 *   WHATSAPP_TEMPLATE         approved template name, e.g. store_launch_alert
 *   WHATSAPP_TEMPLATE_LANG    its language code (default "en")
 * The template body has three variables: {{1}} the person's name, {{2}} the alert, {{3}} the link.
 */

export function whatsappConfigured(): boolean {
  return Boolean(process.env.WHATSAPP_TOKEN && process.env.WHATSAPP_PHONE_NUMBER_ID && process.env.WHATSAPP_TEMPLATE);
}

/**
 * The number in international form without "+" (what the API expects), or null when it cannot be
 * one: 10-digit Indian mobiles get 91; "+<country><number>" is kept; a leading 0 is dropped.
 */
export function waNumber(phone: string | null | undefined): string | null {
  if (!phone) return null;
  const trimmed = phone.trim();
  const digits = trimmed.replace(/\D/g, "");
  if (trimmed.startsWith("+")) return digits.length >= 11 && digits.length <= 15 ? digits : null;
  if (digits.length === 10 && /^[6-9]/.test(digits)) return `91${digits}`;
  if (digits.length === 11 && digits.startsWith("0") && /^[6-9]/.test(digits.slice(1))) return `91${digits.slice(1)}`;
  if (digits.length === 12 && digits.startsWith("91") && /^[6-9]/.test(digits.slice(2))) return digits;
  return null;
}

/** Template variables may not contain new lines, tabs or more than four spaces in a row; max ~1000 characters. */
export function templateParam(s: string, max = 900): string {
  const flat = s
    .replace(/[\r\n\t]+/g, " ")
    .replace(/ {2,}/g, " ")
    .trim();
  return flat.length > max ? `${flat.slice(0, max - 1).trimEnd()}…` : flat || "-";
}

/** One WhatsApp line for a person's new alerts (the template adds the greeting and the link). */
export function whatsappSummary(messages: string[]): string {
  if (messages.length === 1) return messages[0];
  return `${messages.length} new alerts: ${messages.map((m, i) => `(${i + 1}) ${m}`).join(" ")}`;
}

export async function sendWhatsApp(to: string, params: string[]): Promise<boolean> {
  if (!whatsappConfigured()) return false;
  const version = process.env.WHATSAPP_API_VERSION || "v24.0";
  const res = await fetch(`https://graph.facebook.com/${version}/${process.env.WHATSAPP_PHONE_NUMBER_ID}/messages`, {
    method: "POST",
    headers: { Authorization: `Bearer ${process.env.WHATSAPP_TOKEN}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      messaging_product: "whatsapp",
      to,
      type: "template",
      template: {
        name: process.env.WHATSAPP_TEMPLATE,
        language: { code: process.env.WHATSAPP_TEMPLATE_LANG || "en" },
        components: [{ type: "body", parameters: params.map((text) => ({ type: "text", text: templateParam(text) })) }],
      },
    }),
    signal: AbortSignal.timeout(15_000),
  }).catch((e: unknown) => {
    console.error(`WhatsApp to …${to.slice(-4)} failed: ${(e as Error).message}`);
    return null;
  });
  if (!res) return false;
  if (!res.ok) {
    console.error(`WhatsApp to …${to.slice(-4)} failed: ${res.status} ${(await res.text()).slice(0, 300)}`);
    return false;
  }
  return true;
}
