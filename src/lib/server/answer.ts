import "server-only";
import { Refused } from "./db";

/** Runs a route's work. Our own sentences go to the person; anything else is logged and becomes `failed`. */
export async function answer(work: () => Promise<unknown>, failed: string): Promise<Response> {
  const headers = { "Cache-Control": "no-store" };
  try {
    return Response.json(await work(), { headers });
  } catch (e) {
    if (e instanceof Refused) return Response.json({ error: e.message }, { status: 409, headers });
    console.error(e instanceof Error ? e.message : e);
    return Response.json({ error: failed }, { status: 502, headers });
  }
}
