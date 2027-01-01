// What goes wrong around money: a client that can't be worked out, days that shift, answers that get lost, a backup that was
// put back, and another Stripe account. The running app, the real database, the stand-ins and a pretended date. Run with: npm run test:pay
import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import { admin, ana, api, APP, ben, card, check, client, connect, fake, get, job, line, mailJob, mails, MONTH, paid, pay, person, post, rpc, signed, today, ws } from "./kit.mjs";

await connect();
const cy = await person("cy");
await rpc(cy, "invite_accept", { p_token: (await rpc(ana, "invite_create", { p_ws: ws, p_email: cy.email, p_role: "member" })).data });
beforeEach(() => fake({ saved: null, hold: false, broken: false, refunds: null }));

const at = (day, time = "15:00") => `${day}T${time}:00Z`;
const run = async (now) => { const r = await job(now); assert.ok(r.ok, JSON.stringify(r)); return r.data; };
const set = async (path, body) => { const r = await api(admin, "PATCH", path, body); assert.ok(r.ok && r.data.length, `${path}: ${JSON.stringify(r.data)}`); return r.data; };
const all = async (path) => (await api(admin, "GET", path)).data;
const ok = async (fn, body, who = ana) => { const r = await rpc(who, fn, body); assert.ok(r.ok, JSON.stringify(r.data)); return r.data; };
const bill = async (c) => (await get(`billing?company_id=eq.${c.id}&select=*`))[0];
const invoices = async (c, select = "due_on,status") => get(`invoices?company_id=eq.${c.id}&quote_id=is.null&select=${select}&order=due_on`);
const payments = async (c) => get(`payments?company_id=eq.${c.id}&select=id,amount,refunded,state&order=created_at`);
const page = async (c) => (await rpc(null, "bill_open", { p_token: (await bill(c)).token })).data;
const needs = async (c) => (await rpc(ana, "home", { p_ws: ws })).data.needs.filter((n) => n.company === c.id).map((n) => n.kind);
const address = async (c) => (await get(`contacts?id=eq.${c.who}&select=email`))[0].email;
const made = async (customer) => (await fake()).intents.filter((i) => i.customer === customer && ["succeeded", "processing"].includes(i.status));
const plus = (day, n) => new Date(Date.parse(`${day}T00:00:00Z`) + n * 864e5).toISOString().slice(0, 10);
/** The same day of the month `n` months on, or the last one of a shorter month. */
const months = (day, n, anchor = Number(day.slice(8))) => { const [y, m] = day.split("-").map(Number); return new Date(Date.UTC(y, m - 1 + n, Math.min(anchor, new Date(Date.UTC(y, m + n, 0)).getUTCDate()))).toISOString().slice(0, 10); };
async function monthly(next, more = {}) {
  const c = await client();
  c.quote = await paid(c, { lines: MONTH, ...more });
  await set(`billing?company_id=eq.${c.id}`, { next_on: next, anchor: Number(next.slice(8)) });
  c.customer = (await all(`cards?company_id=eq.${c.id}&select=customer`))[0].customer;
  return c;
}
async function sale(c, more = {}) {
  const r = await api(ana, "POST", "sales?select=id,token,number", { workspace_id: ws, company_id: c.id, contact_id: c.who, lines: [line({ name: "Website", price: 100000, every: "once" })], ...more });
  assert.ok(r.ok, JSON.stringify(r.data));
  await ok("sale_send", { p_id: r.data[0].id });
  return r.data[0];
}
const saleOf = async (s) => (await all(`sales?id=eq.${s.id}&select=*`))[0];
const saleGo = async (s) => {
  const { terms } = (await rpc(null, "sale_open", { p_token: s.token })).data;
  const { data } = await post(`/api/invoice/${s.token}`, { statement: terms.ways[0].statement, way: "card" });
  assert.equal(data.state, "go", JSON.stringify(data));
  return data.url;
};
const salePays = async (s) => { await card(await saleGo(s), "4242424242424242"); assert.equal((await post(`/api/invoice/${s.token}`, { check: true })).data.state, "paid"); };

test("a client whose services don't add up is left out and shown, and everyone else is charged", async () => {
  const [bad, good, other] = [await monthly("2030-03-10"), await monthly("2030-03-10"), await monthly("2030-03-10")];
  await set(`billing?company_id=eq.${bad.id}`, { monthly: 180001 });
  const before = (await (await fetch(`${APP}/api/version`)).json()).troubles;
  await run(at("2030-03-10"));
  for (const c of [good, other]) assert.deepEqual(await invoices(c), [{ due_on: "2030-03-10", status: "paid" }]);
  assert.deepEqual(await invoices(bad), []);
  assert.ok((await bill(bad)).problem);
  assert.ok((await needs(bad)).includes("trouble"));
  assert.equal((await (await fetch(`${APP}/api/version`)).json()).troubles, before + 1);
  assert.equal((await rpc(cy, "home", { p_ws: ws })).data.needs.some((n) => n.kind === "trouble"), false, "only for those who can do something");
  // Corrected: an hour later it's tried again by itself.
  await set(`billing?company_id=eq.${bad.id}`, { monthly: 180000 });
  await run(at("2030-03-10", "16:00"));
  assert.deepEqual(await invoices(bad), [], "it rests for an hour");
  await set(`billing?company_id=eq.${bad.id}`, { problem_at: new Date(Date.now() - 2 * 3_600_000).toISOString() });
  await run(at("2030-03-10", "17:00"));
  assert.deepEqual(await invoices(bad), [{ due_on: "2030-03-10", status: "paid" }]);
  assert.equal((await bill(bad)).problem, null);
  assert.ok(!(await needs(bad)).includes("trouble"));
});

test("an invoice that can't be made leaves the other repeating ones alone", async () => {
  const [c, d] = [await client(), await client()];
  const [bad, good] = [await sale(c, { repeat: "month" }), await sale(d, { repeat: "month" })];
  for (const s of [bad, good]) { await salePays(s); await set(`sales?id=eq.${s.id}`, { next_on: "2030-04-12", anchor: 12 }); }
  const { lines } = await saleOf(bad);
  const broke = await api(admin, "PATCH", `sales?id=eq.${bad.id}`, { lines: [{ ...lines[0], price: 0 }] });
  assert.ok(broke.ok, JSON.stringify(broke.data));
  await run(at("2030-04-12"));
  const paidOnes = async (s) => (await get(`invoices?sale_id=eq.${s.id}&status=eq.paid&select=id`)).length;
  assert.deepEqual([await paidOnes(good), await paidOnes(bad)], [2, 1]);
  assert.ok((await saleOf(bad)).problem);
  await set(`sales?id=eq.${bad.id}`, { lines, problem_at: "2026-01-01T00:00:00Z" });
  await run(at("2030-04-12", "16:00"));
  assert.equal(await paidOnes(bad), 2);
});

test("a month with only a free service has no invoice, and the yearly one still comes", async () => {
  const c = await monthly("2030-05-05", { lines: [line({ price: 0 }), line({ id: "y", name: "Hosting", price: 120000, every: "year" })] });
  for (let n = 0; n < 14; n++) assert.equal((await run(at(months("2030-05-05", n)))).errors, 0);
  const got = await invoices(c, "due_on,amount,status");
  assert.ok(got.length >= 1 && got.length <= 2, JSON.stringify(got));
  assert.ok(got.every((i) => i.amount === 120000 && i.status === "paid"), JSON.stringify(got));
  assert.equal((await bill(c)).next_on, "2031-07-05");
});

test("agreed on one day and paid on the next: every month once, from the day they agreed", async () => {
  for (const day of ["2028-01-29", "2028-01-30", "2028-01-31", "2028-02-29", "2027-02-28", "2028-04-30", "2028-12-31"]) {
    const c = await client();
    const q = await signed(c, { lines: MONTH });
    const { data } = await pay(q);
    // The page was opened that evening. The payment came after midnight.
    await set(`pay_attempts?quote_id=eq.${q.id}`, { day, first_on: months(day, 1) });
    await card(data.url, "4242424242424242");
    assert.equal(await check(q), "paid");
    const b = await bill(c);
    assert.deepEqual([b.next_on, b.anchor], [months(day, 1), Number(day.slice(8))], day);
    const [first] = await get(`invoices?quote_id=eq.${q.id}&select=due_on,period_to,amount`);
    assert.deepEqual(first, { due_on: day, period_to: plus(months(day, 1), -1), amount: 180000 });
    for (let n = 1; n <= 4; n++) for (const on of [months(day, n), plus(months(day, n), 1)]) await run(at(on));
    assert.deepEqual(await invoices(c, "due_on,status,amount"), [1, 2, 3, 4].map((n) => ({ due_on: months(day, n), status: "paid", amount: 180000 })), day);
  }
});

test("extra work from a page opened before the last charge doesn't set the billing day back", async () => {
  const c = await monthly("2030-06-10");
  const q = await signed(c, { lines: [line({ id: "x", name: "Ads", price: 50000 })] });
  const { data } = await pay(q);
  if (data.state !== "go") return assert.equal(data.state, "paid");
  await run(at("2030-06-10"));
  await card(data.url, "4242424242424242");
  await check(q);
  assert.equal((await bill(c)).next_on, "2030-07-10");
  for (const day of ["2030-06-11", "2030-07-10", "2030-08-10"]) assert.equal((await run(at(day))).errors, 0);
  assert.deepEqual(await invoices(c, "due_on,amount"), [{ due_on: "2030-06-10", amount: 180000 }, { due_on: "2030-07-10", amount: 230000 }, { due_on: "2030-08-10", amount: 230000 }]);
});

/** Takes what the last charge wrote down out of the database, as a backup from before it would. */
async function forget(c) {
  const [y] = await all(`payments?company_id=eq.${c.id}&collection_id=not.is.null&select=id,collection_id&order=created_at.desc&limit=1`);
  await set(`invoices?payment_id=eq.${y.id}`, { status: "open", payment_id: null, paid_at: null, method: null, collection_id: null });
  for (const path of [`emails?company_id=eq.${c.id}`, `payments?id=eq.${y.id}`, `collections?id=eq.${y.collection_id}`]) { const r = await api(admin, "DELETE", path); assert.ok(r.ok, `${path} ${JSON.stringify(r.data)}`); }
}
test("after a backup was put back, what Stripe already has isn't charged again", async () => {
  const c = await monthly("2030-07-20");
  await run(at("2030-07-20"));
  const before = (await made(c.customer)).length;
  await forget(c);
  await run(at("2030-07-20", "16:00"));
  assert.equal((await made(c.customer)).length, before, "no second charge");
  assert.deepEqual(await invoices(c), [{ due_on: "2030-07-20", status: "paid" }]);
  // The client opens the payment page instead.
  await forget(c);
  const { token } = await bill(c);
  const r = await post(`/api/bill/${token}`, { statement: (await page(c)).terms.statement });
  assert.equal(r.data.state, "paid", JSON.stringify(r.data));
  assert.equal((await made(c.customer)).length, before);
  // Another amount than what is charged now: written down, and a person decides.
  await forget(c);
  await set(`invoices?company_id=eq.${c.id}&status=eq.open`, { amount: 190000, subtotal: 190000 });
  await run(at("2030-07-20", "17:00"));
  assert.equal((await made(c.customer)).length, before);
  assert.deepEqual(await invoices(c), [{ due_on: "2030-07-20", status: "held" }]);
  assert.equal((await payments(c)).length, 2, "the first month's, and the one that was found");
  // The next month is charged as always.
  await ok("invoice_decide", { p_id: (await invoices(c, "id"))[0].id, p_what: "void" });
  await run(at("2030-08-20"));
  assert.equal((await made(c.customer)).length, before + 1);
});

test("the same for an invoice of the agency's own", async () => {
  const c = await client();
  const s = await sale(c, { repeat: "month" });
  await salePays(s);
  await set(`sales?id=eq.${s.id}`, { next_on: "2030-09-15", anchor: 15 });
  await run(at("2030-09-15"));
  const { customer } = await saleOf(s);
  const before = (await made(customer)).length;
  const [y] = await all(`payments?sale_id=eq.${s.id}&select=id,sale_try&order=created_at.desc&limit=1`);
  await set(`invoices?payment_id=eq.${y.id}`, { status: "due", payment_id: null, paid_at: null, method: null, sale_try: null });
  for (const path of [`payments?id=eq.${y.id}`, `sale_tries?id=eq.${y.sale_try}`]) assert.ok((await api(admin, "DELETE", path)).ok);
  await run(at("2030-09-15", "16:00"));
  assert.equal((await made(customer)).length, before);
  assert.deepEqual((await get(`invoices?sale_id=eq.${s.id}&select=status`)).map((i) => i.status), ["paid", "paid"]);
});

test("paused while a charge's answer is missing: looked up, never charged", async () => {
  const c = await monthly("2030-10-10");
  await run(at("2030-10-10"));
  const [{ account_id, currency }] = await all(`collections?company_id=eq.${c.id}&select=*`);
  const before = (await made(c.customer)).length;
  // A try that stopped before it reached Stripe.
  const r = await api(admin, "POST", "collections", { workspace_id: ws, company_id: c.id, account_id, how: "saved", day: "2030-10-11", amount: 180000, currency, state: "open", claimed_at: "2020-01-01T00:00:00Z", created_at: "2020-01-01T00:00:00Z" });
  assert.ok(r.ok, JSON.stringify(r.data));
  await ok("billing_pause", { p_company: c.id });
  await run(at("2030-10-11"));
  assert.equal((await made(c.customer)).length, before);
  assert.deepEqual((await all(`collections?company_id=eq.${c.id}&day=eq.2030-10-11&select=state`)).map((x) => x.state), ["closed"]);
});

test("a debt isn't forgotten: after 7 and 14 days, once each, and by hand once an hour", async () => {
  const c = await monthly("2030-11-10");
  const to = await address(c);
  await fake({ saved: "stolen_card" });
  await run(at("2030-11-10"));
  const count = async () => (await all(`emails?company_id=eq.${c.id}&kind=eq.card_failed&select=id`)).length;
  const first = await count();
  const old = () => set(`emails?company_id=eq.${c.id}`, { created_at: "2020-01-01T00:00:00Z" });
  await old();
  const on = async (day, n, why) => { await mailJob(at(day, "16:00")); assert.equal(await count(), first + n, why); await old(); };
  await on("2030-11-13", 0, "not yet");
  await on("2030-11-17", 1, "a week");
  await on("2030-11-18", 1, "once");
  await on("2030-11-24", 2, "two weeks");
  await on("2030-12-01", 2, "then it's quiet");
  await run(at("2030-12-10"));
  await on("2030-12-10", 3, "a new month joins");
  await on("2030-12-11", 3, "once");
  const all_ = (await mails(to, null)).filter((m) => m.subject.startsWith("Reminder:"));
  assert.ok(all_.length >= 1 && all_.at(-1).text.includes("$3,600.00"), JSON.stringify(all_.map((m) => m.subject)));
  assert.equal(await ok("billing_remind", { p_company: c.id }), to);
  assert.match((await rpc(ana, "billing_remind", { p_company: c.id })).data.message, /within the last hour/);
  assert.match((await rpc(ben, "billing_remind", { p_company: c.id })).data.message, /not found/);
});

test("a refund whose answer got lost is finished by itself, once", async () => {
  const c = await monthly("2031-01-10");
  await run(at("2031-01-10"));
  const p = (await payments(c)).at(-1);
  const give = (amount) => post("/api/billing", { refund: { id: crypto.randomUUID(), payment: p.id, amount } }, ana);
  const back = async () => (await get(`payments?id=eq.${p.id}&select=refunded,refunded_at`))[0];
  await fake({ refunds: "lost", hold: true });
  assert.ok((await give(50000)).data.error);
  await fake({ refunds: null });
  // Pressed again in a new window: the first one went through, so that's the answer.
  assert.equal((await give(50000)).data.state, "done");
  assert.equal((await back()).refunded, 50000);
  assert.ok((await back()).refunded_at);
  // And by the job, when nobody presses.
  await fake({ refunds: "lost" });
  await give(30000);
  await fake({ refunds: "never" });
  await give(20000);
  await fake({ refunds: "lost" });
  await give(10000);
  await fake({ refunds: null });
  const open = `refunds?payment_id=eq.${p.id}&state=eq.open`;
  assert.equal((await get(`${open}&select=id`)).length, 2);
  await set(open, { created_at: "2020-01-01T00:00:00Z" });
  await run(at("2031-01-10", "18:00"));
  assert.equal((await get(`${open}&select=id`)).length, 0);
  assert.equal((await back()).refunded, 90000);
  assert.equal((await give(90000)).data.state, "done", "the rest isn't blocked");
  await fake({ hold: false });
  assert.equal((await back()).refunded, 180000);
  // The client hears about each, and sees it on the invoice.
  const told = (await mails(await address(c), null)).filter((m) => m.subject.startsWith("Refund from"));
  assert.deepEqual(told.map((m) => m.subject.split(": ")[1]).sort(), ["$100.00", "$300.00", "$500.00", "$900.00"].sort());
  const inv = (await page(c)).invoices.find((i) => i.back);
  assert.deepEqual([inv.back.amount, inv.back.of, inv.back.on], [180000, 180000, today()]);
});

test("ending now: what is unpaid is kept or cancelled, as they choose", async () => {
  for (const [what, status, after] of [["keep", "open", "paid"], ["cancel", "void", "void"]]) {
    const c = await monthly("2031-02-10");
    await fake({ saved: "insufficient_funds" });
    await run(at("2031-02-10"));
    await ok("billing_end", { p_company: c.id, p_now: true, p_unpaid: what });
    assert.deepEqual(await invoices(c), [{ due_on: "2031-02-10", status }]);
    await fake({ saved: null });
    await run(at("2031-02-13"));
    assert.deepEqual(await invoices(c), [{ due_on: "2031-02-10", status: after }]);
  }
});

test("a dispute ends: the agency hears how, and Home keeps the paused billing until they choose", async () => {
  const c = await monthly("2031-03-10");
  const { intent, account_id: account } = (await all(`payments?company_id=eq.${c.id}&select=intent,account_id`))[0];
  await fake({ tell: "charge.dispute.created", account, object: { payment_intent: intent } });
  assert.deepEqual(await needs(c), ["dispute"]);
  await fake({ tell: "charge.dispute.closed", account, object: { payment_intent: intent, status: "won" } });
  assert.deepEqual(await needs(c), ["paused"]);
  assert.equal((await all(`emails?company_id=eq.${c.id}&kind=eq.team_dispute_end&select=data`))[0].data.lost, false);
  await ok("billing_resume", { p_company: c.id });
  assert.deepEqual(await needs(c), []);
  assert.equal((await bill(c)).paused_why, null);
});

test("the recipient of a repeating invoice is deleted: someone else of that client gets it, or whoever is picked", async () => {
  const c = await client();
  const s = await sale(c, { repeat: "month" });
  const add = async (name) => { const email = `${name}-${Date.now()}@example.test`; return { email, id: (await rpc(ana, "record_new", { p_ws: ws, p_type: "person", p_values: { name, email, company_id: c.id } })).data.id }; };
  const [bo, di] = [await add("bo"), await add("di")];
  assert.ok((await api(admin, "DELETE", `contacts?id=eq.${c.who}`)).ok);
  assert.equal(await ok("sale_remind", { p_id: s.id }), bo.email);
  await ok("sale_recipient", { p_id: s.id, p_contact: di.id });
  assert.equal(await ok("sale_remind", { p_id: s.id }), di.email);
  const stranger = await client();
  assert.match((await rpc(ana, "sale_recipient", { p_id: s.id, p_contact: stranger.who })).data.message, /Recipient/);
  assert.match((await rpc(ben, "sale_recipient", { p_id: s.id, p_contact: di.id })).data.message, /not found/);
});

test("a payment by hand on the day it came, and undone without charging anyone", async () => {
  const c = await monthly("2031-04-10");
  await fake({ saved: "insufficient_funds" });
  await run(at("2031-04-10"));
  const [{ id }] = await invoices(c, "id");
  const note = (p_on) => rpc(ana, "invoice_decide", { p_id: id, p_what: "check", p_on });
  assert.match((await note(plus(today(), 2))).data.message, /future/);
  const day = plus(today(), -9);
  assert.ok((await note(day)).ok);
  assert.equal((await rpc(null, "invoice_open", { p_token: (await invoices(c, "token"))[0].token })).data.paid_on, day);
  assert.equal((await rpc(cy, "invoice_undo", { p_id: id })).ok, false);
  assert.equal((await rpc(ben, "invoice_undo", { p_id: id })).ok, false);
  await ok("invoice_undo", { p_id: id });
  assert.match((await rpc(ana, "invoice_undo", { p_id: id })).data.message, /recorded by hand/);
  await fake({ saved: null });
  await run(at("2031-04-15"));
  assert.deepEqual(await invoices(c), [{ due_on: "2031-04-10", status: "held" }], "held until the owner decides");

  const d = await client();
  const s = await sale(d);
  await ok("sale_record", { p_id: s.id, p_what: "cash", p_on: day });
  const [i] = await get(`invoices?sale_id=eq.${s.id}&select=id,status`);
  assert.equal(i.status, "paid");
  await ok("invoice_undo", { p_id: i.id });
  assert.equal((await get(`invoices?id=eq.${i.id}&select=status`))[0].status, "due");
  await salePays(s);
  assert.match((await rpc(ana, "invoice_undo", { p_id: i.id })).data.message, /recorded by hand/, "never one from Stripe");
});

test("an open payment page gives way to the owner, and not once it's paid", async () => {
  const free = (s, who = ana) => post("/api/billing", { free: { door: "sale", id: s.id } }, who);
  const s = await sale(await client());
  const url = await saleGo(s);
  assert.match((await rpc(ana, "sale_record", { p_id: s.id, p_what: "cash" })).data.message, /in progress/);
  assert.match((await free(s, cy)).data.error, /owner or admin/);
  assert.match((await free(s, ben)).data.error, /owner or admin|not found/i);
  assert.equal((await free(s)).data.state, "open");
  assert.ok((await rpc(ana, "sale_record", { p_id: s.id, p_what: "cash" })).ok);
  assert.match(await (await card(url, "4242424242424242")).text(), /closed/);
  const t = await sale(await client());
  await fake({ hold: true });
  await card(await saleGo(t), "4242424242424242");
  assert.equal((await free(t)).data.state, "paid");
  await fake({ hold: false });
});

test("a client deleted in Stripe can add a card again", async () => {
  const c = await monthly("2031-05-10");
  await fake({ forget: c.customer });
  await run(at("2031-05-10"));
  assert.equal((await bill(c)).needs_card, true);
  const { token } = await bill(c);
  const { data } = await post(`/api/bill/${token}`, { statement: (await page(c)).terms.statement });
  assert.equal(data.state, "go", JSON.stringify(data));
  await card(data.url, "5555555555554444");
  assert.equal((await post(`/api/bill/${token}`, { check: true })).data.state, "paid");
  assert.deepEqual(await invoices(c), [{ due_on: "2031-05-10", status: "paid" }]);
  // The same on a quote's page.
  const d = await monthly("2031-06-10");
  const q = await signed(d, { lines: [line({ name: "Audit", price: 50000, every: "once" })] });
  await fake({ forget: d.customer });
  const first = await pay(q);
  const second = first.data.state === "go" ? first : await pay(q);
  assert.equal(second.data.state, "go", JSON.stringify([first.data, second.data]));
});

test("the least Stripe takes depends on the currency", async () => {
  const c = await client();
  const s = (await api(ana, "POST", "sales?select=id", { workspace_id: ws, company_id: c.id, contact_id: c.who, lines: [line({ price: 250, every: "once" })] })).data[0];
  await set(`sales?id=eq.${s.id}`, { currency: "SEK" });
  assert.match((await rpc(ana, "sale_send", { p_id: s.id })).data.message, /card payment minimum/);
  await set(`sales?id=eq.${s.id}`, { currency: "USD" });
  await ok("sale_send", { p_id: s.id });
});

// Last, as it changes the whole agency.
test("connected again: the same Stripe account keeps working, and another one asks each client for a card, once", async () => {
  const c = await monthly("2031-07-10");
  const s = await sale(await client(), { repeat: "month" });
  await salePays(s);
  const off = async () => {
    const [{ account_id: account }] = await all(`stripe_accounts?workspace_id=eq.${ws}&select=account_id`);
    await fake({ tell: "account.application.deauthorized", account, object: { id: "ca_1", object: "application" } });
    assert.deepEqual(await all(`stripe_accounts?workspace_id=eq.${ws}&select=account_id`), []);
    return account;
  };
  const account = await off();
  for (const who of [ana, ben, null]) assert.equal((await api(who, "GET", "stripe_before?select=account_id")).ok, false);
  await connect();
  assert.equal((await all(`stripe_accounts?workspace_id=eq.${ws}&select=account_id`))[0].account_id, account);
  await run(at("2031-07-10"));
  assert.deepEqual(await invoices(c), [{ due_on: "2031-07-10", status: "paid" }]);

  await off();
  await fake({ close: account });
  await connect();
  assert.notEqual((await all(`stripe_accounts?workspace_id=eq.${ws}&select=account_id`))[0].account_id, account);
  for (const time of ["15:00", "16:00"]) await run(at("2031-07-11", time));
  assert.deepEqual([(await bill(c)).needs_card, (await bill(c)).failed_on, (await saleOf(s)).needs_card], [true, null, true]);
  assert.ok((await rpc(ana, "home", { p_ws: ws })).data.needs.some((n) => n.kind === "cards"));
  const asked = (await mails(await address(c), null)).filter((m) => m.subject.startsWith("New payment method required"));
  assert.equal(asked.length, 1);
  // A month that comes while there's no card is said too, and never charged to the old one.
  await run(at("2031-08-10"));
  assert.deepEqual((await invoices(c)).at(-1), { due_on: "2031-08-10", status: "open" });
  assert.ok((await bill(c)).failed_on);
  const { token } = await bill(c);
  const { data } = await post(`/api/bill/${token}`, { statement: (await page(c)).terms.statement });
  await card(data.url, "4242424242424242");
  assert.equal((await post(`/api/bill/${token}`, { check: true })).data.state, "paid");
  assert.deepEqual((await invoices(c)).map((i) => i.status), ["paid", "paid"]);
});
