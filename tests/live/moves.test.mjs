// Moving existing clients in: the running app, the real database, the stand-ins for Stripe and Claritia, and a pretended date.
// Run with: npm run test:moves
import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import { drafts, readSheet, readText, rowOf } from "../../src/lib/moves.ts";
import { admin, ana, api, ben, card, check, client, connect, fake, get, job, mails, open, paid, pay, person, rpc, today, ws } from "./kit.mjs";

await connect();
const cy = await person("cy");
await rpc(cy, "invite_accept", { p_token: (await rpc(ana, "invite_create", { p_ws: ws, p_email: cy.email, p_role: "member" })).data });
beforeEach(() => fake({ saved: null, hold: false, broken: false }));

const uid = () => crypto.randomUUID();
const ok = (r) => { assert.ok(r.ok, JSON.stringify(r.data)); return r.data; };
const no = (r, why) => { assert.equal(r.ok, false); assert.match(r.data.message, why); };
/** Days from the agency's today. */
const day = (n) => new Date(Date.parse(`${today()}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
const plus = (d, n) => { const [y, m, x] = d.split("-").map(Number); return new Date(Date.UTC(y, m - 1 + n, x)).toISOString().slice(0, 10); };
const at = (d) => `${d}T15:00:00Z`;
const run = async (d) => ok(await job(at(d)));
let n = 0;
const row = (more = {}) => ({ client: `Moved ${++n}`, person: "Dana Reyes", email: `m${n}-${uid().slice(0, 8)}@example.test`, on: day(12), tax_bp: 0, lines: [{ name: "SEO retainer", price: 180000 }, { name: "Google Ads", price: 90000 }], ...more });
const send = (rows, more = {}) => rpc(more.who ?? ana, "moves_send", { p_id: more.id ?? uid(), p_ws: ws, p_stop: more.stop ?? "agency", p_rows: rows });
const move = async (r) => (await get(`companies?name=eq.${encodeURIComponent(r.client)}&workspace_id=eq.${ws}&select=id,status,quotes(id,token,version,status,starts,start_on,paid_at,number),billing(status,monthly,next_on,anchor,min_until,started_on)`))[0];
async function invite(more, opts) {
  const r = row(more);
  assert.deepEqual(ok(await send([r], opts)), { made: 1, left: [] });
  const c = await move(r);
  return { r, id: c.id, quote: c.quotes[0], ...c.quotes[0] };
}
const confirm = (m, more = {}) => rpc(null, "quote_sign", { p_token: m.token, p_version: 1, p_name: "Dana Reyes", p_picked: [], ...more });
async function complete(m) {
  ok(await confirm(m));
  const { data } = await pay(m);
  assert.equal(data.state, "go", JSON.stringify(data));
  await card(data.url, "4242424242424242");
  assert.equal(await check(m), "paid");
}
const invoices = (id) => get(`invoices?company_id=eq.${id}&select=due_on,amount,status&order=due_on`);
const subjects = async (to) => (await mails(to, null)).map((m) => m.subject);

test("a sheet of 25 clients goes from the file to the first charge, and only those who confirmed are charged", async () => {
  const first = day(9);
  const [y, m, d] = first.split("-").map(Number);
  const csv = ["Customer,Contact,Email,Plan,Monthly fee,Next charge", ...Array.from({ length: 25 }, (_, i) => `Sheet ${i},Dana ${i},s${i}-${uid().slice(0, 8)}@example.test,SEO,"$${(1000 + i * 10).toLocaleString("en-US")}.00",${m}/${d}/${y}`)].join("\n");
  const read = { today: today(), currency: "USD", dayFirst: false };
  const list = drafts(readSheet(readText(csv), read), read).map((x) => rowOf(x, 0));
  assert.equal(list.length, 25);
  const id = uid();
  assert.deepEqual(ok(await send(list, { id })), { made: 25, left: [] });
  assert.equal(ok(await send(list, { id })).made, 25, "twice is once");
  assert.equal(ok(await send(list)).left.length, 25, "nobody is invited twice");
  const all = await Promise.all(list.map(move));
  assert.ok(all.every((c) => c.quotes.length === 1 && c.status === "active"));
  // 20 finish, two only confirm, two never answer, one asks for a change.
  for (let i = 0; i < 20; i += 5) await Promise.all(all.slice(i, i + 5).map((c) => complete(c.quotes[0])));
  for (const c of all.slice(20, 22)) ok(await confirm(c.quotes[0]));
  ok(await rpc(null, "quote_decline", { p_token: all[24].quotes[0].token, p_version: 1, p_reason: "The price is $950" }));
  await run(day(8));
  for (const c of all) assert.deepEqual(await invoices(c.id), [], "nothing before the day");
  for (let i = 0; i < 3; i++) await run(first);
  for (const [i, c] of all.entries()) assert.deepEqual(await invoices(c.id), i < 20 ? [{ due_on: first, amount: 100000 + i * 1000, status: "paid" }] : [], `client ${i}`);
  await run(plus(first, 1));
  for (const [i, c] of all.entries()) assert.equal((await invoices(c.id)).length, i < 20 ? 2 : 0, `client ${i} a month later`);
});

test("what the client sees and agrees to, and what's kept of it", async () => {
  const m = await invite({ on: day(12), tax_bp: 1000 });
  const page = await open(m);
  assert.deepEqual(page.move, { on: day(12), stop: "agency" });
  assert.match(page.agree, /^I confirm these services, the monthly price and the date of the first payment/);
  const t = (await rpc(null, "pay_preview", { p_token: m.token, p_picked: [] })).data;
  assert.equal(t.due, 0);
  assert.equal(t.mode, "setup");
  assert.equal(t.first_on, day(12));
  assert.match(t.statement, /\$2,970\.00 every month from [A-Z][a-z]+ \d+, \d{4} until the agreement ends\.$/);
  await complete(m);
  const { billing: b, status } = await move(m.r);
  assert.deepEqual([b.status, b.monthly, b.next_on, b.anchor, b.min_until, b.started_on, status], ["active", 297000, day(12), Number(day(12).slice(8)), null, day(12), "active"]);
  const kept = (await get(`quotes?id=eq.${m.id}&select=signature`))[0].signature;
  assert.equal(kept.statement, page.agree);
  assert.equal(kept.totals.month, 297000);
  assert.equal((await open(m)).receipt.next_on, day(12));
  assert.deepEqual(await get(`payments?company_id=eq.${m.id}&select=id`), []);
  assert.deepEqual(await get(`form_requests?company_id=eq.${m.id}&select=id`), [], "no questions for a new client");
  assert.equal((await fetch(`${process.env.APP_URL ?? "http://127.0.0.1:3000"}/q/${m.token}/pdf`)).headers.get("content-type"), "application/pdf");
});

test("confirmed after the day has passed: the next one counts", async () => {
  const m = await invite();
  const late = day(-5);
  assert.ok((await api(admin, "PATCH", `quotes?id=eq.${m.id}`, { start_on: late })).ok);
  const due = plus(late, 1);
  assert.equal((await open(m)).move.on, due);
  await complete(m);
  const { billing: b } = await move(m.r);
  assert.deepEqual([b.next_on, b.anchor], [due, Number(late.slice(8))]);
});

test("rows that can't go say why, and the others still do", async () => {
  const c = await client();
  await paid(c, {});
  const [{ name }] = await get(`companies?id=eq.${c.id}&select=name`);
  const twice = row();
  const bad = [row({ client: name }), row({ email: "nobody" }), row({ on: today() }), row({ on: day(400) }), row({ on: "soon" }), row({ lines: [] }), row({ lines: [{ name: "", price: 100 }] }), row({ lines: [{ name: "SEO", price: 0 }] }), row({ lines: [{ name: "SEO", price: 20 }] }), row({ client: " " }), twice, { ...twice, client: twice.client.toUpperCase() }, row({ tax_bp: 20000 })];
  const { made, left } = ok(await send(bad));
  assert.equal(made, 1);
  assert.deepEqual(left.map((x) => [x.row, x.why]), [[0, "Monthly billing already active"], [1, "Email address required"], [2, "First payment date must be in the future"], [3, "First payment date must be within a year"], [4, "Invalid details"], [5, "Service required"], [6, "Service name required"], [7, "Monthly price required"], [8, "Total below the card payment minimum"], [9, "Client name required"], [11, "Already invited"], [12, "Tax between 0% and 100% required"]]);
  no(await send([row()], { who: cy }), /Only an owner or admin/);
  no(await send([row()], { who: ben }), /Workspace not found/);
  no(await send([]), /Clients required/);
});

test("a client we know keeps their page, their person and their address", async () => {
  const c = await client();
  const [{ name }] = await get(`companies?id=eq.${c.id}&select=name`);
  const [{ email }] = await get(`contacts?id=eq.${c.who}&select=email`);
  assert.equal(ok(await send([row({ client: ` ${name.toLowerCase()} `, email: email.toUpperCase() })])).made, 1);
  const [q] = await get(`quotes?company_id=eq.${c.id}&select=contact_id,starts`);
  assert.deepEqual(q, { contact_id: c.who, starts: "day" });
  assert.equal((await get(`contacts?company_id=eq.${c.id}&select=id`)).length, 1);
  assert.equal((await get(`companies?id=eq.${c.id}&select=name`))[0].name, name);
});

test("the emails: an invitation, one reminder a day for everyone who's missing, and what's left to do at the end", async () => {
  const [a, b] = [await invite(), await invite({}, { stop: "client" })];
  for (const m of [a, b]) assert.deepEqual(await subjects(m.r.email), ["Your monthly payment to Agency A"]);
  const text = JSON.stringify((await mails(a.r.email, 1))[0]);
  assert.match(text, /You already pay Agency A \$2,700\.00 a month/);
  assert.match(text, /Nothing is charged before/);
  assert.equal(ok(await rpc(ana, "moves_remind", { p_ws: ws, p_quotes: [a.id, b.id] })), 0, "they were just emailed");
  ok(await confirm(b));
  for (const m of [a, b]) await api(admin, "PATCH", `emails?quote_id=eq.${m.id}`, { created_at: new Date(Date.now() - 86_400_000).toISOString() });
  assert.equal(ok(await rpc(ana, "moves_remind", { p_ws: ws, p_quotes: [a.id, b.id] })), 2);
  assert.equal(ok(await rpc(ana, "moves_remind", { p_ws: ws, p_quotes: [a.id, b.id] })), 0);
  assert.equal((await subjects(a.r.email)).at(-1), "Reminder: your monthly payment to Agency A");
  assert.equal((await subjects(b.r.email)).at(-1), "Payment method required: your monthly payment to Agency A");
  no(await rpc(cy, "moves_remind", { p_ws: ws }), /Only an owner or admin/);
  await card((await pay(b)).data.url, "4242424242424242");
  await check(b);
  const last = (await mails(b.r.email, 3)).at(-1);
  assert.equal(last.subject, "Confirmation from Agency A");
  assert.match(JSON.stringify(last), /Please cancel your current payment before/);
  assert.ok((await subjects(ana.email)).includes(`Confirmed by ${b.r.client}`));
});

test("a page that has expired opens again with the reminder", async () => {
  const m = await invite();
  await api(admin, "PATCH", `quotes?id=eq.${m.id}`, { expires_on: day(-1) });
  await api(admin, "PATCH", `emails?quote_id=eq.${m.id}`, { created_at: new Date(Date.now() - 86_400_000).toISOString() });
  assert.deepEqual([(await open(m)).state, (await open(m)).day], ["expired", true]);
  assert.equal(ok(await rpc(ana, "moves_remind", { p_ws: ws, p_quotes: [m.id] })), 1);
  assert.equal((await open(m)).state, "open");
});

test("a change they ask for, and the new version", async () => {
  const m = await invite();
  ok(await rpc(null, "quote_decline", { p_token: m.token, p_version: 1, p_reason: "The price is $950" }));
  assert.deepEqual([(await open(m)).state, (await open(m)).day], ["declined", true]);
  assert.ok((await subjects(ana.email)).includes(`Change requested by ${m.r.client}`));
  const next = row({ email: `new-${uid().slice(0, 8)}@example.test`, on: day(20), lines: [{ name: "SEO", price: 95000 }], stop: "client" });
  no(await rpc(cy, "move_change", { p_quote: m.id, p_row: next }), /Only an owner or admin/);
  no(await rpc(ben, "move_change", { p_quote: m.id, p_row: next }), /Client not found/);
  no(await rpc(ana, "move_change", { p_quote: m.id, p_row: { ...next, on: day(-1) } }), /must be in the future/);
  ok(await rpc(ana, "move_change", { p_quote: m.id, p_row: next }));
  const page = await open(m);
  assert.deepEqual([page.state, page.version, page.move, page.lines.map((l) => [l.name, l.price])], ["open", 2, { on: day(20), stop: "client" }, [["SEO", 95000]]]);
  assert.deepEqual(await subjects(next.email), ["Updated: your monthly payment to Agency A"]);
  no(await confirm(m), /has changed/);
  ok(await confirm(m, { p_version: 2 }));
  no(await rpc(ana, "move_change", { p_quote: m.id, p_row: next }), /Already confirmed/);
});

test("taken back: gone before a confirmation, closed after one, and never once it's running", async () => {
  const [a, b, c] = [await invite(), await invite(), await invite()];
  ok(await confirm(b));
  await complete(c);
  assert.equal(ok(await rpc(ana, "moves_withdraw", { p_ws: ws, p_quotes: [a.id, b.id, c.id] })), 2);
  assert.equal(await open(a), null);
  assert.equal((await open(b)).pay.late, true);
  assert.equal((await pay(b)).ok, false);
  assert.equal((await move(c.r)).billing.status, "active");
  // They can be invited again.
  assert.equal(ok(await send([a.r, b.r])).made, 2);
});

test("old payments to end: on Home until someone says so, and only for those who pay here now", async () => {
  const need = async (kind, who = ana) => ok(await rpc(who, "home", { p_ws: ws })).needs.find((x) => x.kind === kind);
  const was = (await need("old_payment"))?.count ?? 0;
  const [a, b, c] = [await invite(), await invite({}, { stop: "client" }), await invite()];
  await complete(a);
  await complete(b);
  assert.equal((await need("old_payment")).count, was + 1, "the client ends their own");
  assert.equal(await need("old_payment", cy), undefined);
  no(await rpc(cy, "moves_ended", { p_ws: ws, p_quotes: [a.id], p_on: true }), /Only an owner or admin/);
  assert.equal(ok(await rpc(ana, "moves_ended", { p_ws: ws, p_quotes: [a.id, c.id], p_on: true })), 1);
  assert.equal((await need("old_payment"))?.count ?? 0, was);
  assert.equal(ok(await rpc(ana, "moves_ended", { p_ws: ws, p_quotes: [a.id], p_on: false })), 1);
  assert.equal((await need("old_payment")).count, was + 1);
  const pending = (await need("move"))?.count ?? 0;
  await api(admin, "PATCH", `quotes?id=eq.${c.id}`, { sent_at: new Date(Date.now() - 3 * 86_400_000).toISOString() });
  assert.equal((await need("move")).count, pending + 1);
  assert.ok(!ok(await rpc(ana, "home", { p_ws: ws })).needs.some((x) => x.quote === c.id), "and not among the quotes");
});

test("a client who signed another quote meanwhile: it joins that billing", async () => {
  const m = await invite();
  const c = (await api(ana, "GET", `quotes?id=eq.${m.id}&select=contact_id`)).data[0];
  await paid({ id: m.id && (await move(m.r)).id, who: c.contact_id }, {});
  const t = (await rpc(null, "pay_preview", { p_token: m.token, p_picked: [] })).data;
  assert.equal(t.mode, "none");
  ok(await confirm(m, { p_consent: t.statement }));
  assert.equal((await move(m.r)).billing.monthly, 180000 + 270000);
});

test("an address that is somebody else's holds only its own row", async () => {
  const other = await client();
  const [{ email }] = await get(`contacts?id=eq.${other.who}&select=email`);
  const lead = `lead-${uid().slice(0, 8)}@example.test`;
  const alone = ok(await rpc(ana, "record_new", { p_ws: ws, p_type: "person", p_values: { name: "Lou Park", email: lead } })).id;
  const rows = [row(), row({ email }), row({ email: lead.toUpperCase() })];
  rows.push(row({ email: rows[0].email }));
  const { made, left } = ok(await send(rows));
  assert.equal(made, 2);
  assert.deepEqual(left.map((x) => [x.row, x.why]), [[1, "Email address already used by Ana Ruiz"], [3, "Email address already used by Dana Reyes"]]);
  assert.equal(await move(rows[1]), undefined, "a row that is left out leaves nothing");
  const [q] = (await move(rows[2])).quotes;
  assert.equal((await get(`quotes?id=eq.${q.id}&select=contact_id`))[0].contact_id, alone, "a person without a client is used");
  const m = (await move(rows[0])).quotes[0];
  no(await rpc(ana, "move_change", { p_quote: m.id, p_row: { ...rows[0], email, stop: "agency" } }), /Email address already used by Ana Ruiz/);
});

test("taken back, a client is again what they were", async () => {
  const status = async (id) => (await get(`companies?id=eq.${id}&select=status`))[0].status;
  for (const was of ["lead", "ended", "active"]) {
    const c = await client();
    ok(await api(admin, "PATCH", `companies?id=eq.${c.id}`, { status: was }));
    const [{ name }] = await get(`companies?id=eq.${c.id}&select=name`);
    const [{ email }] = await get(`contacts?id=eq.${c.who}&select=email`);
    const r = row({ client: name, email });
    assert.equal(ok(await send([r])).made, 1);
    assert.equal(ok(await rpc(ana, "moves_withdraw", { p_ws: ws, p_quotes: [(await move(r)).quotes[0].id] })), 1);
    assert.equal(await status(c.id), was);
  }
});
