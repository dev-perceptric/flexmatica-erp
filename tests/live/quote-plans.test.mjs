// Payment plans on a quote: signing agrees to every payment and pays the first, and the rest is an invoice that charges by
// itself. The running app, the real database and the stand-ins for Stripe and email. Run with: npm run test:pay
import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import { admin, ana, api, BOTH, bank, card, check, client, connect, fake, get, job, line, nextMonth, open, pay, post, rpc, signed, today, ws } from "./kit.mjs";

await connect({});
beforeEach(() => fake({ saved: null, hold: false, broken: false }));

const plus = (day, n) => new Date(Date.parse(`${day}T00:00:00Z`) + n * 864e5).toISOString().slice(0, 10);
const words = (day) => new Date(`${day}T00:00:00Z`).toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric", timeZone: "UTC" });
const run = async (day) => { const r = await job(`${day}T15:00:00Z`); assert.ok(r.ok); assert.equal(r.data.errors, 0); };
const SITE = [line({ id: "w", name: "Website", price: 1000000, every: "once" })];
const HALF = [{ id: "p1", name: "Deposit", percent: 50, when: "start" }, { id: "p2", name: "Balance", when: "done" }];
const DATED = [{ id: "p1", name: "Deposit", percent: 30, when: "start" }, { id: "p2", name: "Second", percent: 30, when: "days", n: 30 }, { id: "p3", name: "Launch", when: "done" }];
const make = async (c, more) => (await api(ana, "POST", "quotes?select=id,token,number", { workspace_id: ws, company_id: c.id, contact_id: c.who, title: "Site", lines: SITE, plan: HALF, ...more })).data[0];
const refused = async (more, why) => { const r = await rpc(ana, "quote_send", { p_id: (await make(await client(), more)).id }); assert.equal(r.ok, false, `expected ${why}`); assert.match(r.data.message, why); };
const sale = async (q) => (await api(admin, "GET", `sales?quote_id=eq.${q.id}&select=*`)).data[0];
const parts = async (s) => get(`invoices?sale_id=eq.${s.id}&status=neq.void&select=part,status,amount&order=part`);
const billed = async (c) => get(`invoices?company_id=eq.${c.id}&status=neq.void&select=amount,status,sale:sales(quote_id),quote_id,period_to&order=number,part`);
const bankSays = async (c, state, end, code) => fake({ bank: (await api(admin, "GET", `payments?company_id=eq.${c.id}&state=eq.${state}&select=intent&order=created_at.desc&limit=1`)).data[0].intent, end, code });
const complete = async (s, part) => (await post("/api/billing", { complete: s.id, part }, ana)).data;
async function buy(q, { way = "card", number = "4242424242424242" } = {}) {
  const { data } = await pay(q, { way });
  if (data.state !== "go") return data.state;
  await (way === "bank" ? bank(data.url) : card(data.url, number));
  return check(q);
}

test("a plan nobody could agree to can't be sent", async () => {
  await refused({ plan: [HALF[0], { ...HALF[1], name: " " }] }, /Payment name required/);
  await refused({ plan: [HALF[0], { id: "p2", name: "b", when: "date", on: null }] }, /Payment date required/);
  await refused({ plan: [HALF[0], { id: "p2", name: "b", when: "date", on: today() }] }, /Payment date in the past/);
  await refused({ plan: [{ id: "p1", name: "a", amount: 1000000, when: "start" }, HALF[1]] }, /above the total/);
  const packages = [["b", "Basic"], ["p", "Premium"]].map(([id, name]) => ({ id, name, text: "", best: id === "p" }));
  const lines = [["b", 300000], ["p", 900000]].map(([id, price]) => line({ id: `${id}1`, name: "Website", price, every: "once", package: id, optional: true }));
  await refused({ packages, lines, plan: [{ id: "p1", name: "a", amount: 500000, when: "start" }, HALF[1]] }, /above the total/);
  // All of it optional: it has to work for the smallest one they can add.
  await refused({ lines: [line({}), line({ id: "o", name: "Logo", price: 40000, every: "once", optional: true })], plan: [{ id: "p1", name: "a", amount: 40000, when: "start" }, HALF[1]] }, /above the total/);
});

test("one project in three payments: the first now, the second by itself, the last when the work is complete", async () => {
  const c = await client();
  const q = await signed(c, { title: "Site", lines: SITE, plan: DATED, tax_bp: 1000 });
  assert.deepEqual([q.terms.due, q.terms.month, q.terms.plan.map((p) => [p.part, p.name, p.amount, p.on])], [330000, 0, [[2, "Second", 330000, plus(today(), 30)], [3, "Launch", 440000, null]]]);
  assert.equal(q.terms.ways.find((w) => w.way === "card").statement, `I authorize Agency A to charge this card $3,300.00 today, $3,300.00 on ${words(plus(today(), 30))} and $4,400.00 when the work is complete.`);
  assert.equal(await buy(q), "paid");
  const s = await sale(q);
  assert.deepEqual([s.status, s.last4, s.next_on, s.company_id], ["sent", "4242", plus(today(), 30), c.id]);
  assert.deepEqual(await parts(s), [{ part: 1, status: "paid", amount: 330000 }]);
  const { receipt } = await open(q);
  assert.deepEqual([receipt.amount, receipt.state, receipt.sale, receipt.bill, receipt.owed, receipt.plan.map((p) => p.state)], [330000, "paid", s.token, null, null, ["paid", "coming", "coming"]]);
  assert.ok(receipt.invoice);
  // No monthly billing comes out of it.
  assert.deepEqual(await get(`billing?company_id=eq.${c.id}&select=status`), []);
  assert.deepEqual(await get(`deals?company_id=eq.${c.id}&select=monthly,amount,stage`), [{ monthly: null, amount: 11000, stage: "won" }]);
  await run(plus(today(), 30));
  assert.deepEqual((await parts(s)).map((i) => i.status), ["paid", "paid"]);
  assert.equal((await complete(s, 3)).state, "paid");
  assert.deepEqual(await parts(s), [330000, 330000, 440000].map((amount, i) => ({ part: i + 1, status: "paid", amount })));
  assert.deepEqual((await open(q)).receipt.plan.map((p) => p.state), ["paid", "paid", "paid"]);
});

test("a retainer and a project: one payment today, then each on its own", async () => {
  const c = await client();
  const q = await signed(c, { lines: [line({}), ...SITE], plan: HALF });
  assert.equal(q.terms.due, 680000);
  assert.equal(q.terms.ways.find((w) => w.way === "card").statement, `I authorize Agency A to charge this card $6,800.00 today, $5,000.00 when the work is complete and $1,800.00 every month from ${words(nextMonth())} until the agreement ends.`);
  assert.equal(await buy(q), "paid");
  const s = await sale(q);
  const all = await billed(c);
  assert.deepEqual(all.map((i) => [i.amount, i.status, Boolean(i.quote_id), Boolean(i.sale)]).sort((a, b) => a[0] - b[0]), [[180000, "paid", true, false], [500000, "paid", false, true]]);
  assert.equal((await get(`payments?company_id=eq.${c.id}&select=amount`)).length, 1);
  assert.deepEqual(await get(`billing?company_id=eq.${c.id}&select=monthly,next_on`), [{ monthly: 180000, next_on: nextMonth() }]);
  const { receipt } = await open(q);
  assert.deepEqual([receipt.amount, receipt.monthly, Boolean(receipt.bill), receipt.sale], [680000, 180000, true, s.token]);
  await run(nextMonth());
  assert.deepEqual((await get(`payments?company_id=eq.${c.id}&select=amount&order=created_at`)).map((p) => p.amount), [680000, 180000]);
  assert.deepEqual((await parts(s)).map((i) => i.part), [1]);
  assert.equal((await complete(s, 2)).state, "paid");
});

test("percentages follow the package and the extras they pick", async () => {
  const packages = [["b", "Basic"], ["p", "Premium"]].map(([id, name]) => ({ id, name, text: "", best: id === "p" }));
  const lines = [...[["b", 300000], ["p", 900000]].map(([id, price]) => line({ id: `${id}1`, name: `Website ${id}`, price, every: "once", package: id, optional: true })), line({ id: "x", name: "Copy", price: 100000, every: "once", optional: true })];
  const q = await signed(await client(), { lines, packages, plan: HALF }, ["b", "x"]);
  assert.deepEqual([q.terms.due, q.terms.plan[0].amount], [200000, 200000]);
  assert.equal(await buy(q), "paid");
  const s = await sale(q);
  assert.deepEqual(s.lines.map((l) => [l.name, l.optional, l.package]), [["Website b", false, undefined], ["Copy", false, undefined]]);
  // Without the optional project there is nothing to split.
  const none = await signed(await client(), { lines: [line({}), line({ id: "o", name: "Logo", price: 40000, every: "once", optional: true })], plan: HALF });
  assert.deepEqual([none.terms.due, none.terms.plan], [180000, []]);
  assert.equal(await buy(none), "paid");
  assert.equal(await sale(none), undefined);
  assert.equal((await open(none)).receipt.plan, null);
});

test("signed late: a planned day that passed is the next day", async () => {
  const c = await client();
  const q = await make(c, { plan: [HALF[0], { id: "p2", name: "Balance", when: "date", on: plus(today(), 3) }] });
  assert.ok((await rpc(ana, "quote_send", { p_id: q.id })).ok);
  assert.equal((await open(q)).plan[1].on, plus(today(), 3));
  // As if it had been sent a while ago.
  const r = await rpc(null, "pay_preview", { p_token: q.token, p_picked: [] });
  assert.equal(r.data.plan[0].on, plus(today(), 3));
});

test("a client who already pays monthly: the saved card, the first payment, and the month joins later", async () => {
  const c = await client();
  await buy(await signed(c, { lines: [line({})] }));
  const q = await signed(c, { lines: [line({ id: "n", name: "Ads", price: 50000 }), ...SITE], plan: HALF });
  assert.deepEqual([q.terms.way, q.terms.due, q.terms.monthly, q.terms.joins], ["saved", 500000, 230000, true]);
  assert.equal(await buy(q, { way: "saved" }), "paid");
  const s = await sale(q);
  assert.deepEqual([s.last4, Boolean(s.method), Boolean(s.customer)], ["4242", true, true]);
  assert.equal((await complete(s, 2)).state, "paid");
  assert.equal((await get(`billing?company_id=eq.${c.id}&select=monthly`))[0].monthly, 230000);
});

test("the first payment from a bank account that fails is due on the invoice, and tried again", async () => {
  const c = await client();
  const q = await signed(c, { lines: SITE, plan: HALF });
  assert.equal(await buy(q, { way: "bank" }), "processing");
  assert.equal((await open(q)).receipt.state, "processing");
  await bankSays(c, "processing", "failed", "insufficient_funds");
  const { receipt } = await open(q);
  const s = await sale(q);
  assert.deepEqual([receipt.state, receipt.owed, receipt.sale], ["unpaid", "sale", s.token]);
  assert.deepEqual(await parts(s), [{ part: 1, status: "due", amount: 500000 }]);
  assert.equal(s.retry_on, plus(today(), 3));
  await run(plus(today(), 3));
  assert.equal((await parts(s))[0].status, "processing");
});

test("a refused bank payment for a month and a plan is owed for both, each in its own place", async () => {
  const c = await client();
  const q = await signed(c, { lines: [line({}), ...SITE], plan: HALF });
  assert.equal(await buy(q, { way: "bank" }), "processing");
  assert.deepEqual((await billed(c)).map((i) => i.status), ["processing", "processing"]);
  await bankSays(c, "processing", "failed", "insufficient_funds");
  assert.deepEqual((await billed(c)).map((i) => [i.amount, i.status]).sort((a, b) => a[0] - b[0]), [[180000, "open"], [500000, "due"]]);
  assert.equal((await open(q)).receipt.owed, "bill");
  await run(plus(today(), 3));
  assert.deepEqual((await billed(c)).map((i) => i.status), ["processing", "processing"]);
  const both = await get(`payments?company_id=eq.${c.id}&state=eq.processing&select=amount&order=amount`);
  assert.deepEqual(both.map((p) => p.amount), [180000, 500000]);
});

test("the rest can be paid early on the invoice, and a copy of the plan stays on the signed quote", async () => {
  const c = await client();
  const q = await signed(c, { lines: SITE, plan: DATED });
  await buy(q);
  const s = await sale(q);
  const { terms } = (await rpc(null, "sale_open", { p_token: s.token })).data;
  assert.equal(terms.early.due, 700000);
  const { data } = await post(`/api/invoice/${s.token}`, { statement: terms.early.ways.find((w) => w.way === "card").statement, way: "card", early: true });
  await card(data.url, "4242424242424242");
  assert.equal((await post(`/api/invoice/${s.token}`, { check: true })).data.state, "paid");
  assert.deepEqual((await open(q)).receipt.plan.map((p) => p.state), ["paid", "paid", "paid"]);
  const [kept] = await get(`quotes?id=eq.${q.id}&select=plan`);
  assert.deepEqual(kept.plan, DATED);
  assert.deepEqual((await api(ana, "PATCH", `quotes?id=eq.${q.id}&select=id`, { plan: [] })).data, []);
});

test("the contract says when the project is paid", async () => {
  const see = async (more) => { const q = await make(await client(), more); assert.ok((await rpc(ana, "quote_send", { p_id: q.id })).ok); return (await rpc(null, "contract_preview", { p_token: q.token, p_picked: [] })).data.values.schedule; };
  assert.equal(await see({}), "$5,000.00 at signing and $5,000.00 when the work is complete");
  assert.equal(await see({ plan: DATED }), "$3,000.00 at signing, $3,000.00 30 days after the first payment and $4,000.00 when the work is complete");
  assert.equal(await see({ plan: [] }), "$10,000.00 at signing");
  assert.equal(await see({ lines: [line({})], plan: [] }), "None");
});

test("without a plan everything is as it was", async () => {
  const c = await client();
  const q = await signed(c, { lines: BOTH });
  assert.deepEqual([q.terms.due, q.terms.plan], [230000, []]);
  assert.equal(await buy(q), "paid");
  assert.equal(await sale(q), undefined);
  assert.deepEqual((await billed(c)).map((i) => [i.amount, i.status, Boolean(i.quote_id)]), [[230000, "paid", true]]);
});

test("two people sign, the first one pays, and part of that payment can be refunded", async () => {
  const c = await client();
  const two = (await rpc(ana, "record_new", { p_ws: ws, p_type: "person", p_values: { name: "Bo Chen", email: `bo-${c.id}@example.test`, company_id: c.id } })).data.id;
  const q = await make(c, { second_id: two, lines: [line({}), ...SITE] });
  assert.ok((await rpc(ana, "quote_send", { p_id: q.id })).ok);
  const sign = async (token, more = {}) => rpc(null, "quote_sign", { p_token: token, p_version: 1, p_name: "Ana Ruiz", p_picked: [], p_key: (await rpc(null, "contract_preview", { p_token: token, p_picked: [] })).data.key, ...more });
  assert.ok((await sign(q.token)).ok);
  const [{ token2 }] = await get(`quotes?id=eq.${q.id}&select=token2`);
  assert.equal((await open({ token: token2 })).plan.length, 2);
  const bo = await sign(token2, { p_name: "Bo Chen" });
  assert.ok(bo.ok, JSON.stringify(bo.data));
  assert.equal((await open(q)).pay.plan[0].amount, 500000);
  assert.equal(await buy(q), "paid");
  const [p] = await get(`payments?company_id=eq.${c.id}&select=id,amount`);
  const r = await post("/api/billing", { refund: { id: crypto.randomUUID(), payment: p.id, amount: 100000 } }, ana);
  assert.ok(r.ok, JSON.stringify(r.data));
  assert.deepEqual(await get(`payments?id=eq.${p.id}&select=amount,refunded`), [{ amount: 680000, refunded: 100000 }]);
  assert.equal((await complete(await sale(q), 2)).state, "paid");
});
