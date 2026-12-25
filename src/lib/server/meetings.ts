import "server-only";
import { openSlots, type Rules, type Taken } from "@/lib/slots";
import { Refused, rpc } from "./db";

// The public booking pages (docs/logic.md, section 9). lib/slots.ts says which times are open, and the database takes one
// under a lock, so what a visitor was shown is checked twice before it's theirs.

type Facts = { minutes: number; rules: Rules; taken: Taken[] };
type Which = { slug: string } | { token: string };

async function open(w: Which): Promise<number[]> {
  const f = await rpc<Facts | null>("book_facts", "slug" in w ? { p_slug: w.slug } : { p_slug: null, p_token: w.token });
  if (!f) throw new Refused("Booking unavailable");
  return openSlots(f.rules, f.minutes, f.taken, Date.now());
}

async function picked(w: Which, start: unknown): Promise<string> {
  if (typeof start !== "number" || !Number.isFinite(start)) throw new Refused("Time required");
  if (!(await open(w)).includes(start)) throw new Refused("This time is no longer available");
  return new Date(start).toISOString();
}

export const slots = async (w: Which) => ({ slots: await open(w) });

export async function book(slug: string, b: Record<string, unknown>, ip: string | null) {
  const at = await picked({ slug }, b.start);
  const said = Object.fromEntries(["name", "email", "phone", "company", "note", "timezone"].map((k) => [k, typeof b[k] === "string" ? b[k] : ""]));
  return { token: await rpc<string>("book_take", { p_slug: slug, p_start: at, p: said, p_ip: ip }) };
}

export async function move(token: string, start: unknown) {
  await rpc("book_move", { p_token: token, p_start: await picked({ token }, start) });
  return { ok: true };
}
