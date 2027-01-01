// Quotes on the real database API: who can see one, what a client can do with the link, and that nothing they send is
// trusted. Needs npm run db:reset first, and .env.local. Run with: npm run test:live
import assert from "node:assert/strict";
import { before, test } from "node:test";

const { AUTH_URL, REST_URL, SUPABASE_PUBLISHABLE_KEY: KEY } = process.env;
const run = Date.now().toString(36);
async function person(name) {
  const res = await fetch(`${AUTH_URL}/signup`, { method: "POST", headers: { "Content-Type": "application/json", apikey: KEY }, body: JSON.stringify({ email: `${name}-q-${run}@example.test`, password: "long-enough-password" }) });
  const d = await res.json();
  assert.ok(d.access_token, JSON.stringify(d));
  return { id: d.user.id, email: d.user.email, token: d.access_token };
}
async function api(who, method, path, body) {
  const res = await fetch(`${REST_URL}/${path}`, { method, headers: { "Content-Type": "application/json", apikey: KEY, Authorization: `Bearer ${who?.token ?? KEY}`, Prefer: "return=representation" }, body: body === undefined ? undefined : JSON.stringify(body) });
  const text = await res.text();
  return { ok: res.ok, data: text ? JSON.parse(text) : null };
}
const rpc = (who, fn, body) => api(who, "POST", `rpc/${fn}`, body);
const says = async (promise, words) => {
  const r = await promise;
  assert.equal(r.ok, false, `expected "${words}"`);
  assert.match(r.data.message, words);
};
const line = (x) => ({ id: "a", name: "SEO retainer", description: "", qty: 1, price: 180000, every: "month", optional: false, picked: false, ...x });
const LINES = [line({}), line({ id: "b", name: "Setup", price: 50000, every: "once" }), line({ id: "c", name: "Landing page", price: 60000, every: "once", optional: true })];

let ana, ben, ws, client, signer;
const row = async (id, cols = "*") => (await api(ana, "GET", `quotes?id=eq.${id}&select=${cols}`)).data[0];
async function draft(more = {}) {
  const r = await api(ana, "POST", "quotes?select=id,token,number,status", { workspace_id: ws, company_id: client, contact_id: signer, title: "SEO retainer", lines: LINES, tax_bp: 825, ...more });
  assert.ok(r.ok, JSON.stringify(r.data));
  return r.data[0];
}
async function sent(more) {
  const q = await draft(more);
  const r = await rpc(ana, "quote_send", { p_id: q.id });
  assert.ok(r.ok, JSON.stringify(r.data));
  return q;
}
before(async () => {
  [ana, ben] = await Promise.all([person("ana"), person("ben")]);
  ws = (await rpc(ana, "create_workspace", { p_name: "Agency A" })).data;
  await rpc(ben, "create_workspace", { p_name: "Agency B" });
  client = (await rpc(ana, "record_new", { p_ws: ws, p_type: "company", p_values: { name: "Northwind Dental" } })).data.id;
  // As if Stripe were connected. tests/live/pay.test.mjs connects it for real.
  assert.ok((await api({ token: process.env.SUPABASE_SECRET_KEY }, "POST", "stripe_accounts", { workspace_id: ws, account_id: `acct_${run}`, charges_enabled: true })).ok);
  signer = (await rpc(ana, "record_new", { p_ws: ws, p_type: "person", p_values: { name: "Ana Ruiz", email: "ana@northwind.example", company_id: client } })).data.id;
});

test("another agency and strangers see no quotes or services", async () => {
  const q = await draft();
  assert.ok((await api(ana, "POST", "services", { workspace_id: ws, name: "SEO", price: 100, every: "month" })).ok);
  for (const t of ["quotes", "services"]) {
    assert.deepEqual((await api(ben, "GET", `${t}?select=id`)).data, [], t);
    assert.equal((await api(null, "GET", `${t}?select=id`)).ok, false, t);
  }
  assert.equal((await api(ben, "POST", "quotes", { workspace_id: ws, company_id: client })).ok, false);
  assert.equal((await api(ben, "POST", "services", { workspace_id: ws, name: "x", price: 1, every: "once" })).ok, false);
  assert.deepEqual((await api(ben, "PATCH", `quotes?id=eq.${q.id}`, { title: "Taken" })).data, []);
  for (const fn of ["quote_send", "quote_reopen", "quote_extend", "quote_withdraw", "quote_renew_copy"]) await says(rpc(ben, fn, { p_id: q.id }), /not found/);
  assert.equal((await rpc(null, "quote_send", { p_id: q.id })).ok, false);
});

test("a draft isn't on its link, and nobody can mark it sent or signed by hand", async () => {
  const q = await draft();
  assert.deepEqual((await rpc(null, "quote_open", { p_token: q.token })).data, { state: "updating", agency: "Agency A", logo: null });
  assert.equal((await rpc(null, "quote_open", { p_token: "nope" })).data, null);
  for (const part of [{ status: "signed" }, { status: "sent" }, { signature: {} }, { number: 1 }, { token: "x" }]) assert.equal((await api(ana, "PATCH", `quotes?id=eq.${q.id}`, part)).ok, false, JSON.stringify(part));
  for (const bad of [[{}], "x", [line({ price: -1 })], [line({ price: 1.5 })], [line({ qty: 0 })], [line({ every: "week" })], [line({}), line({})], [line({ price: 100000000 })]]) assert.equal((await api(ana, "PATCH", `quotes?id=eq.${q.id}`, { lines: bad })).ok, false, JSON.stringify(bad));
});

test("numbers never repeat, even when made together", async () => {
  const made = await Promise.all(Array.from({ length: 8 }, () => draft()));
  assert.equal(new Set(made.map((q) => q.number)).size, 8);
});

test("it can't be sent until nothing is missing", async () => {
  const tries = [
    [{ contact_id: null }, /Signatory/],
    [{ title: " " }, /title/],
    [{ lines: [] }, /included service/],
    [{ lines: [line({ name: " " })] }, /Service name/],
    [{ lines: [line({ optional: true })] }, /included service/],
    [{ lines: [line({ price: 99999999 })], tax_bp: 1 }, /card payment limit/],
    [{ lines: [line({ price: 49 })], tax_bp: 0 }, /payment minimum/],
    [{ expires_on: "2020-01-01" }, /in the past/],
  ];
  for (const [more, words] of tries) await says(rpc(ana, "quote_send", { p_id: (await draft(more)).id }), words);
});

test("sending makes one deal, moves it forward and never back", async () => {
  const other = (await rpc(ana, "record_new", { p_ws: ws, p_type: "company", p_values: { name: "Cedar Law" } })).data.id;
  const who = (await rpc(ana, "record_new", { p_ws: ws, p_type: "person", p_values: { name: "Cy", email: "cy@cedar.example", company_id: other } })).data.id;
  const q = await sent({ company_id: other, contact_id: who });
  const deals = () => api(ana, "GET", `deals?company_id=eq.${other}&select=id,name,stage,monthly,amount`);
  const [deal, ...rest] = (await deals()).data;
  assert.deepEqual([deal.name, deal.stage, deal.monthly, deal.amount, rest.length], ["SEO retainer", "proposal", 1948.5, 541.25, 0]);
  await rpc(ana, "update_record", { p_type: "deal", p_id: deal.id, p_key: "stage", p_value: "won" });
  await rpc(ana, "quote_reopen", { p_id: q.id });
  assert.ok((await rpc(ana, "quote_send", { p_id: q.id })).ok);
  assert.deepEqual((await deals()).data.map((d) => d.stage), ["won"]);
});

test("opened counts for the client, not for a teammate", async () => {
  const q = await sent();
  await rpc(ana, "quote_seen", { p_token: q.token });
  assert.equal((await row(q.id)).status, "sent");
  assert.equal((await rpc(ana, "quote_open", { p_token: q.token })).data.mine, true);
  await rpc(null, "quote_seen", { p_token: q.token });
  const r = await row(q.id);
  assert.equal(r.status, "viewed");
  assert.ok(r.viewed_at);
});

test("the client signs with their extras, once, and it's locked for good", async () => {
  const k = (await api(ana, "POST", "contracts?select=id", { workspace_id: ws, name: "Terms", body: "Our terms." })).data[0];
  const q = await sent({ contract_id: k.id });
  // Terms changed after sending don't change what this client agrees to.
  await api(ana, "PATCH", `contracts?id=eq.${k.id}`, { body: "New terms." });
  const page = (await rpc(null, "quote_open", { p_token: q.token })).data;
  assert.equal(page.terms, "Our terms.");
  assert.equal("signature" in page || "id" in page, false);
  const p_key = (await rpc(null, "contract_preview", { p_token: q.token, p_picked: ["c"] })).data.key;
  const sign = (more = {}, who = null) => rpc(who, "quote_sign", { p_token: q.token, p_version: page.version, p_name: "Ana Ruiz", p_picked: ["c"], p_key, ...more });
  await says(sign({}, ana), /Only the client/);
  await says(sign({ p_name: " " }), /Full name/);
  await says(sign({ p_picked: ["a"] }), /has changed/);
  await says(sign({ p_version: 9 }), /has changed/);
  const both = await Promise.all([sign(), sign()]);
  assert.deepEqual(both.map((r) => r.ok).sort(), [false, true]);
  const r = await row(q.id);
  assert.equal(r.status, "signed");
  assert.deepEqual([r.signature.totals.month, r.signature.totals.once, r.signature.totals.year], [194850, 119075, 0]);
  assert.deepEqual([r.signature.name, r.signature.email, r.signature.version], ["Ana Ruiz", "ana@northwind.example", 1]);
  assert.equal(r.lines.find((l) => l.id === "c").picked, true);
  await says(rpc(null, "quote_decline", { p_token: q.token, p_version: 1 }), /already signed/);
  await says(rpc(ana, "quote_reopen", { p_id: q.id }), /can't be changed/);
  assert.deepEqual((await api(ana, "PATCH", `quotes?id=eq.${q.id}`, { title: "Other" })).data, []);
  assert.deepEqual((await api(ana, "DELETE", `quotes?id=eq.${q.id}`)).data, []);
  await says(rpc(ana, "delete_records", { p_type: "company", p_ids: [client] }), /signed quote can't be deleted/);
  assert.equal((await rpc(null, "quote_open", { p_token: q.token })).data.signed_by, "Ana Ruiz");
});

test("a quote changed after sending makes the old page's answer fail", async () => {
  const q = await sent();
  assert.ok((await rpc(ana, "quote_reopen", { p_id: q.id })).ok);
  await says(rpc(null, "quote_sign", { p_token: q.token, p_version: 1, p_name: "Ana Ruiz", p_picked: [] }), /has changed/);
  assert.ok((await api(ana, "PATCH", `quotes?id=eq.${q.id}`, { title: "Bigger retainer" })).data.length);
  await rpc(ana, "quote_send", { p_id: q.id });
  await says(rpc(null, "quote_sign", { p_token: q.token, p_version: 1, p_name: "Ana Ruiz", p_picked: [] }), /has changed/);
  const page = (await rpc(null, "quote_open", { p_token: q.token })).data;
  assert.deepEqual([page.version, page.title], [2, "Bigger retainer"]);
});

test("saying no keeps the reason and can be answered with a new version", async () => {
  const q = await sent();
  assert.ok((await rpc(null, "quote_decline", { p_token: q.token, p_version: 1, p_reason: "Too much for us" })).ok);
  assert.equal((await row(q.id)).decline_reason, "Too much for us");
  assert.equal((await rpc(null, "quote_open", { p_token: q.token })).data.state, "declined");
  await rpc(ana, "quote_reopen", { p_id: q.id });
  assert.ok((await rpc(ana, "quote_send", { p_id: q.id })).ok);
  assert.equal((await row(q.id)).decline_reason, null);
});

test("a member sends quotes but doesn't change services or contracts", async () => {
  const cy = await person("cy");
  const token = (await rpc(ana, "invite_create", { p_ws: ws, p_email: cy.email, p_role: "member" })).data;
  await rpc(cy, "invite_accept", { p_token: token });
  const q = await draft();
  assert.ok((await rpc(cy, "quote_send", { p_id: q.id })).ok);
  assert.equal((await api(cy, "GET", "services?select=id")).data.length, 1);
  assert.equal((await api(cy, "POST", "services", { workspace_id: ws, name: "x", price: 1, every: "once" })).ok, false);
  assert.equal((await api(cy, "POST", "contracts", { workspace_id: ws, name: "x" })).ok, false);
  assert.deepEqual((await api(cy, "PATCH", `workspaces?id=eq.${ws}`, { signer: { name: "Cy" } })).data, []);
});

const day = (n) => new Date(Date.parse(`${new Intl.DateTimeFormat("en-CA", { timeZone: "UTC" }).format(new Date())}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

test("a save that names an older version changes nothing", async () => {
  const q = await draft();
  const { updated_at: was } = await row(q.id, "updated_at");
  const save = (at, part) => api(ana, "PATCH", `quotes?id=eq.${q.id}&updated_at=eq.${encodeURIComponent(at)}`, part);
  const [mine] = (await save(was, { title: "By a teammate" })).data;
  assert.notEqual(mine.updated_at, was);
  assert.deepEqual((await save(was, { title: "From an old tab" })).data, []);
  assert.equal((await row(q.id)).title, "By a teammate");
});

test("an edit keeps a date that's still ahead, and what the last version said", async () => {
  const q = await sent({ expires_on: day(5), intro: "First words" });
  await rpc(null, "quote_seen", { p_token: q.token });
  await rpc(ana, "quote_reopen", { p_id: q.id });
  assert.equal((await row(q.id)).expires_on, day(5));
  const [v] = (await api(ana, "GET", `quote_versions?quote_id=eq.${q.id}&select=version,sent_at,said`)).data;
  assert.deepEqual([v.version, v.said.title, v.said.intro, v.said.lines.length, v.said.person], [1, "SEO retainer", "First words", 3, "Ana Ruiz"]);
  assert.ok(v.sent_at && v.said.viewed_at);
  for (const [who, how] of [[ana, "PATCH"], [ana, "DELETE"]]) assert.equal((await api(who, how, `quote_versions?quote_id=eq.${q.id}`, how === "PATCH" ? { said: {} } : undefined)).ok, false, how);
  assert.ok((await api(ana, "PATCH", `quotes?id=eq.${q.id}`, { changes: "Landing page added" })).ok);
  await rpc(ana, "quote_send", { p_id: q.id });
  assert.equal((await rpc(null, "quote_open", { p_token: q.token })).data.changes, "Landing page added");
  // The next version starts without the old note.
  await rpc(ana, "quote_reopen", { p_id: q.id });
  assert.equal((await row(q.id)).changes, "");
  await rpc(ana, "quote_send", { p_id: q.id });
  assert.equal((await rpc(null, "quote_open", { p_token: q.token })).data.changes, null);
  // One that ran out gets a new one.
  await api({ token: process.env.SUPABASE_SECRET_KEY }, "PATCH", `quotes?id=eq.${q.id}`, { expires_on: day(-3) });
  await rpc(ana, "quote_reopen", { p_id: q.id });
  assert.ok((await row(q.id)).expires_on >= day(13));
});

test("extending always adds 14 days", async () => {
  const q = await sent({ expires_on: day(25) });
  assert.equal((await rpc(ana, "quote_extend", { p_id: q.id })).data, day(39));
  assert.equal((await rpc(ana, "quote_extend", { p_id: q.id })).data, day(53));
});

test("the two names are filled in, and a field nobody can fill stops it", async () => {
  const q = await sent({ title: "SEO for {{client}}", intro: "From {{agency}}" });
  const page = (await rpc(null, "quote_open", { p_token: q.token })).data;
  assert.deepEqual([page.title, page.intro], ["SEO for Northwind Dental", "From Agency A"]);
  const slide = { id: "a", layout: "text", heading: "Hi {{client}}", text: "{{price}}", image: "", items: [] };
  for (const more of [{ title: "For {{company}}" }, { proposal: [slide] }]) await says(rpc(ana, "quote_send", { p_id: (await draft(more)).id }), /Unknown field/);
  await sent({ proposal: [{ ...slide, text: "" }] });
});

test("a number that was on a sent quote is never given to another one", async () => {
  const q = await sent();
  await rpc(ana, "quote_reopen", { p_id: q.id });
  assert.equal((await api(ana, "DELETE", `quotes?id=eq.${q.id}`)).data.length, 1);
  assert.ok((await draft()).number > q.number);
});

test("a second quote for a client doesn't take over the deal of the first", async () => {
  const co = (await rpc(ana, "record_new", { p_ws: ws, p_type: "company", p_values: { name: "Two Deals" } })).data.id;
  const who = (await rpc(ana, "record_new", { p_ws: ws, p_type: "person", p_values: { name: "Di", email: "di@two.example", company_id: co } })).data.id;
  const one = await sent({ company_id: co, contact_id: who, tax_bp: 0 });
  const two = await sent({ company_id: co, contact_id: who, tax_bp: 0, title: "Website", lines: [line({ price: 900000, every: "once" })] });
  const deals = (await api(ana, "GET", `deals?company_id=eq.${co}&select=id,monthly,amount&order=created_at`)).data;
  assert.deepEqual(deals.map((d) => [d.monthly, d.amount]), [[1800, 500], [null, 9000]]);
  assert.notEqual((await row(one.id)).deal_id, (await row(two.id)).deal_id);
});

test("another currency keeps the numbers of saved prices and drafts, and leaves what was sent", async () => {
  // One of the drafts above is at the very limit, which leaves no room to round.
  await api(ana, "DELETE", `quotes?workspace_id=eq.${ws}&status=eq.draft`);
  const open_ = await sent({ tax_bp: 0 });
  const d = await draft({ tax_bp: 0, plan: [{ id: "p1", name: "First", when: "start", amount: 20000 }, { id: "p2", name: "Rest", when: "done" }] });
  const s = (await api(ana, "POST", "services?select=id", { workspace_id: ws, name: "Yen", price: 150000, every: "month" })).data[0].id;
  const price = async () => (await api(ana, "GET", `services?id=eq.${s}&select=price`)).data[0].price;
  assert.ok((await api(ana, "PATCH", `workspaces?id=eq.${ws}`, { currency: "JPY" })).ok);
  assert.equal(await price(), 1500);
  const now = await row(d.id);
  assert.deepEqual([now.currency, now.lines[0].price, now.plan[0].amount], ["JPY", 1800, 200]);
  const was = await row(open_.id);
  assert.deepEqual([was.currency, was.lines[0].price], ["USD", 180000]);
  assert.ok((await api(ana, "PATCH", `workspaces?id=eq.${ws}`, { currency: "USD" })).ok);
  assert.equal(await price(), 150000);
});
