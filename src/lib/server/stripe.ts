import "server-only";
import Stripe from "stripe";

let client: Stripe | null = null;

/** Our own Stripe account, or null until STRIPE_SECRET_KEY is set. Payments happen on the agency's account, named in each call. */
export function stripe(): Stripe | null {
  const key = process.env.STRIPE_SECRET_KEY?.trim();
  if (!key) return null;
  const local = process.env.STRIPE_API ? new URL(process.env.STRIPE_API) : null;
  client ??= new Stripe(key, { maxNetworkRetries: 2, timeout: 20_000, ...(local ? { host: local.hostname, port: local.port, protocol: local.protocol === "http:" ? ("http" as const) : ("https" as const) } : {}) });
  return client;
}
export const isLive = () => /_live_/.test(process.env.STRIPE_SECRET_KEY ?? "");

/** Where Stripe sends people back to. */
export const appUrl = (req: Request) => (process.env.APP_URL?.trim() || req.headers.get("origin") || new URL(req.url).origin).replace(/\/$/, "");
