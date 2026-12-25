import "server-only";

// The database from the server. rpc() uses the secret key, which opens everything, so only code that has already checked
// who is asking calls it. asUser() asks as the signed-in person, and the database's own rules decide.

export class Refused extends Error {}

async function call(path: string, key: string, bearer: string, init: { method: string; body?: unknown; prefer?: string }) {
  const res = await fetch(`${process.env.REST_URL}/${path}`, {
    method: init.method,
    cache: "no-store",
    headers: { "Content-Type": "application/json", apikey: key, Authorization: `Bearer ${bearer}`, ...(init.prefer ? { Prefer: init.prefer } : {}) },
    body: init.body === undefined ? undefined : JSON.stringify(init.body),
  });
  const text = await res.text();
  const data = text ? JSON.parse(text) : null;
  if (res.ok) return data;
  // P0001 is a sentence of our own, raised in the database for people to read.
  if (data?.code === "P0001") throw new Refused(data.message);
  throw new Error(`${path.split("?")[0]}: ${data?.message ?? res.status}`);
}

const secret = () => {
  const key = process.env.SUPABASE_SECRET_KEY?.trim();
  if (!key) throw new Error("SUPABASE_SECRET_KEY is missing");
  return key;
};
export const rpc = <T>(fn: string, body: object): Promise<T> => call(`rpc/${fn}`, secret(), secret(), { method: "POST", body });
export const table = <T>(path: string, init: { method: string; body?: unknown; prefer?: string } = { method: "GET" }): Promise<T> => call(path, secret(), secret(), init);
export const asUser = <T>(token: string, fn: string, body: object): Promise<T> => call(`rpc/${fn}`, process.env.SUPABASE_PUBLISHABLE_KEY ?? "", token, { method: "POST", body });
