import "server-only";

// Claritia sends our emails once its key is set. Until then nothing is sent, and the screens hand out links instead.

const env = (name: string) => process.env[name]?.trim() || null;

export function mailConfig(): { key: string; base: string; api: string } | null {
  const [key, base] = [env("CLARITIA_API_KEY"), env("APP_URL")];
  // An email is read far from any request, so its links need the app's address from here.
  return key && base ? { key, base: base.replace(/\/$/, ""), api: (env("CLARITIA_API") ?? "https://app.tryclaritia.com").replace(/\/$/, "") } : null;
}
export const mailOn = () => mailConfig() !== null;

/** Makes Stripe send its own receipt, while we don't send ours. Two for one payment look like two payments. */
export const receiptTo = (email: string | null | undefined) => (email && !mailOn() ? { receipt_email: email } : {});
