import "server-only";

// Resend sends our emails once these three are set. Until then nothing is sent, and the screens hand out links instead.

const env = (name: string) => process.env[name]?.trim() || null;

export function mailConfig(): { key: string; from: string; base: string; api: string } | null {
  const [key, from, base] = [env("RESEND_API_KEY"), env("EMAIL_FROM"), env("APP_URL")];
  // An email is read far from any request, so its links need the app's address from here.
  return key && from && base ? { key, from, base: base.replace(/\/$/, ""), api: (env("RESEND_API") ?? "https://api.resend.com").replace(/\/$/, "") } : null;
}
export const mailOn = () => mailConfig() !== null;

/** Makes Stripe send its own receipt, while we don't send ours. Two for one payment look like two payments. */
export const receiptTo = (email: string | null | undefined) => (email && !mailOn() ? { receipt_email: email } : {});
