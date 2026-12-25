// Paying, through the running app, the real database and the stand-in for Stripe. Needs npm run db:reset, npm run stripe
// and the app (npm run dev). Run with: npm run test:pay
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { before, beforeEach, test } from "node:test";

const { AUTH_URL, REST_URL, SUPABASE_PUBLISHABLE_KEY: KEY, SUPABASE_SECRET_KEY: SECRET, STRIPE_API, STRIPE_WEBHOOK_SECRET } = process.env;
const APP = process.env.APP ?? "http://127.0.0.1:3000";
const run = Date.now().toString(36);
const json = async (res) => { const t = await res.text(); return { ok: res.ok, status: res.status, data: t ? JSON.parse(t) : null }; };
async function person(name) {
  const { data } = await json(await fetch(`${AUTH_URL}/signup`, { method: "POST", headers: { "Content-Type": "application/json", apikey: KEY }, body: JSON.stringify({ email: `${name}-p-${run}@example.test`, password: "long-enough-password" }) }));
  return { id: data.user.id, email: data.user.email, token: data.access_token };
}
const api = async (who, method, path, body) => json(await fetch(`${REST_URL}/${path}`, { method, headers: { "Content-Type": "application/json", apikey: KEY, Authorization: `Bearer ${who?.token ?? KEY}`, Prefer: "return=representation" }, body: body === undefined ? undefined : JSON.stringify(body) }));
const rpc = (who, fn, body) => api(who, "POST", `rpc/${fn}`, body);
const admin = { token: SECRET };
const post = async (path, body, who) => json(await fetch(`${APP}${path}`, { method: "POST", headers: { "Content-Type": "application/json", Origin: APP, "User-Agent": "Test phone", ...(who ? { Authorization: `Bearer ${who.token}` } : {}) }, body: JSON.stringify(body) }));
const fake = async (body = {}) => (await json(await fetch(`${STRIPE_API}/_test`, { method: "POST", body: JSON.stringify(body) }))).data;
/** Types a card on the stand-in's payment page. */
const card = (url, number, more = {}) => fetch(url, { method: "POST", redirect: "manual", body: new URLSearchParams({ card: number, ...more }) });
const settled = async (check, what) => {
  for (let i = 0; i < 60; i++) {
    const x = await check();
    if (x) return x;
    await new Promise((r) => setTimeout(r, 50));
  }
  assert.fail(`never happened: ${what}`);
};
const line = (x) => ({ id: "a", name: "SEO retainer", description: "", qty: 1, price: 180000, every: "month", optional: false, picked: false, ...x });
const MONTH = [line({})];
const BOTH = [line({}), line({ id: "b", name: "Setup", price: 50000, every: "once" })];
const ONCE = [line({ name: "Audit", price: 50000, every: "once" })];

let ana, ben, ws, n = 0;
async function client(status) {
  const name = `Client ${++n}`;
  const id = (await rpc(ana, "record_new", { p_ws: ws, p_type: "company", p_values: { name } })).data.id;
  const who = (await rpc(ana, "record_new", { p_ws: ws, p_type: "person", p_values: { name: "Ana Ruiz", email: `c${n}@example.test`, company_id: id } })).data.id;
  return { id, who, status };
}
const get = async (path) => (await api(ana, "GET", path)).data;
/** A signed quote for a client, ready to pay. */
async function signed(c, more = {}, picked = []) {
  const made = await api(ana, "POST", "quotes?select=id,token,number", { workspace_id: ws, company_id: c.id, contact_id: c.who, title: "SEO", lines: BOTH, ...more });
  assert.ok(made.ok, JSON.stringify(made.data));
  const q = made.data[0];
  const sent = await rpc(ana, "quote_send", { p_id: q.id });
  assert.ok(sent.ok, JSON.stringify(sent.data));
  const terms = (await rpc(null, "pay_preview", { p_token: q.token, p_picked: picked })).data;
  const done = await rpc(null, "quote_sign", { p_token: q.token, p_version: 1, p_name: "Ana Ruiz", p_picked: picked, p_consent: terms.statement });
  assert.ok(done.ok, JSON.stringify(done.data));
  return { ...q, terms };
}
const open = async (q) => (await rpc(null, "quote_open", { p_token: q.token })).data;
const pay = async (q, more = {}) => post(`/api/pay/${q.token}`, { statement: (await open(q)).pay?.statement ?? "", ...more });
const check = async (q) => (await post(`/api/pay/${q.token}`, { check: true })).data.state;
async function paid(c, more, number = "4242424242424242") {
  const q = await signed(c, more);
  const { data } = await pay(q);
  assert.equal(data.state, "go", JSON.stringify(data));
  await card(data.url, number);
  assert.equal(await check(q), "paid");
  return q;
}
const today = () => new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York" }).format(new Date());
const nextMonth = (first = false) => {
  const [y, m, d] = today().split("-").map(Number);
  return new Date(Date.UTC(y, m, first ? 1 : Math.min(d, new Date(Date.UTC(y, m + 1, 0)).getUTCDate()))).toISOString().slice(0, 10);
};

before(async () => {
  [ana, ben] = await Promise.all([person("ana"), person("ben")]);
  ws = (await rpc(ana, "create_workspace", { p_name: "Agency A", p_timezone: "America/New_York" })).data;
  await rpc(ben, "create_workspace", { p_name: "Agency B" });
});
beforeEach(() => fake({ saved: null, hold: false }));

test("only the owner connects Stripe, and nothing can be sent before", async () => {
  const c = await client();
  const q = (await api(ana, "POST", "quotes?select=id", { workspace_id: ws, company_id: c.id, contact_id: c.who, title: "SEO", lines: BOTH })).data[0];
  assert.match((await rpc(ana, "quote_send", { p_id: q.id })).data.message, /Stripe connection required/);
  const cy = await person("cy");
  await rpc(cy, "invite_accept", { p_token: (await rpc(ana, "invite_create", { p_ws: ws, p_email: cy.email, p_role: "admin" })).data });
  for (const who of [ben, cy, undefined]) assert.equal((await post("/api/stripe/connect", { ws }, who)).ok, false);
  const both = await Promise.all([post("/api/stripe/connect", { ws }, ana), post("/api/stripe/connect", { ws }, ana)]);
  const accounts = both.map((r) => new URL(r.data.url).pathname);
  assert.equal(accounts[0], accounts[1], "pressed twice, one account");
  assert.deepEqual(await get("stripe_accounts?select=charges_enabled"), [{ charges_enabled: false }]);
  assert.match((await rpc(ana, "quote_send", { p_id: q.id })).data.message, /Stripe connection required/);
  const back = await fetch(both[0].data.url, { method: "POST", redirect: "manual", body: new URLSearchParams({ ok: "1" }) });
  assert.equal(back.headers.get("location"), `${APP}/settings?stripe=1`);
  await settled(async () => (await get("stripe_accounts?select=charges_enabled"))[0].charges_enabled, "Stripe's message");
  assert.ok((await post("/api/stripe/connect", { ws, refresh: true }, ana)).ok);
  assert.ok((await rpc(ana, "quote_send", { p_id: q.id })).ok);
  assert.equal((await api(ana, "GET", "stripe_accounts?select=account_id")).ok, false, "the account's id stays on the server");
});

test("a new client signs and pays, and everything follows from it once", async () => {
  const c = await client();
  const q = await signed(c, { tax_bp: 825, min_months: 6 });
  assert.equal((await get(`companies?id=eq.${c.id}&select=status`))[0].status, "lead", "signing alone starts nothing");
  const page = await open(q);
  const day = new Intl.DateTimeFormat("en-US", { dateStyle: "long", timeZone: "UTC" }).format(new Date(nextMonth()));
  assert.equal(page.pay.statement, `I authorize Agency A to charge this card $2,489.75 today and $1,948.50 every month from ${day} until the agreement ends.`);
  const { data } = await pay(q);
  const stopped = await card(data.url, "4000000000009995");
  assert.match(await stopped.text(), /declined/);
  assert.equal(await check(q), "open");
  await settled(async () => (await get(`pay_attempts?quote_id=eq.${q.id}&select=failure`))[0].failure === "Card declined: insufficient funds", "the reason reaches the agency");
  assert.match(await (await card(data.url, "4000002500003155")).text(), /approve/i);
  assert.equal((await card(data.url, "4000002500003155", { approve: "1" })).headers.get("location"), `${APP}/q/${q.token}/pay?returned=1`);
  await settled(async () => (await open(q)).receipt, "paid");
  await Promise.all([check(q), check(q), check(q)]);
  await settled(async () => (await fake()).log.filter((x) => x.type === "checkout.session.completed").length % 2 === 0, "both messages");
  assert.ok((await fake()).log.every((x) => x.status === 200), JSON.stringify((await fake()).log.filter((x) => x.status !== 200)));
  assert.deepEqual(await get(`payments?company_id=eq.${c.id}&select=amount,currency,brand,last4,refunded`), [{ amount: 248975, currency: "USD", brand: "mastercard", last4: "3155", refunded: 0 }]);
  const [b] = await get(`billing?company_id=eq.${c.id}&select=status,monthly,next_on,anchor,started_on,min_until`);
  assert.deepEqual([b.status, b.monthly, b.next_on, b.anchor, b.started_on], ["active", 194850, nextMonth(), Number(today().slice(8)), today()]);
  assert.ok(b.min_until > nextMonth());
  assert.equal((await get(`billing_parts?company_id=eq.${c.id}&select=quote_id`)).length, 1);
  assert.deepEqual(await get(`cards?company_id=eq.${c.id}&select=brand,last4`), [{ brand: "mastercard", last4: "3155" }]);
  assert.equal((await get(`companies?id=eq.${c.id}&select=status`))[0].status, "active");
  assert.deepEqual(await get(`deals?company_id=eq.${c.id}&select=stage`), [{ stage: "won" }]);
  const [a] = await get(`pay_attempts?quote_id=eq.${q.id}&select=state,statement,name,ip`);
  assert.deepEqual([a.state, a.statement, a.name], ["done", page.pay.statement, "Ana Ruiz"]);
  assert.equal((await pay(q)).data.state, "paid", "a second try shows it's paid");
});

test("two tabs pressing Pay get one payment page", async () => {
  const q = await signed(await client());
  const all = await Promise.all([pay(q), pay(q), pay(q)]);
  assert.equal(new Set(all.map((r) => r.data.url)).size, 1, JSON.stringify(all.map((r) => r.data)));
  assert.equal((await get(`pay_attempts?quote_id=eq.${q.id}&select=id`)).length, 1);
});

test("nothing due today only saves the card, for a start on the 1st", async () => {
  const c = await client();
  const q = await signed(c, { lines: MONTH, starts: "first" });
  assert.equal(q.terms.mode, "setup");
  const { data } = await pay(q);
  await card(data.url, "4242424242424242");
  assert.equal(await check(q), "paid");
  assert.deepEqual(await get(`payments?company_id=eq.${c.id}&select=id`), []);
  assert.deepEqual(await get(`billing?company_id=eq.${c.id}&select=monthly,next_on,anchor`), [{ monthly: 180000, next_on: nextMonth(true), anchor: 1 }]);
  assert.equal((await open(q)).receipt.amount, null);
});

test("one-time work is paid without keeping the card", async () => {
  const c = await client();
  const q = await signed(c, { lines: ONCE });
  assert.equal(q.terms.statement, "I authorize Agency A to charge this card $500.00 today.");
  const { data } = await pay(q);
  const asked = (await fake()).sessions.find((s) => s.url === data.url).asked;
  assert.equal(asked.payment_intent_data.setup_future_usage, undefined);
  await card(data.url, "4242424242424242");
  assert.equal(await check(q), "paid");
  assert.deepEqual(await get(`cards?company_id=eq.${c.id}&select=last4`), []);
  assert.deepEqual(await get(`billing?company_id=eq.${c.id}&select=monthly`), []);
  assert.equal((await get(`companies?id=eq.${c.id}&select=status`))[0].status, "active");
});

test("someone who pays monthly already isn't charged a month twice", async () => {
  const c = await client();
  await paid(c, { lines: MONTH });
  // New monthly work and nothing one-time: signing is the last step.
  const add = [line({ name: "Ads", price: 60000 })];
  const q = await signed(c, { lines: add });
  assert.equal(q.terms.mode, "none");
  assert.match(q.terms.statement, /charge my Visa card ending in 4242 a new monthly total of \$2,400\.00 from /);
  assert.equal((await open(q)).receipt.monthly, 240000);
  // One-time and monthly: only the one-time part now, on the card they have.
  const both = await signed(c, { lines: [line({ name: "Links", price: 10000 }), ...ONCE.map((l) => ({ ...l, id: "b" }))] });
  assert.deepEqual([both.terms.mode, both.terms.due, both.terms.monthly], ["card", 50000, 250000]);
  const two = await Promise.all([pay(both), pay(both)]);
  assert.deepEqual(two.map((r) => r.data.state), ["paid", "paid"], JSON.stringify(two.map((r) => r.data)));
  assert.deepEqual((await get(`payments?company_id=eq.${c.id}&select=amount&order=created_at`)).map((p) => p.amount), [180000, 50000]);
  assert.deepEqual(await get(`billing?company_id=eq.${c.id}&select=monthly,next_on`), [{ monthly: 250000, next_on: nextMonth() }]);
});

test("signing with other payment terms than were shown is refused", async () => {
  const c = await client();
  await paid(c, { lines: MONTH });
  const q = (await api(ana, "POST", "quotes?select=id,token", { workspace_id: ws, company_id: c.id, contact_id: c.who, title: "More", lines: MONTH })).data[0];
  await rpc(ana, "quote_send", { p_id: q.id });
  for (const p_consent of [undefined, "I authorize nothing"]) assert.match((await rpc(null, "quote_sign", { p_token: q.token, p_version: 1, p_name: "Ana Ruiz", p_picked: [], p_consent })).data.message, /payment terms have changed/);
  const other = await signed(await client());
  assert.match((await post(`/api/pay/${other.token}`, { statement: "Something else" })).data.error, /payment terms have changed/);
});

test("a saved card that's refused says why, then another card works", async () => {
  const c = await client();
  await paid(c, { lines: MONTH });
  const q = await signed(c, { lines: [line({ price: 10000 }), ...ONCE.map((l) => ({ ...l, id: "b" }))] });
  await fake({ saved: "insufficient_funds" });
  assert.deepEqual((await pay(q)).data, { state: "declined", error: "Card declined: insufficient funds" });
  // Trying again really asks the bank again, instead of repeating the old answer.
  await fake({ saved: "authentication_required" });
  assert.equal((await pay(q)).data.error, "Bank approval required for this card");
  const other = (await rpc(null, "pay_choose", { p_token: q.token, p_new_card: true })).data;
  assert.equal(other.mode, "payment");
  const { data } = await post(`/api/pay/${q.token}`, { statement: other.statement, newCard: true });
  await card(data.url, "5555555555554444");
  assert.equal(await check(q), "paid");
  assert.deepEqual(await get(`cards?company_id=eq.${c.id}&select=last4`), [{ last4: "4444" }], "the new card is used from now on");
  assert.equal((await get(`billing?company_id=eq.${c.id}&select=monthly`))[0].monthly, 190000);
  assert.deepEqual((await get(`pay_attempts?quote_id=eq.${q.id}&select=state&order=created_at`)).map((a) => a.state), ["closed", "closed", "done"]);
});

test("until Stripe confirms it, nothing is paid, and its message alone is enough", async () => {
  const c = await client();
  const q = await signed(c);
  const { data } = await pay(q);
  await fake({ hold: true });
  await card(data.url, "4242424242424242");
  assert.ok((await open(q)).pay.started, "the client's page alone changes nothing");
  assert.deepEqual(await get(`payments?company_id=eq.${c.id}&select=id`), []);
  await fake({ hold: false });
  assert.ok((await open(q)).receipt, "closed the tab, still paid");
  assert.equal((await get(`payments?company_id=eq.${c.id}&select=id`)).length, 1);
});

test("changed terms close the old payment page before a new one opens", async () => {
  const c = await client();
  const q = await signed(c);
  const first = (await pay(q)).data.url;
  // Meanwhile another quote of theirs is paid, so this one no longer includes a first month.
  await paid(c, { lines: MONTH });
  assert.match((await open(q)).pay.statement, /^I authorize Agency A to charge my Visa card ending in 4242 \$500\.00 today and a new monthly total of \$3,600\.00 /);
  assert.equal((await pay(q)).data.state, "paid");
  assert.match(await (await card(first, "4242424242424242")).text(), /closed/);
  assert.deepEqual((await get(`payments?company_id=eq.${c.id}&select=amount&order=created_at`)).map((p) => p.amount), [180000, 50000]);
});

test("a stranger, a forged message and another agency change nothing", async () => {
  const c = await client();
  const q = await signed(c);
  await pay(q);
  const [a] = await get(`pay_attempts?quote_id=eq.${q.id}&select=id`);
  const cs = (await fake()).sessions.find((s) => s.metadata.attempt === a.id);
  const say = (body, secret, t = Math.floor(Date.now() / 1000)) => fetch(`${APP}/api/stripe/webhook`, { method: "POST", headers: { "Stripe-Signature": `t=${t},v1=${createHmac("sha256", secret).update(`${t}.${body}`).digest("hex")}` }, body });
  const event = (x) => JSON.stringify({ id: "evt_1", object: "event", type: "payment_intent.succeeded", livemode: false, account: cs.account, data: { object: { id: "pi_1", metadata: { attempt: a.id } } }, ...x });
  assert.equal((await say(event(), "whsec_wrong")).status, 400);
  assert.equal((await say(event(), STRIPE_WEBHOOK_SECRET, 1_700_000_000)).status, 400, "an old message sent again");
  assert.equal((await say(event({ livemode: true }), STRIPE_WEBHOOK_SECRET)).status, 200);
  assert.ok((await say(event({ account: "acct_other" }), STRIPE_WEBHOOK_SECRET)).status >= 500, "Stripe doesn't know that payment");
  assert.equal((await open(q)).receipt, null);
  // The functions that write payments answer only the server.
  for (const who of [null, ana, ben]) for (const [fn, body] of [["pay_settle", { p_attempt: a.id, p_account: cs.account, p: { intent: "x", amount: 230000, currency: "usd" } }], ["pay_open", { p_token: q.token }], ["pay_start", { p_token: q.token, p_statement: "", p_new_card: false, p_ip: "", p_browser: "" }], ["pay_close", { p_attempt: a.id, p_failure: "" }], ["payment_changed", { p_account: "", p_intent: "", p_refunded: 0, p_disputed: true }]]) assert.equal((await rpc(who, fn, body)).ok, false, fn);
  assert.equal((await rpc(admin, "pay_settle", { p_attempt: a.id, p_account: "acct_other", p: { intent: "x", amount: 230000, currency: "usd", at: "2026-01-01" } })).data, "not ours");
  assert.match((await rpc(admin, "pay_settle", { p_attempt: a.id, p_account: cs.account, p: { intent: "x", amount: 5, currency: "usd", at: "2026-01-01" } })).data.message, /doesn't match/);
  for (const t of ["payments", "billing", "billing_parts", "pay_attempts", "cards", "stripe_accounts"]) {
    assert.deepEqual((await api(ben, "GET", `${t}?select=workspace_id`)).data, [], t);
    assert.equal((await api(null, "GET", `${t}?select=workspace_id`)).ok, false, t);
    for (const method of ["PATCH", "DELETE"]) assert.equal((await api(ana, method, `${t}?workspace_id=eq.${ws}`, method === "PATCH" ? { workspace_id: ws } : undefined)).ok, false, `${method} ${t}`);
  }
  assert.equal((await rpc(ana, "update_record", { p_type: "company", p_id: c.id, p_key: "status", p_value: "active" })).ok, false, "nobody sets a status by hand");
});

test("a refund and a dispute reach the client's record", async () => {
  const c = await client();
  await paid(c, {});
  const [{ id }] = await get(`payments?company_id=eq.${c.id}&select=id`);
  const pi = (await fake()).intents.at(-1);
  await fake({ tell: "charge.refunded", account: pi.account, object: { payment_intent: pi.id, amount_refunded: 30000 } });
  await fake({ tell: "charge.refunded", account: pi.account, object: { payment_intent: pi.id, amount_refunded: 10000 } });
  assert.equal((await get(`payments?id=eq.${id}&select=refunded`))[0].refunded, 30000, "late news doesn't undo newer news");
  await fake({ tell: "charge.dispute.created", account: pi.account, object: { payment_intent: pi.id } });
  assert.equal((await get(`billing?company_id=eq.${c.id}&select=status`))[0].status, "paused");
  assert.equal((await get(`companies?id=eq.${c.id}&select=status`))[0].status, "paused");
  // While paused, new work has no date yet, and stays paused.
  const q = await signed(c, { lines: MONTH });
  assert.match(q.terms.statement, /once billing resumes until the agreement ends\.$/);
  assert.equal((await get(`billing?company_id=eq.${c.id}&select=status`))[0].status, "paused");
});

test("after the payment period the client can't pay until it's extended", async () => {
  const q = await signed(await client());
  await api(admin, "PATCH", `quotes?id=eq.${q.id}`, { pay_by: "2020-01-01" });
  assert.equal((await open(q)).pay.late, true);
  assert.equal((await pay(q)).data.error, "Payment period ended");
  assert.ok((await rpc(ana, "quote_extend", { p_id: q.id })).ok);
  assert.equal((await pay(q)).data.state, "go");
});

test("cut off at Stripe, nothing can be sent or paid", async () => {
  const q = await signed(await client());
  const account = (await fake()).sessions.at(-1).account;
  await fake({ tell: "account.application.deauthorized", account, object: { id: "ca_1", object: "application" } });
  assert.deepEqual(await get("stripe_accounts?select=charges_enabled"), []);
  assert.equal((await open(q)).pay.ready, false);
  assert.equal((await pay(q)).data.error, "Online payment unavailable");
});
