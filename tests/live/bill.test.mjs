// Months of billing in a minute: the running app, the real database, the stand-in for Stripe and a pretended date.
// Needs the same as pay.test.mjs. Run with: npm run test:pay
import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import { admin, ana, api, APP, BOTH, ben, card, client, connect, fake, get, job, line, MONTH, ONCE, open, paid, person, post, rpc, signed, ws } from "./kit.mjs";

await connect();
const cy = await person("cy");
await rpc(cy, "invite_accept", { p_token: (await rpc(ana, "invite_create", { p_ws: ws, p_email: cy.email, p_role: "member" })).data });
beforeEach(() => fake({ saved: null, hold: false, broken: false }));

/** 10 in the morning in New York, in winter. */
const at = (day, time = "15:00") => `${day}T${time}:00Z`;
const run = async (now) => { const r = await job(now); assert.ok(r.ok, JSON.stringify(r)); return r.data; };
const bill = async (c) => (await get(`billing?company_id=eq.${c.id}&select=*`))[0];
const invoices = async (c, select = "due_on,status") => get(`invoices?company_id=eq.${c.id}&quote_id=is.null&select=${select}&order=due_on`);
const payments = async (c) => get(`payments?company_id=eq.${c.id}&collection_id=not.is.null&select=id,amount,refunded&order=created_at`);
const tries = async (c) => get(`collections?company_id=eq.${c.id}&select=how,state,failure,amount&order=created_at`);
const status = async (c) => (await get(`companies?id=eq.${c.id}&select=status`))[0].status;
const page = async (c, who = null) => (await rpc(who, "bill_open", { p_token: (await bill(c)).token })).data;
/** A client who pays $1,800 a month, next on `next`. */
async function monthly(next, more = {}, anchor = Number(next.slice(8))) {
  const c = await client();
  c.quote = await paid(c, { lines: MONTH, ...more });
  await api(admin, "PATCH", `billing?company_id=eq.${c.id}`, { next_on: next, anchor });
  return c;
}
/** The client types a new card on their billing page. */
async function newCard(c, number = "5555555555554444") {
  const { token } = await bill(c);
  const { data } = await post(`/api/bill/${token}`, { statement: (await page(c)).terms.statement });
  assert.equal(data.state, "go", JSON.stringify(data));
  await card(data.url, number);
  assert.equal((await post(`/api/bill/${token}`, { check: true })).data.state, "paid");
}

test("the job needs its secret", async () => {
  assert.equal((await job(undefined, "wrong")).status, 404);
  assert.equal((await fetch(`${APP}/api/jobs/billing`, { method: "POST" })).status, 404);
});

test("13 months: every month once, at the end of short ones, however often the job runs", async () => {
  const c = await monthly("2030-01-31", { tax_bp: 825 }, 31);
  const days = ["2030-01-31", "2030-02-28", "2030-03-31", "2030-04-30", "2030-05-31", "2030-06-30", "2030-07-31", "2030-08-31", "2030-09-30", "2030-10-31", "2030-11-30", "2030-12-31", "2031-01-31"];
  await run(at(days[0], "13:59"));
  assert.deepEqual(await invoices(c), [], "not before 9 in the morning");
  for (const day of days) await Promise.all([run(at(day)), run(at(day))]).then(() => run(at(day, "20:00")));
  assert.deepEqual(await invoices(c), days.map((due_on) => ({ due_on, status: "paid" })));
  assert.deepEqual((await payments(c)).map((p) => p.amount), days.map(() => 194850));
  const [first] = await invoices(c, "lines,subtotal,tax,amount,period_to,method");
  assert.deepEqual([first.lines[0].name, first.subtotal, first.tax, first.amount, first.period_to, first.method], ["SEO retainer", 180000, 14850, 194850, "2030-02-27", "card"]);
  assert.equal((await bill(c)).next_on, "2031-02-28");
  const numbers = (await get(`invoices?workspace_id=eq.${ws}&select=number&order=number`)).map((i) => i.number);
  assert.deepEqual(numbers, numbers.map((_, i) => 1001 + i), "no gaps");
});

test("a card without money is tried again on days 3 and 5, and then it works", async () => {
  const c = await monthly("2032-01-10");
  await fake({ saved: "insufficient_funds" });
  for (const day of ["10", "11", "12"]) await run(at(`2032-01-${day}`));
  let b = await bill(c);
  assert.deepEqual([b.failed_on, b.retry_on, b.failure, b.needs_card, b.status, b.next_on], ["2032-01-10", "2032-01-13", "Card declined: insufficient funds", false, "active", "2032-02-10"]);
  assert.equal((await tries(c)).length, 1);
  assert.equal((await page(c)).failure, "Card declined: insufficient funds");
  const draft = (await api(ana, "POST", "quotes?select=id", { workspace_id: ws, company_id: c.id, contact_id: c.who, title: "More", lines: BOTH })).data[0];
  assert.match((await rpc(ana, "quote_send", { p_id: draft.id })).data.message, /Unpaid invoice/);
  await run(at("2032-01-13"));
  assert.equal((await bill(c)).retry_on, "2032-01-15");
  await fake({ saved: null });
  await run(at("2032-01-14"));
  assert.deepEqual((await payments(c)).length, 0, "not between tries");
  await run(at("2032-01-15"));
  b = await bill(c);
  assert.deepEqual([b.failed_on, b.retry_on, b.failure], [null, null, null]);
  assert.deepEqual((await tries(c)).map((t) => t.state), ["failed", "failed", "done"]);
  assert.deepEqual(await invoices(c), [{ due_on: "2032-01-10", status: "paid" }]);
  assert.ok((await rpc(ana, "quote_send", { p_id: draft.id })).ok);
});

test("a card that keeps failing stops after day 7, two months add up, and a third waits for the owner", async () => {
  const c = await monthly("2032-03-10");
  await fake({ saved: "insufficient_funds" });
  for (const day of [10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 25]) await run(at(`2032-03-${day}`));
  assert.equal((await tries(c)).length, 4);
  assert.deepEqual([(await bill(c)).retry_on, (await bill(c)).failed_on], [null, "2032-03-10"]);
  await run(at("2032-04-10"));
  assert.equal((await tries(c)).at(-1).amount, 360000, "both months in one charge");
  assert.equal((await bill(c)).retry_on, "2032-04-13");
  for (const day of [13, 15, 17, 20]) await run(at(`2032-04-${day}`));
  assert.equal((await tries(c)).length, 8);
  await run(at("2032-05-10"));
  assert.deepEqual((await invoices(c)).map((i) => i.status), ["open", "open", "held"]);
  // "Try again" is one more try. A refusal says why and doesn't start a new week of tries.
  assert.deepEqual((await post("/api/billing", { retry: c.id }, ana)).data, { state: "declined", error: "Card declined: insufficient funds" });
  assert.equal((await post("/api/billing", { retry: c.id }, cy)).data.error, "Only an owner or admin can change billing");
  await fake({ saved: null });
  assert.equal((await post("/api/billing", { retry: c.id }, ana)).data.state, "paid");
  assert.deepEqual((await invoices(c)).map((i) => i.status), ["paid", "paid", "held"]);
  const held = (await invoices(c, "id,status")).at(-1);
  assert.equal((await rpc(cy, "invoice_decide", { p_id: held.id, p_what: "charge" })).ok, false);
  assert.ok((await rpc(ana, "invoice_decide", { p_id: held.id, p_what: "charge" })).ok);
  await run(at("2032-05-11"));
  assert.deepEqual((await payments(c)).map((p) => p.amount), [360000, 180000]);
});

test("a lost card is never tried again, and a new card pays everything at once", async () => {
  const c = await monthly("2032-06-10");
  await fake({ saved: "lost_card" });
  for (const day of ["06-10", "06-13", "06-15", "06-17", "07-10", "07-13"]) await run(at(`2032-${day}`));
  assert.deepEqual((await tries(c)).map((t) => t.failure), ["Card declined by the bank"]);
  assert.equal((await bill(c)).needs_card, true);
  assert.equal((await post("/api/billing", { retry: c.id }, ana)).data.error, "New payment method required");
  const seen = await page(c);
  assert.equal(seen.terms.statement, "I authorize Agency A to charge this card $3,600.00 today and $1,800.00 every month from August 10, 2032 until the agreement ends.");
  await newCard(c);
  const b = await bill(c);
  assert.deepEqual([b.failed_on, b.needs_card, b.next_on, b.anchor], [null, false, "2032-08-10", 10], "their day stays the same");
  assert.deepEqual((await invoices(c)).map((i) => i.status), ["paid", "paid"]);
  assert.equal((await page(c)).card.last4, "4444");
  await fake({ saved: null });
  await run(at("2032-08-10"));
  assert.deepEqual((await payments(c)).map((p) => p.amount), [360000, 180000]);
});

test("stopped halfway through a charge, the next run finds it instead of charging again", async () => {
  const c = await monthly("2032-09-10");
  await fake({ broken: true, hold: true });
  assert.ok((await run(at("2032-09-10"))).errors > 0);
  await fake({ broken: false });
  await run(at("2032-09-10", "16:00"));
  assert.deepEqual((await tries(c)).map((t) => t.state), ["open"], "left alone at first");
  // Its message from Stripe is lost too in this test, so only the next run can find out.
  await api(admin, "PATCH", `collections?company_id=eq.${c.id}`, { claimed_at: "2020-01-01" });
  await Promise.all([run(at("2032-09-10", "17:00")), run(at("2032-09-10", "17:00"))]);
  assert.deepEqual((await tries(c)).map((t) => t.state), ["done"]);
  await fake({ hold: false });
  assert.deepEqual((await payments(c)).map((p) => p.amount), [180000]);
  const [{ id }] = (await get(`collections?company_id=eq.${c.id}&select=id`));
  assert.equal((await fake()).intents.filter((i) => i.metadata.collection === id).length, 1, "one charge at Stripe");
});

test("after months without the server, one month is charged and the owner decides about the rest", async () => {
  const c = await monthly("2033-01-10");
  await run(at("2033-03-12"));
  assert.deepEqual(await invoices(c), [{ due_on: "2033-01-10", status: "held" }, { due_on: "2033-02-10", status: "held" }, { due_on: "2033-03-10", status: "paid" }]);
  assert.deepEqual([(await payments(c)).length, (await bill(c)).next_on], [1, "2033-04-10"]);
  assert.equal((await page(c)).invoices.some((i) => i.on === "2033-01-10"), false, "a held month isn't the client's business");
  const [a, b] = await invoices(c, "id");
  assert.ok((await rpc(ana, "invoice_decide", { p_id: a.id, p_what: "void" })).ok);
  assert.ok((await rpc(ana, "invoice_decide", { p_id: b.id, p_what: "transfer" })).ok);
  assert.match((await rpc(ana, "invoice_decide", { p_id: a.id, p_what: "charge" })).data.message, /already closed/);
  await run(at("2033-03-13"));
  assert.equal((await payments(c)).length, 1);
});

test("paused months are never charged, and ending stops after the next charge or right away", async () => {
  const c = await monthly("2020-01-10");
  assert.equal((await rpc(cy, "billing_pause", { p_company: c.id })).ok, false);
  assert.equal((await rpc(ben, "billing_pause", { p_company: c.id })).data.message, "Billing not found");
  assert.ok((await rpc(ana, "billing_pause", { p_company: c.id })).ok);
  assert.equal(await status(c), "paused");
  await run(at("2026-12-26"));
  assert.deepEqual(await invoices(c), []);
  const next = (await rpc(ana, "billing_resume", { p_company: c.id })).data;
  assert.ok(next >= new Date(Date.now() - 86_400_000).toISOString().slice(0, 10) && next.endsWith("-10"), next);
  assert.equal(await status(c), "active");
  assert.ok((await rpc(ana, "billing_end", { p_company: c.id, p_now: false })).ok);
  assert.match((await page(c)).terms.statement, /to charge this card \$1,800\.00 on \w+ 10, \d{4}\.$/);
  await rpc(ana, "billing_keep", { p_company: c.id });
  await rpc(ana, "billing_end", { p_company: c.id, p_now: false });
  await run(at(next));
  await run(at("2034-01-01"));
  assert.deepEqual(await invoices(c), [{ due_on: next, status: "paid" }], "one last charge");
  assert.deepEqual([(await bill(c)).status, await status(c)], ["ended", "ended"]);
  // They come back with a new quote.
  await paid(c, { lines: MONTH });
  assert.deepEqual([(await bill(c)).status, (await bill(c)).monthly, (await bill(c)).ending, await status(c)], ["active", 180000, false, "active"]);
  assert.ok((await rpc(ana, "billing_end", { p_company: c.id, p_now: true })).ok);
  assert.equal(await status(c), "ended");
});

test("a lower price starts by itself, a higher one only once the client agrees", async () => {
  const two = [line({}), line({ id: "b", name: "Ads", price: 60000 })];
  const c = await monthly("2034-02-10", { lines: two, tax_bp: 1000 });
  const set = (who, p_line, p_price) => rpc(who, "billing_price", { p_quote: c.quote.id, p_line, p_price });
  assert.equal((await set(cy, "a", 1)).ok, false);
  assert.equal((await set(ana, "a", 170000)).data, "changed");
  assert.equal((await bill(c)).monthly, 253000);
  assert.equal((await set(ana, "a", 200000)).data, "approval");
  assert.equal((await bill(c)).monthly, 253000, "the old price stays");
  let { change } = await page(c);
  assert.equal(change.statement, "I approve a new monthly total of $2,860.00 from February 10, 2034 until the agreement ends.");
  const { token } = await bill(c);
  const say = (who, more) => rpc(who, "bill_answer", { p_token: token, p_change: change.id, p_yes: true, p_statement: change.statement, p_name: "Ana Ruiz", ...more });
  assert.match((await say(ana)).data.message, /Only the client/);
  assert.match((await say(null, { p_statement: "Yes" })).data.message, /was updated/);
  assert.match((await say(null, { p_name: "" })).data.message, /Full name/);
  // A newer price replaces the one waiting.
  assert.equal((await set(ana, "a", 190000)).data, "approval");
  assert.match((await say(null)).data.message, /was updated/);
  ({ change } = await page(c));
  assert.ok((await say(null)).ok);
  assert.equal((await bill(c)).monthly, 275000);
  assert.equal((await say(null)).ok, false, "once");
  assert.equal((await set(ana, "b", null)).data, "changed");
  assert.match((await set(ana, "a", null)).data.message, /end billing instead/);
  assert.equal((await set(ana, "a", 210000)).data, "approval");
  ({ change } = await page(c));
  assert.ok((await say(null, { p_yes: false })).ok);
  await run(at("2034-02-10"));
  const [i] = await invoices(c, "amount,tax,lines");
  assert.deepEqual([i.amount, i.tax, i.lines.length], [209000, 19000, 1]);
});

test("refunds: part, the rest, never more, and pressing twice is one", async () => {
  const c = await monthly("2034-03-10");
  await run(at("2034-03-10"));
  const [p] = await payments(c);
  const give = (amount, id = crypto.randomUUID(), who = ana) => post("/api/billing", { refund: { id, payment: p.id, amount } }, who);
  assert.match((await give(100, undefined, cy)).data.error, /owner or admin/);
  assert.equal((await give(100, undefined, ben)).data.error, "Payment not found");
  assert.match((await give(180001)).data.error, /above the remaining/);
  const id = crypto.randomUUID();
  for (const r of await Promise.all([give(50000, id), give(50000, id)])) assert.equal(r.data.state, "done", JSON.stringify(r.data));
  assert.equal((await payments(c))[0].refunded, 50000);
  // The rest was already given back in Stripe's own dashboard, and we hadn't heard.
  const { intent } = (await api(admin, "GET", `payments?id=eq.${p.id}&select=intent`)).data[0];
  await fake({ hold: true });
  await fake({ refund: intent, amount: 130000 });
  // A message about the first refund that is still on its way tells us about this one too.
  assert.match((await give(130000)).data.error, /refused by Stripe|above the remaining/);
  assert.equal((await payments(c))[0].refunded, 180000);
  const kept = (await get(`payments?company_id=eq.${c.id}&select=amount,refunded`)).reduce((n, y) => n + y.amount - y.refunded, 0);
  assert.equal((await get(`companies?id=eq.${c.id}&select=paid_total`))[0].paid_total, kept, "what was given back doesn't count as paid");
  assert.match((await give(1)).data.error, /above the remaining/);
  assert.equal((await bill(c)).status, "active", "a refund doesn't end billing");
});

test("a new card with nothing owed is only saved, and a page left open gives way to the job", async () => {
  const c = await monthly("2034-04-10");
  assert.match((await page(c)).terms.statement, /^I authorize Agency A to charge this card \$1,800\.00 every month from April 10, 2034 until/);
  await newCard(c);
  assert.deepEqual([(await page(c)).card.last4, (await payments(c)).length], ["4444", 0]);
  await fake({ saved: "insufficient_funds" });
  await run(at("2034-04-10"));
  const { token } = await bill(c);
  const say = async () => post(`/api/bill/${token}`, { statement: (await page(c)).terms.statement });
  const all = await Promise.all([say(), say()]);
  assert.equal(new Set(all.map((r) => r.data.url)).size, 1, "two tabs, one page");
  assert.match((await rpc(ana, "invoice_decide", { p_id: (await invoices(c, "id"))[0].id, p_what: "cash" })).data.message, /in progress/);
  await fake({ saved: null });
  await run(at("2034-04-13"));
  assert.equal((await payments(c)).length, 0, "not while they may be paying");
  await api(admin, "PATCH", `collections?company_id=eq.${c.id}&state=eq.open`, { claimed_at: "2020-01-01", created_at: "2020-01-01" });
  await run(at("2034-04-13", "16:00"));
  assert.equal((await payments(c)).length, 1);
  assert.match(await (await card(all[0].data.url, "4242424242424242")).text(), /closed/);
});

test("signing makes a paid invoice, and links open only what they should", async () => {
  const c = await client();
  const q = await paid(c, { lines: BOTH, tax_bp: 825 });
  const { receipt } = await open(q);
  const inv = (await rpc(null, "invoice_open", { p_token: receipt.invoice })).data;
  assert.deepEqual([inv.status, inv.amount, inv.subtotal, inv.tax, inv.lines.length, inv.last4], ["paid", 248975, 230000, 18975, 2, "4242"]);
  const pdf = await fetch(`${APP}/i/${receipt.invoice}`);
  assert.equal(pdf.headers.get("content-type"), "application/pdf");
  assert.equal(Buffer.from(await pdf.arrayBuffer()).subarray(0, 5).toString(), "%PDF-");
  assert.equal((await fetch(`${APP}/i/${"0".repeat(64)}`)).status, 404);
  assert.equal((await rpc(null, "bill_open", { p_token: "0".repeat(64) })).data, null);
  assert.equal((await page(c)).mine, false);
  assert.equal((await page(c, ana)).mine, true);
  const once = await client();
  assert.equal((await open(await paid(once, { lines: ONCE }))).receipt.bill, null);
  for (const t of ["invoices", "collections", "billing_changes", "refunds"]) {
    assert.deepEqual((await api(ben, "GET", `${t}?select=id`)).data, [], t);
    assert.equal((await api(null, "GET", `${t}?select=id`)).ok, false, t);
    for (const method of ["PATCH", "DELETE"]) assert.equal((await api(ana, method, `${t}?workspace_id=eq.${ws}`, method === "PATCH" ? { workspace_id: ws } : undefined)).ok, false, `${method} ${t}`);
  }
  for (const who of [null, ana, ben]) for (const [fn, body] of [["billing_tick", {}], ["collect_next", {}], ["collect_settle", { p_id: c.id, p_account: "", p: {} }], ["collect_fail", { p_id: c.id, p_account: "", p_failure: "", p_hard: true }], ["collect_close", { p_id: c.id }], ["bill_start", { p_token: "", p_statement: "", p_way: "card", p_ip: "", p_browser: "" }], ["refund_wire", { p_id: c.id }], ["billing_close", { p_company: c.id, p_day: "2026-01-01" }], ["card_save", { p_company: c.id, p_ws: ws, p_account: "", p: {} }]]) assert.equal((await rpc(who, fn, body)).ok, false, fn);
});

test("Stripe disconnected: nothing is charged, and a new connection asks for a new card", async () => {
  const c = await monthly("2034-05-10");
  const account = (await fake()).sessions.at(-1).account;
  await fake({ tell: "account.application.deauthorized", account, object: { id: "ca_1", object: "application" } });
  await fake({ close: account });
  await run(at("2034-05-10"));
  assert.deepEqual(await invoices(c), [{ due_on: "2034-05-10", status: "open" }]);
  assert.equal((await post(`/api/bill/${(await bill(c)).token}`, { statement: (await page(c)).terms.statement })).data.error, "Online payment unavailable");
  await connect();
  await run(at("2034-05-11"));
  assert.equal((await tries(c)).length, 0, "the old card belongs to the old account");
  await newCard(c);
  assert.deepEqual((await invoices(c)).map((i) => i.status), ["paid"]);
  await signed(c, { lines: MONTH });
});
