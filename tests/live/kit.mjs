// A fresh agency with the means to sell to it: people, clients, signed quotes, and cards typed on the stand-in's page.
import assert from "node:assert/strict";

const { AUTH_URL, REST_URL, SUPABASE_PUBLISHABLE_KEY: KEY, SUPABASE_SECRET_KEY: SECRET, STRIPE_API, JOB_SECRET } = process.env;
export const APP = process.env.APP ?? "http://127.0.0.1:3000";
const run = `${process.pid.toString(36)}${Date.now().toString(36)}`;
const json = async (res) => { const t = await res.text(); return { ok: res.ok, status: res.status, data: t ? JSON.parse(t) : null }; };
export async function person(name, about) {
  const { data } = await json(await fetch(`${AUTH_URL}/signup`, { method: "POST", headers: { "Content-Type": "application/json", apikey: KEY }, body: JSON.stringify({ email: `${name}-p-${run}@example.test`, password: "long-enough-password", data: about }) }));
  return { id: data.user.id, email: data.user.email, token: data.access_token };
}
export const api = async (who, method, path, body) => json(await fetch(`${REST_URL}/${path}`, { method, headers: { "Content-Type": "application/json", apikey: KEY, Authorization: `Bearer ${who?.token ?? KEY}`, Prefer: "return=representation" }, body: body === undefined ? undefined : JSON.stringify(body) }));
export const rpc = (who, fn, body) => api(who, "POST", `rpc/${fn}`, body);
export const admin = { token: SECRET };
export const post = async (path, body, who) => json(await fetch(`${APP}${path}`, { method: "POST", headers: { "Content-Type": "application/json", Origin: APP, "User-Agent": "Test phone", ...(who ? { Authorization: `Bearer ${who.token}` } : {}) }, body: JSON.stringify(body) }));
export const fake = async (body = {}) => (await json(await fetch(`${STRIPE_API}/_test`, { method: "POST", body: JSON.stringify(body) }))).data;
/** Types a card on the stand-in's payment page. */
export const card = (url, number, more = {}) => fetch(url, { method: "POST", redirect: "manual", body: new URLSearchParams({ card: number, ...more }) });
/** Picks a bank on the stand-in's payment page. It then waits for that bank until bankEnds. */
export const bank = (url, name = "First Harbor Bank") => fetch(url, { method: "POST", redirect: "manual", body: new URLSearchParams({ bank: name }) });
export const settled = async (check, what) => {
  for (let i = 0; i < 60; i++) {
    const x = await check();
    if (x) return x;
    await new Promise((r) => setTimeout(r, 50));
  }
  assert.fail(`never happened: ${what}`);
};
export const line = (x) => ({ id: "a", name: "SEO retainer", description: "", qty: 1, price: 180000, every: "month", optional: false, picked: false, ...x });
export const MONTH = [line({})];
export const BOTH = [line({}), line({ id: "b", name: "Setup", price: 50000, every: "once" })];
export const ONCE = [line({ name: "Audit", price: 50000, every: "once" })];

export const [ana, ben] = await Promise.all([person("ana"), person("ben")]);
export const ws = (await rpc(ana, "create_workspace", { p_name: "Agency A", p_timezone: "America/New_York" })).data;
await rpc(ben, "create_workspace", { p_name: "Agency B" });
let n = 0;
export async function client(status) {
  const i = ++n;
  const name = `Client ${i}`;
  const id = (await rpc(ana, "record_new", { p_ws: ws, p_type: "company", p_values: { name } })).data.id;
  const who = (await rpc(ana, "record_new", { p_ws: ws, p_type: "person", p_values: { name: "Ana Ruiz", email: `c${i}-${run}@example.test`, company_id: id } })).data.id;
  return { id, who, status };
}
export const get = async (path) => (await api(ana, "GET", path)).data;
/** A signed quote for a client, ready to pay. */
export async function signed(c, more = {}, picked = []) {
  const made = await api(ana, "POST", "quotes?select=id,token,number", { workspace_id: ws, company_id: c.id, contact_id: c.who, title: "SEO", lines: BOTH, ...more });
  assert.ok(made.ok, JSON.stringify(made.data));
  const q = made.data[0];
  const sent = await rpc(ana, "quote_send", { p_id: q.id });
  assert.ok(sent.ok, JSON.stringify(sent.data));
  return { ...q, terms: await sign(q, picked) };
}
/** The client signs a sent quote. */
export async function sign(q, picked = []) {
  const terms = (await rpc(null, "pay_preview", { p_token: q.token, p_picked: picked })).data;
  const done = await rpc(null, "quote_sign", { p_token: q.token, p_version: 1, p_name: "Ana Ruiz", p_picked: picked, p_consent: terms.statement });
  assert.ok(done.ok, JSON.stringify(done.data));
  return terms;
}
export const open = async (q) => (await rpc(null, "quote_open", { p_token: q.token })).data;
export const pay = async (q, more = {}) => {
  // The first way they can pay, or the one named.
  const ways = (await open(q)).pay?.ways ?? [];
  const w = ways.find((x) => x.way === more.way) ?? ways[0];
  return post(`/api/pay/${q.token}`, { statement: w?.statement ?? "", way: w?.way, ...more });
};
export const check = async (q) => (await post(`/api/pay/${q.token}`, { check: true })).data.state;
export async function paid(c, more, number = "4242424242424242") {
  const q = await signed(c, more);
  const { data } = await pay(q);
  assert.equal(data.state, "go", JSON.stringify(data));
  await card(data.url, number);
  assert.equal(await check(q), "paid");
  return q;
}
export const today = () => new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York" }).format(new Date());
export const nextMonth = (first = false) => {
  const [y, m, d] = today().split("-").map(Number);
  return new Date(Date.UTC(y, m, first ? 1 : Math.min(d, new Date(Date.UTC(y, m + 1, 0)).getUTCDate()))).toISOString().slice(0, 10);
};

/** Connects the agency's Stripe account. Cards only, unless `more` says otherwise. */
export async function connect(more = { pay_bank: false }) {
  await api(ana, "PATCH", `workspaces?id=eq.${ws}`, { country: "US", ...more });
  const { data } = await post("/api/stripe/connect", { ws }, ana);
  await fetch(data.url, { method: "POST", redirect: "manual", body: new URLSearchParams({ ok: "1" }) });
  await settled(async () => (await get("stripe_accounts?select=charges_enabled"))[0].charges_enabled, "Stripe's message");
}
/** What the stand-in for Claritia has for an address right now. */
export const inbox = async (to) => (await json(await fetch(`${process.env.CLARITIA_API}/_test?to=${encodeURIComponent(to)}`))).data;
export const mailJob = async (now, secret = JOB_SECRET) => json(await fetch(`${APP}/api/jobs/mail`, { method: "POST", headers: { Authorization: `Bearer ${secret}` }, body: JSON.stringify({ now }) }));
/** Every email an address got, once nothing due is left. `count` is how many there must be, or null for any number. */
export async function mails(to, count, now) {
  assert.ok((await mailJob(now)).ok);
  // The app sends by itself too, so one may still be on its way from there.
  for (let i = 0; i < 80; i++) {
    const all = await inbox(to);
    const waiting = (await api(admin, "GET", `emails?to_email=eq.${encodeURIComponent(to)}&state=eq.waiting&due_at=lte.${new Date().toISOString()}&select=id`)).data.length;
    if (!waiting) {
      if (count !== null) assert.equal(all.length, count, `${to}: ${JSON.stringify(all.map((m) => m.subject))}`);
      return all;
    }
    await new Promise((r) => setTimeout(r, 100));
  }
  assert.fail(`emails to ${to} stay in the list`);
}
/** Runs the monthly job as if it were `now`. */
export const job = async (now, secret = JOB_SECRET) => json(await fetch(`${APP}/api/jobs/billing`, { method: "POST", headers: { Authorization: `Bearer ${secret}` }, body: JSON.stringify({ now }) }));
