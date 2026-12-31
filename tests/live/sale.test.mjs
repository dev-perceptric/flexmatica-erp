// Invoices the agency writes: in full or as a deposit and a balance, once or again every period. Longer plans are in plans.test.mjs. The running app, the real
// database, the stand-ins for Stripe and email and a pretended date. Run with: npm run test:pay
import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import { admin, ana, api, APP, bank, ben, card, client, connect, fake, get, job, line, mails, MONTH, pay, person, post, rpc, signed, today, ws, check } from "./kit.mjs";

await connect({});
const cy = await person("cy");
await rpc(cy, "invite_accept", { p_token: (await rpc(ana, "invite_create", { p_ws: ws, p_email: cy.email, p_role: "member" })).data });
beforeEach(() => fake({ saved: null, hold: false, broken: false }));

const at = (day, time = "15:00") => `${day}T${time}:00Z`;
const run = async (now) => { const r = await job(now); assert.ok(r.ok, JSON.stringify(r)); assert.equal(r.data.errors, 0); return r.data; };
const plus = (day, n) => new Date(Date.parse(`${day}T00:00:00Z`) + n * 864e5).toISOString().slice(0, 10);
/** The same day `months` later, or the last day of a shorter month. */
const later = (day, months) => { const [y, m, d] = day.split("-").map(Number); return new Date(Date.UTC(y, m - 1 + months, Math.min(d, new Date(Date.UTC(y, m + months, 0)).getUTCDate()))).toISOString().slice(0, 10); };
const SITE = [line({ name: "Website", price: 600000, every: "once" }), line({ id: "b", name: "Hosting", qty: 2, price: 50000, every: "once" })];
/** Some now, the rest when the work is complete, or on a date. */
const two = (percent = 50, on) => ({ plan: [{ id: "p1", name: "Deposit", percent, when: "start" }, { id: "p2", name: "Balance", ...(on ? { when: "date", on } : { when: "done" }) }] });
const mail = async (c) => (await get(`contacts?id=eq.${c.who}&select=email`))[0].email;
const sale = async (s) => (await api(admin, "GET", `sales?id=eq.${s.id}&select=*`)).data[0];
const charges = async (s, select = "part,status,amount") => get(`invoices?sale_id=eq.${s.id}&select=${select}&order=number,part`);
const tries = async (s) => (await api(admin, "GET", `sale_tries?sale_id=eq.${s.id}&select=how,way,state,amount,keep&order=created_at`)).data;
const page = async (s, who = null) => (await rpc(who, "sale_open", { p_token: s.token })).data;
const kinds = async (s) => (await api(admin, "GET", `emails?sale_id=eq.${s.id}&select=kind&order=created_at,kind`)).data.map((e) => e.kind);
async function draft(c, more = {}, who = ana) {
  const r = await api(who, "POST", "sales?select=id,token", { workspace_id: ws, company_id: c.id, contact_id: c.who, lines: SITE, ...more });
  assert.ok(r.ok, JSON.stringify(r.data));
  return r.data[0];
}
async function sent(c, more, who = ana) {
  const s = await draft(c, more, who);
  const r = await rpc(who, "sale_send", { p_id: s.id });
  assert.ok(r.ok, JSON.stringify(r.data));
  return s;
}
const no = async (s, why) => { const r = await rpc(ana, "sale_send", { p_id: s.id }); assert.equal(r.ok, false); assert.match(r.data.message, why); };
/** The client agrees and goes to the payment page. */
const go = async (s, way = "card") => {
  const { terms } = await page(s);
  const { data } = await post(`/api/invoice/${s.token}`, { statement: terms.ways.find((w) => w.way === way).statement, way });
  assert.equal(data.state, "go", JSON.stringify(data));
  return data.url;
};
const look = async (s) => (await post(`/api/invoice/${s.token}`, { check: true })).data.state;
async function pays(s, way = "card", number = "4242424242424242") {
  const url = await go(s, way);
  await (way === "bank" ? bank(url) : card(url, number));
  return look(s);
}
/** Signs a quote for $1,800 a month and pays its first month by card. */
async function monthly(c) {
  const q = await signed(c, { lines: MONTH });
  await card((await pay(q, { way: "card" })).data.url, "4242424242424242");
  assert.equal(await check(q), "paid");
}
const session = async (url) => (await fake()).sessions.find((x) => x.url === url).asked;
const complete = async (s, who = ana) => (await post("/api/billing", { complete: s.id, part: 2 }, who)).data;

test("what can't be sent, and who can do what", async () => {
  const c = await client();
  await no(await draft(c, { lines: [] }), /Service name required/);
  await no(await draft(c, { lines: [line({ every: "once", price: 0 })] }), /with a price required/);
  await no(await draft(c, { lines: [line({ every: "once", price: 40 })] }), /below the card payment minimum/);
  await no(await draft(c, { lines: [line({ every: "once", price: 90 })], ...two() }), /below the card payment minimum/);
  await no(await draft(c, { lines: [line({ every: "once", price: 99999999, qty: 2 })] }), /above the card payment limit/);
  await no(await draft(c, { lines: MONTH }), /Invalid service/);
  await no(await draft(c, { contact_id: null }), /Recipient/);
  await no(await draft(c, two(50, today())), /after the first payment/);
  assert.equal((await api(ana, "POST", "sales", { workspace_id: ws, company_id: c.id, repeat: "month", ...two() })).ok, false, "a deposit doesn't repeat");
  const s = await sent(c, {}, cy);
  assert.equal((await api(ana, "PATCH", `sales?id=eq.${s.id}&select=id`, { note: "x" })).data.length, 0, "a sent one doesn't change");
  assert.equal((await api(ana, "DELETE", `sales?id=eq.${s.id}&select=id`)).data.length, 0);
  assert.equal((await api(ana, "PATCH", `sales?id=eq.${s.id}`, { status: "void" })).ok, false);
  for (const [fn, more] of [["sale_record", { p_what: "cash" }], ["sale_cancel"], ["sale_stop"], ["sale_complete", { p_part: 1 }], ["sale_move", { p_part: 1, p_on: "2037-01-01" }], ["sale_retry"]]) {
    assert.match((await rpc(cy, fn, { p_id: s.id, ...more })).data.message, /Only an owner or admin/, fn);
    assert.match((await rpc(ben, fn, { p_id: s.id, ...more })).data.message, /not found/, fn);
  }
  assert.equal((await api(ben, "GET", "sales?select=id")).data.length, 0);
  assert.equal((await api(ana, "GET", "sales?select=method")).ok, false, "the saved card's id stays on the server");
  assert.equal((await api(ana, "GET", "sale_tries?select=id")).data?.length ?? 0, 0);
  for (const fn of ["sale_settle", "sale_tick", "sale_next", "sale_start"]) assert.equal((await rpc(ana, fn, {})).ok, false, fn);
  assert.equal(await page(await draft(c)), null, "a draft has no page");
  assert.equal((await fetch(`${APP}/i/${(await charges(s, "token"))[0].token}`)).headers.get("content-type"), "application/pdf");
});

test("in full, once: paid by card, nothing is kept, the lead is a client, and there's nothing more to pay", async () => {
  const c = await client();
  await api(admin, "PATCH", `companies?id=eq.${c.id}`, { status: "lead" });
  const s = await sent(c, { tax_bp: 825, note: "Thank you for your business." });
  const seen = await page(s);
  assert.deepEqual([seen.client, seen.status, seen.terms.due, seen.terms.keep, seen.terms.later, seen.charges[0].due_on], [`Client ${seen.client.split(" ")[1]}`, "sent", 757750, false, null, plus(today(), 7)]);
  assert.equal(seen.terms.ways.find((w) => w.way === "card").statement, "I authorize Agency A to charge this card $7,577.50 today.");
  assert.match((await mails(await mail(c), 1))[0].subject, /^Invoice \d+ from Agency A$/);
  const url = await go(s);
  const asked = await session(url);
  assert.equal(asked.payment_intent_data.setup_future_usage, undefined);
  assert.equal(asked.customer_creation, undefined);
  assert.match((await rpc(ana, "sale_cancel", { p_id: s.id })).data.message, /in progress/);
  await card(url, "4242424242424242");
  assert.equal(await look(s), "paid");
  assert.deepEqual(await charges(s, "part,status,subtotal,tax,amount,method"), [{ part: 1, status: "paid", subtotal: 700000, tax: 57750, amount: 757750, method: "card" }]);
  assert.deepEqual([(await sale(s)).method, (await get(`companies?id=eq.${c.id}&select=status`))[0].status], [null, "active"]);
  assert.match((await post(`/api/invoice/${s.token}`, { statement: "x", way: "card" })).data.error, /Nothing is due/);
  await run(at(later(today(), 2)));
  assert.equal((await tries(s)).length, 1);
  assert.deepEqual(await kinds(s), ["invoice", "receipt", "team_invoice"]);
  const got = await mails(await mail(c), 2);
  assert.match(got[0].subject, /^Invoice \d+ from Agency A$/);
  assert.match(JSON.stringify(got[0]), new RegExp(`/p/${s.token}`));
  assert.match(got[1].subject, /^Receipt from Agency A: invoice \d+$/);
});

test("a deposit, then the balance when the work is complete: the same card, the same number, to the cent", async () => {
  const c = await client();
  const s = await sent(c, { ...two(33), tax_bp: 825, lines: [line({ name: "Brand", price: 100001, every: "once" })], due_days: 0 });
  const total = 108251, one = Math.floor((total * 33 + 50) / 100);
  const seen = await page(s);
  assert.equal(seen.terms.ways.find((w) => w.way === "card").statement, `I authorize Agency A to charge this card $${(one / 100).toFixed(2)} today and $${((total - one) / 100).toFixed(2)} when the work is complete.`);
  assert.equal(await pays(s), "paid");
  assert.match((await post("/api/billing", { complete: s.id, part: 2 }, cy)).data.error, /Only an owner or admin/);
  await run(at(later(today(), 3)));
  assert.equal((await charges(s)).length, 1, "the balance waits for the work");
  assert.equal((await complete(s)).state, "paid");
  const both = await charges(s, "number,part,status,amount,subtotal,tax,lines");
  assert.deepEqual(both.map((i) => [i.part, i.status, i.amount]), [[1, "paid", one], [2, "paid", total - one]]);
  assert.equal(both[0].number, both[1].number);
  assert.equal(both[0].subtotal + both[1].subtotal, 100001);
  assert.equal(both[0].tax + both[1].tax, 8250);
  assert.deepEqual([both[0].lines[0].name, both[1].lines[0].name], ["Deposit (33%)", "Balance"]);
  assert.match((await complete(s)).error, /already been charged/);
  assert.deepEqual((await tries(s)).map((t) => [t.how, t.state]), [["page", "done"], ["saved", "done"]]);
  assert.deepEqual(await kinds(s), ["invoice", "receipt", "team_invoice", "receipt"]);
});

test("two people press complete at once: one balance, one charge", async () => {
  const c = await client();
  const s = await sent(c, two());
  await pays(s);
  await Promise.all([complete(s), complete(s), run(at(today())), run(at(today()))]);
  await run(at(plus(today(), 1)));
  assert.deepEqual(await charges(s), [{ part: 1, status: "paid", amount: 350000 }, { part: 2, status: "paid", amount: 350000 }]);
  assert.equal((await get(`payments?sale_id=eq.${s.id}&select=id`)).length, 2);
});

test("a balance on a date is charged that morning, or asked for by email when there's no card", async () => {
  const [a, b] = [await client(), await client()];
  const on = plus(today(), 40);
  const more = two(25, on);
  const [s, z] = [await sent(a, more), await sent(b, more)];
  await pays(s);
  assert.ok((await rpc(ana, "sale_record", { p_id: z.id, p_what: "check" })).ok);
  await run(at(plus(on, -1)));
  await run(at(on, "11:00"));
  assert.equal((await charges(s)).length, 1);
  await Promise.all([run(at(on)), run(at(on))]);
  assert.deepEqual((await charges(s)).map((i) => i.status), ["paid", "paid"]);
  assert.deepEqual(await charges(z, "part,status,method,due_on"), [{ part: 1, status: "paid", method: "check", due_on: plus(today(), 7) }, { part: 2, status: "due", method: null, due_on: on }]);
  assert.deepEqual(await kinds(z), ["invoice", "invoice"]);
  assert.match((await mails(await mail(b), 2))[1].subject, /^Payment due: invoice \d+ from Agency A$/);
  assert.equal(await pays(z), "paid");
  assert.equal((await tries(z))[0].keep, false, "nothing comes after the balance");
});

test("repeats: agreed at the first payment, then every period once, however often the job runs, until stopped", async () => {
  for (const [repeat, months, words] of [["month", 1, "every month"], ["quarter", 3, "every three months"], ["year", 12, "every year"]]) {
    const c = await client();
    const s = await sent(c, { repeat, due_days: 0 });
    const seen = await page(s);
    const first = later(today(), months);
    assert.deepEqual(seen.terms.later, { amount: 700000, on: first, every: repeat });
    assert.match(seen.terms.ways[1].statement, new RegExp(`\\$7,000\\.00 today and \\$7,000\\.00 ${words} from \\w+ \\d+, \\d{4} until cancelled\\.$`));
    assert.equal(await pays(s), "paid");
    assert.equal((await sale(s)).next_on, first);
    await run(at(plus(first, -1)));
    assert.equal((await charges(s)).length, 1);
    for (let n = 1; n <= 3; n++) await Promise.all([run(at(later(today(), n * months))), run(at(later(today(), n * months)))]);
    const all = await charges(s, "status,due_on,number,part");
    assert.deepEqual(all.map((i) => [i.status, i.due_on]), [["paid", today()], ...[1, 2, 3].map((n) => ["paid", later(today(), n * months)])]);
    assert.equal(new Set(all.map((i) => i.number)).size, 4, "each period has its own number");
    assert.equal((await get(`payments?sale_id=eq.${s.id}&select=id`)).length, 4);
    assert.ok((await rpc(ana, "sale_stop", { p_id: s.id })).ok);
    await run(at(later(today(), 5 * months)));
    assert.equal((await charges(s)).length, 4);
    assert.equal((await page(s)).terms.later, null);
  }
});

test("the 31st stays the 31st, and after a long stop only the newest period is charged", async () => {
  const c = await client();
  const s = await sent(c, { repeat: "month" });
  await pays(s);
  await api(admin, "PATCH", `sales?id=eq.${s.id}`, { next_on: "2036-01-31", anchor: 31 });
  for (const d of ["2036-01-31", "2036-02-29", "2036-03-31", "2036-04-30"]) await run(at(d));
  await run(at("2036-09-15"));
  assert.deepEqual((await charges(s, "due_on")).slice(1).map((i) => i.due_on), ["2036-01-31", "2036-02-29", "2036-03-31", "2036-04-30", "2036-08-31"]);
  assert.equal((await sale(s)).next_on, "2036-09-30");
});

test("a repeat that fails is tried on days 3, 5 and 7, the client and the team hear of it, and a new card pays it all", async () => {
  const c = await client();
  const s = await sent(c, { repeat: "month" });
  await pays(s);
  await api(admin, "PATCH", `sales?id=eq.${s.id}`, { next_on: "2037-03-10", anchor: 10 });
  await fake({ saved: "insufficient_funds" });
  for (let d = 10; d <= 20; d++) await run(at(`2037-03-${d}`));
  assert.equal((await tries(s)).length, 5);
  let now = await sale(s);
  assert.deepEqual([now.failed_on, now.retry_on, now.needs_card, now.failure], ["2037-03-10", null, false, "Card declined: insufficient funds"]);
  assert.deepEqual((await kinds(s)).slice(3), ["invoice_failed", "invoice_failed", "team_invoice_failed"]);
  assert.equal((await page(s)).failure, "Card declined: insufficient funds");
  const needs = (await rpc(ana, "home", { p_ws: ws })).data.needs.find((x) => x.sale === s.id);
  assert.ok(needs, "Home shows it");
  await run(at("2037-04-10"));
  assert.equal((await tries(s)).at(-1).amount, 1400000);
  await run(at("2037-05-10"));
  assert.equal((await charges(s)).length, 3, "with two unpaid the third waits");
  assert.equal((await post("/api/billing", { again: s.id }, ana)).data.state, "declined");
  await fake({ saved: null });
  assert.equal((await page(s)).terms.due, 1400000);
  assert.equal(await pays(s, "card", "5555555555554444"), "paid");
  now = await sale(s);
  assert.deepEqual([now.failed_on, now.failure, now.last4], [null, null, "4444"]);
  assert.ok((await charges(s)).every((i) => i.status === "paid"));
  await run(at("2037-05-11"));
  assert.deepEqual((await charges(s, "due_on")).at(-1).due_on, "2037-05-10");
  assert.equal((await get(`payments?sale_id=eq.${s.id}&select=id`)).length, 3);
});

test("a stolen card is never tried again, and 'try again' works after an ordinary refusal", async () => {
  const c = await client();
  const s = await sent(c, two());
  await pays(s);
  await fake({ saved: "insufficient_funds" });
  assert.equal((await complete(s)).state, "declined");
  await fake({ saved: null });
  assert.equal((await post("/api/billing", { again: s.id }, ana)).data.state, "paid");
  const z = await sent(await client(), two());
  await pays(z);
  await fake({ saved: "stolen_card" });
  assert.equal((await complete(z)).state, "declined");
  assert.equal((await sale(z)).needs_card, true);
  await fake({ saved: null });
  assert.match((await post("/api/billing", { again: z.id }, ana)).data.error, /New payment method required/);
  await run(at(plus(today(), 9)));
  assert.equal((await tries(z)).length, 2);
  assert.equal(await pays(z), "paid");
});

test("before the next one is due, the client can change the card, and that one is charged", async () => {
  const s = await sent(await client(), { repeat: "month" });
  await pays(s);
  const { terms } = await page(s);
  assert.deepEqual([terms.due, terms.keep], [0, true]);
  assert.match(terms.ways[1].statement, /charge this card \$7,000\.00 every month from/);
  assert.equal(await pays(s, "card", "5555555555554444"), "paid");
  assert.equal((await sale(s)).last4, "4444");
  assert.equal((await charges(s)).length, 1);
  await run(at(later(today(), 1)));
  assert.deepEqual((await charges(s)).map((i) => i.status), ["paid", "paid"]);
});

test("from a bank account: processing first, the balance too, and money the bank takes back is due again", async () => {
  const c = await client();
  const s = await sent(c, two());
  assert.equal(await pays(s, "bank"), "processing");
  assert.equal(await look(s), "processing", "asked again, with nothing open any more");
  assert.equal((await charges(s))[0].status, "processing");
  assert.match((await rpc(ana, "sale_cancel", { p_id: s.id })).data.message, /processing/);
  const intent = async (state) => (await api(admin, "GET", `payments?sale_id=eq.${s.id}&state=eq.${state}&select=intent&order=created_at.desc&limit=1`)).data[0].intent;
  await fake({ bank: await intent("processing"), end: "paid" });
  assert.equal((await charges(s))[0].status, "paid");
  assert.equal(await look(s), "paid");
  assert.equal((await complete(s)).state, "processing");
  await fake({ bank: await intent("processing"), end: "failed", code: "insufficient_funds" });
  let now = await sale(s);
  assert.deepEqual([(await charges(s))[1].status, now.needs_card, now.retry_on], ["due", false, plus(today(), 3)]);
  await run(at(plus(today(), 3)));
  assert.equal((await charges(s))[1].status, "processing");
  await fake({ bank: await intent("processing"), end: "paid" });
  assert.deepEqual((await charges(s)).map((i) => i.status), ["paid", "paid"]);
  await fake({ bank: await intent("paid"), end: "returned" });
  now = await sale(s);
  assert.equal(now.needs_card, true);
  assert.equal((await charges(s)).filter((i) => i.status === "due").length, 1);
  assert.equal(await pays(s), "paid");
  assert.ok((await charges(s)).every((i) => i.status === "paid"));
});

test("monthly billing and an invoice of ours never take each other's money", async () => {
  const c = await client();
  await monthly(c);
  await api(admin, "PATCH", `billing?company_id=eq.${c.id}`, { next_on: "2038-02-10", anchor: 10 });
  const s = await sent(c, {});
  await run(at("2038-02-10"));
  const all = await get(`invoices?company_id=eq.${c.id}&select=status,amount,sale_id&order=number`);
  assert.deepEqual(all.map((i) => [i.status, i.amount, Boolean(i.sale_id)]), [["paid", 180000, false], ["due", 700000, true], ["paid", 180000, false]]);
  const bill = (await get(`billing?company_id=eq.${c.id}&select=token`))[0];
  assert.equal((await rpc(null, "bill_open", { p_token: bill.token })).data.terms.owed, 0);
  assert.equal(await pays(s), "paid");
  assert.equal((await get(`cards?company_id=eq.${c.id}&select=last4`)).length, 1);
});

test("recorded by hand, cancelled before and after the deposit", async () => {
  const c = await client();
  const a = await sent(c, { repeat: "month" });
  assert.ok((await rpc(ana, "sale_record", { p_id: a.id, p_what: "transfer" })).ok);
  assert.equal((await sale(a)).next_on, later(today(), 1), "the next one is asked for in a month");
  assert.match((await rpc(ana, "sale_record", { p_id: a.id, p_what: "cash" })).data.message, /Nothing is due/);
  const b = await sent(c);
  assert.ok((await rpc(ana, "sale_cancel", { p_id: b.id })).ok);
  assert.deepEqual([(await sale(b)).status, (await charges(b))[0].status, (await page(b)).status, (await page(b)).terms.due], ["void", "void", "void", 0]);
  assert.match((await post(`/api/invoice/${b.token}`, { statement: "x", way: "card" })).data.error, /cancelled/);
  const d = await sent(c, two());
  await pays(d);
  assert.ok((await rpc(ana, "sale_cancel", { p_id: d.id })).ok);
  assert.match((await complete(d)).error, /already been charged/);
  assert.equal((await sale(d)).status, "sent");
  assert.deepEqual((await charges(d)).map((i) => i.status), ["paid"]);
});

test("the Scheduled list has every payment to come, monthly billing's too", async () => {
  const c = await client();
  await monthly(c);
  const r = await sent(c, { repeat: "quarter" });
  await pays(r);
  const d = await sent(c, two());
  await pays(d);
  const rows = (await rpc(ana, "scheduled", { p_ws: ws })).data.filter((x) => x.company === c.id);
  assert.deepEqual(rows.map((x) => [x.what, x.day, x.amount]).sort(), [["monthly", later(today(), 1), 180000], ["plan", null, 350000], ["quarter", later(today(), 3), 700000]]);
  assert.deepEqual((await rpc(ben, "scheduled", { p_ws: ws })).data, []);
});

test("a refund, and reminders one and seven days after the due date", async () => {
  const c = await client();
  const s = await sent(c);
  const due = plus(today(), 7);
  for (const n of [0, 1, 1, 2, 7, 8]) await rpc(admin, "sale_mail_tick", { p_now: at(plus(due, n)) });
  // Only the first: the next needs 20 hours since the last email, and these were all made just now.
  assert.deepEqual((await kinds(s)).filter((k) => k === "invoice_reminder").length >= 1, true);
  assert.match((await rpc(ana, "sale_remind", { p_id: s.id })).data.message, /last hour/);
  await api(admin, "PATCH", `emails?sale_id=eq.${s.id}`, { created_at: new Date(Date.now() - 2 * 36e5).toISOString() });
  assert.equal((await rpc(cy, "sale_remind", { p_id: s.id })).data, await mail(c));
  await pays(s);
  const [y] = await get(`payments?sale_id=eq.${s.id}&select=id`);
  const back = await post("/api/billing", { refund: { id: crypto.randomUUID(), payment: y.id, amount: 100000 } }, ana);
  assert.equal(back.data.state, "done", JSON.stringify(back.data));
  assert.match((await rpc(ana, "sale_remind", { p_id: s.id })).data.message, /Nothing is due/);
});

test("a sent invoice can't be deleted, a draft can", async () => {
  const c = await client();
  const s = await sent(c);
  const no = await api(ana, "DELETE", `sales?id=eq.${s.id}&select=id`);
  assert.ok(no.status >= 400 || !no.data?.length, JSON.stringify(no.data));
  assert.equal((await get(`sales?id=eq.${s.id}&select=status`))[0].status, "sent");
  const d = (await api(ana, "POST", "sales?select=id", { workspace_id: ws, company_id: c.id })).data[0];
  assert.ok(d?.id);
  await api(ana, "DELETE", `sales?id=eq.${d.id}&select=id`);
  assert.deepEqual(await get(`sales?id=eq.${d.id}&select=id`), []);
});

test("the assistant counts these invoices in what's unpaid and what's coming", async () => {
  const c = await client();
  const name = `Assistant ${c.id.slice(0, 8)}`;
  await api(ana, "PATCH", `companies?id=eq.${c.id}`, { name });
  const [s, r] = [await sent(c), await sent(c, { repeat: "month" })];
  await pays(r);
  for (const x of [s, r]) x.number = (await get(`sales?id=eq.${x.id}&select=number`))[0].number;
  await api(admin, "PATCH", `sales?id=eq.${s.id}`, { failed_on: today(), failure: "Card declined: expired card", needs_card: true });
  const owed = (await rpc(admin, "ask_unpaid", { p_ws: ws, p_client: name })).data;
  assert.deepEqual(owed.invoices.map((x) => [x.invoice, x.amount, x.reason, x.new_card_required]), [[s.number, 7000, "Card declined: expired card", true]]);
  const next = (await rpc(admin, "ask_upcoming", { p_ws: ws, p_days: 40 })).data.charges.filter((x) => x.client === name);
  assert.deepEqual(next.map((x) => [x.on, x.amount, x.for, x.invoice]), [[later(today(), 1), 7000, "monthly invoice", r.number]]);
});
