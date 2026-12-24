/** Which e-mail sender is set up (Microsoft 365 first, then Resend), or null. Pure, so sign-in and tests share it. */
export function emailSenderFrom(env: Record<string, string | undefined>): "m365" | "resend" | null {
  if (env.M365_TENANT_ID && env.M365_CLIENT_ID && env.M365_CLIENT_SECRET && env.M365_SENDER) return "m365";
  if (env.EMAIL_FROM && env.RESEND_API_KEY) return "resend";
  return null;
}
