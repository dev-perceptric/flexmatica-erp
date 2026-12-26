// Payment plans on an invoice: 2 to 12 payments on dates or when work is complete, the rest at once, a later date, and what
// happens when a payment fails or is cancelled. The running app, the real database, the stand-ins for Stripe and email and a
// pretended date. Run with: npm run test:pay
import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import { admin, ana, api, bank, ben, card, client, connect, fake, get, job, line, mails, person, post, rpc, today, ws } from "./kit.mjs";

await connect({});
const cy = await person("cy");
await rpc(cy, "invite_accept", { p_token: (await rpc(ana, "invite_create", { p_ws: ws, p_email: cy.email, p_role: "member" })).data });
beforeEach(() => fake({ saved: null, hold: false, broken: false }));

const at = (day, time = "15:00") => `${day}T${time}:00Z`;
const run = async (now) => { const r = await job(now); assert.ok(r.ok, JSON.stringify(r)); assert.equal(r.data.errors, 0); return r.data; };
const plus = (day, n) => new Date(Date.parse(`${day}T00:00:00Z`) + n * 864e5).toISOString().slice(0, 10);
const later = (day, months) => { const [y, m, d] = day.split("-").map(Number); return new Date(Date.UTC(y, m - 1 + months, Math.min(d, new Date(Date.UTC(y, m + months, 0)).getUTCDate()))).toISOString().slice(0, 10); };
const words = (day) => new Date(`${day}T00:00:00Z`).toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric", timeZone: "UTC" });
const SITE = [line({ name: "Website", price: 1000000, every: "once" })];
const monthly = (n) => Array.from({ length: n }, (_, i) => ({ id: `p${i + 1}`, name: `Payment ${i + 1}`, ...(i ? { when: "months", n: i } : { when: "start" }) }));
const STEPS = [{ id: "p1", name: "Deposit", percent: 40, when: "start" }, { id: "p2", name: "Design approved", amount: 250000, when: "done" }, { id: "p3", name: "Copy approved", when: "done" }, { id: "p4", name: "Launch", when: "days", n: 60 }];
const mail = async (c) => (await get(`contacts?id=eq.${c.who}&select=email`))[0].email;
const sale = async (s) => (await api(admin, "GET", `sales?id=eq.${s.id}&select=*`)).data[0];
const charges = async (s, select = "part,status,amount") => get(`invoices?sale_id=eq.${s.id}&status=neq.void&select=${select}&order=part`);
const page = async (s) => (await rpc(null, "sale_open", { p_token: s.token })).data;
const kinds = async (s) => (await api(admin, "GET", `emails?sale_id=eq.${s.id}&select=kind&order=created_at,kind`)).data.map((e) => e.kind);
async function draft(c, more) {
  const r = await api(ana, "POST", "sales?select=id,token", { workspace_id: ws, company_id: c.id, contact_id: c.who, lines: SITE, due_days: 0, ...more });
  assert.ok(r.ok, JSON.stringify(r.data));
  return r.data[0];
}
async function sent(c, more) {
  const s = await draft(c, more);
  const r = await rpc(ana, "sale_send", { p_id: s.id });
  assert.ok(r.ok, JSON.stringify(r.data));
  return s;
}
const go = async (s, { way = "card", early = false } = {}) => {
  const { terms } = await page(s);
  const { data } = await post(`/api/invoice/${s.token}`, { statement: (early ? terms.early : terms).ways.find((w) => w.way === way).statement, way, early });
  assert.equal(data.state, "go", JSON.stringify(data));
  return data.url;
};
const look = async (s) => (await post(`/api/invoice/${s.token}`, { check: true })).data.state;
async function pays(s, { way = "card", early = false, number = "4242424242424242" } = {}) {
  const url = await go(s, { way, early });
  await (way === "bank" ? bank(url) : card(url, number));
  return look(s);
}
const complete = async (s, part, who = ana) => (await post("/api/billing", { complete: s.id, part }, who)).data;
const intent = async (s, state) => (await api(admin, "GET", `payments?sale_id=eq.${s.id}&state=eq.${state}&select=intent&order=created_at.desc&limit=1`)).data[0].intent;

test("what isn't a plan can't be saved, and what a client can't agree to can't be sent", async () => {
  const c = await client();
  const s = await draft(c, {});
  const bad = async (plan) => assert.equal((await api(ana, "PATCH", `sales?id=eq.${s.id}&select=id`, { plan })).ok, false, JSON.stringify(plan));
  const [a, b] = monthly(2);
  for (const plan of [[a], monthly(13), [b, a], [a, a], [a, { ...b, percent: 20 }], [{ ...a, percent: 0 }, b], [{ ...a, percent: 20, amount: 5 }, b], [a, { ...b, when: "soon" }], [a, { ...b, n: 0 }], [a, { ...b, when: "start" }], {}, [a, { ...b, name: "x".repeat(61) }]]) await bad(plan);
  const no = async (plan, why) => { const d = await draft(c, { plan }); const r = await rpc(ana, "sale_send", { p_id: d.id }); assert.equal(r.ok, false); assert.match(r.data.message, why); };
  await no([a, { ...b, name: " " }], /Payment name required/);
  await no([a, { id: "p2", name: "b", when: "date", on: null }], /Payment date required/);
  await no([a, { id: "p2", name: "b", when: "date", on: today() }], /after the first payment/);
  await no([{ ...a, amount: 1000000 }, b], /above the total/);
  await no([{ ...a, amount: 999980 }, b], /below the card payment minimum/);
});

test("equal payments every month: agreed once, charged once each, to the cent, whatever the job does", async () => {
  const c = await client();
  const s = await sent(c, { plan: monthly(3), tax_bp: 825 });
  const days = [today(), later(today(), 1), later(today(), 2)];
  const { terms, plan } = await page(s);
  assert.deepEqual(plan.map((p) => p.on), days);
  assert.deepEqual([terms.due, terms.keep, terms.plan.map((p) => p.amount), terms.early.due], [360833, true, [360833, 360834], 1082500]);
  assert.equal(terms.ways.find((w) => w.way === "card").statement, `I authorize Agency A to charge this card $3,608.33 today, $3,608.33 on ${words(days[1])} and $3,608.34 on ${words(days[2])}.`);
  assert.equal(await pays(s), "paid");
  assert.equal((await sale(s)).next_on, days[1]);
  await run(at(days[1], "11:00"));
  assert.equal((await charges(s)).length, 1, "not before nine in the morning");
  await Promise.all([run(at(days[1])), run(at(days[1]))]);
  await run(at(plus(days[1], 1)));
  assert.equal((await charges(s)).length, 2);
  await Promise.all([run(at(days[2])), run(at(days[2]))]);
  await run(at(later(today(), 5)));
  const all = await charges(s, "number,part,status,amount,subtotal,tax,due_on,lines");
  assert.deepEqual(all.map((i) => [i.part, i.status, i.amount, i.due_on]), [[1, "paid", 360833, days[0]], [2, "paid", 360833, days[1]], [3, "paid", 360834, days[2]]]);
  assert.deepEqual([all.reduce((n, i) => n + i.subtotal, 0), all.reduce((n, i) => n + i.tax, 0), new Set(all.map((i) => i.number)).size], [1000000, 82500, 1]);
  assert.match(all[1].lines[0].description, /^Website\. Payment 2 of 3\. Invoice total: \$10,825\.00$/);
  assert.equal((await get(`payments?sale_id=eq.${s.id}&select=id`)).length, 3);
  assert.equal((await sale(s)).next_on, null);
  assert.equal((await page(s)).terms.early, null);
});

test("milestones in any order, only by an owner or admin, each once", async () => {
  const c = await client();
  const s = await sent(c, { plan: STEPS });
  const { terms } = await page(s);
  assert.match(terms.ways.find((w) => w.way === "card").statement, new RegExp(`\\$4,000\\.00 today, \\$2,500\\.00 for “Design approved” when that work is complete, \\$1,750\\.00 for “Copy approved” when that work is complete and \\$1,750\\.00 on ${words(plus(today(), 60))}\\.$`));
  await pays(s);
  assert.match((await complete(s, 2, cy)).error, /Only an owner or admin/);
  assert.match((await complete(s, 2, ben)).error, /not found/);
  assert.match((await complete(s, 4)).error, /already been charged/, "one with a date isn't charged before it");
  assert.match((await complete(s, 9)).error, /already been charged/);
  assert.equal((await complete(s, 3)).state, "paid");
  await Promise.all([complete(s, 2), complete(s, 2), run(at(today()))]);
  await run(at(plus(today(), 1)));
  assert.deepEqual(await charges(s), [{ part: 1, status: "paid", amount: 400000 }, { part: 2, status: "paid", amount: 250000 }, { part: 3, status: "paid", amount: 175000 }]);
  assert.equal((await get(`payments?sale_id=eq.${s.id}&select=id`)).length, 3);
  const rows = (await rpc(ana, "scheduled", { p_ws: ws })).data.filter((x) => x.sale === s.id);
  assert.deepEqual(rows.map((x) => [x.what, x.part, x.of, x.payment, x.day, x.amount, x.card.last4]), [["plan", 4, 4, "Launch", plus(today(), 60), 175000, "4242"]]);
});

test("the rest at once: one payment, every part paid, and nothing charged after it", async () => {
  const c = await client();
  const s = await sent(c, { plan: STEPS });
  await pays(s);
  const { terms } = await page(s);
  assert.deepEqual([terms.due, terms.early.due], [0, 600000]);
  assert.equal(terms.early.ways.find((w) => w.way === "card").statement, "I authorize Agency A to charge this card $6,000.00 today.");
  const url = await go(s, { early: true });
  assert.match((await rpc(ana, "sale_complete", { p_id: s.id, p_part: 2 })).data.message, /in progress/);
  // One comes due while they're still on the payment page.
  await run(at(plus(today(), 60)));
  assert.deepEqual((await charges(s)).map((i) => i.status), ["paid", "due"]);
  await card(url, "4242424242424242");
  assert.equal(await look(s), "paid");
  assert.deepEqual((await charges(s)).map((i) => [i.part, i.status]), [[1, "paid"], [2, "paid"], [3, "paid"], [4, "paid"]]);
  assert.deepEqual((await get(`payments?sale_id=eq.${s.id}&select=amount&order=created_at`)).map((y) => y.amount), [400000, 600000]);
  await run(at(plus(today(), 90)));
  assert.equal((await get(`payments?sale_id=eq.${s.id}&select=id`)).length, 2);
  assert.match((await complete(s, 2)).error, /already been charged/);
  // From the start, before the first payment.
  const z = await sent(await client(), { plan: monthly(4) });
  assert.equal(await pays(z, { early: true }), "paid");
  assert.deepEqual((await charges(z)).map((i) => [i.status, i.amount]), Array(4).fill(["paid", 250000]));
  assert.equal((await sale(z)).method, null, "nothing comes after it, so nothing is kept");
});

test("changing one's mind on the payment page, then paying only what's due", async () => {
  const s = await sent(await client(), { plan: monthly(2) });
  await go(s, { early: true });
  assert.equal(await pays(s), "paid");
  assert.deepEqual(await charges(s), [{ part: 1, status: "paid", amount: 500000 }]);
  const r = await post(`/api/invoice/${s.token}`, { statement: "I authorize Agency A to charge this card $1.00 today.", way: "card", early: true });
  assert.match(r.data.error, /terms have changed/);
});

test("the rest from a bank account that fails: those payments are to come again, on their days", async () => {
  const c = await client();
  const s = await sent(c, { plan: monthly(3) });
  await pays(s);
  assert.equal(await pays(s, { way: "bank", early: true }), "processing");
  assert.deepEqual((await charges(s)).map((i) => i.status), ["paid", "processing", "processing"]);
  assert.equal((await page(s)).terms.early, null);
  await fake({ bank: await intent(s, "processing"), end: "failed", code: "insufficient_funds" });
  assert.deepEqual((await charges(s)).map((i) => i.status), ["paid"]);
  assert.equal((await sale(s)).next_on, later(today(), 1));
  assert.equal((await kinds(s)).filter((k) => k === "invoice_failed").length, 1);
  await run(at(later(today(), 1)));
  await run(at(later(today(), 2)));
  assert.deepEqual(await charges(s, "part,status,amount,kind:payments(kind)"), [1, 2, 3].map((part) => ({ part, status: "paid", amount: part === 3 ? 333334 : 333333, kind: { kind: "card" } })), "from the card they saved first");
});

test("a later date: only later, only by an owner or admin, and the client hears of it", async () => {
  const c = await client();
  const s = await sent(c, { plan: monthly(3) });
  await pays(s);
  const was = later(today(), 1), on = plus(was, 20);
  const move = (part, day, who = ana) => rpc(who, "sale_move", { p_id: s.id, p_part: part, p_on: day });
  assert.match((await move(2, on, cy)).data.message, /Only an owner or admin/);
  assert.match((await move(2, on, ben)).data.message, /not found/);
  assert.match((await move(2, was)).data.message, /^Date after \w+ \d+, \d{4} required$/);
  assert.match((await move(1, on)).data.message, /already been charged/);
  assert.match((await move(2, plus(was, 800))).data.message, /two years/);
  assert.ok((await move(2, on)).ok);
  assert.equal((await sale(s)).next_on, on);
  // The invoice itself was paid before its email went, so that one is left out.
  const got = (await mails(await mail(c), 2)).find((m) => /^New payment date/.test(m.subject));
  assert.match(JSON.stringify(got), new RegExp(words(on)));
  await run(at(was));
  assert.equal((await charges(s)).length, 1);
  await run(at(on));
  assert.deepEqual((await charges(s, "part,status,due_on"))[1], { part: 2, status: "paid", due_on: on });
});

test("three days before a payment the client hears of it, once, and not for one they agreed to just now", async () => {
  const c = await client();
  const s = await sent(c, { plan: [{ id: "p1", name: "Deposit", percent: 20, when: "start" }, { id: "p2", name: "Soon", percent: 20, when: "days", n: 2 }, { id: "p3", name: "Final", when: "days", n: 30 }] });
  await pays(s);
  const tick = (day, time = "15:00") => rpc(admin, "sale_soon_tick", { p_now: at(day, time) });
  const soon = async () => (await api(admin, "GET", `emails?sale_id=eq.${s.id}&kind=eq.invoice_soon&select=data`)).data.map((e) => e.data.part);
  await tick(today());
  assert.deepEqual(await soon(), []);
  await run(at(plus(today(), 2)));
  await tick(plus(today(), 26));
  await tick(plus(today(), 27), "03:00");
  assert.deepEqual(await soon(), []);
  for (const n of [27, 27, 28, 29, 30]) await tick(plus(today(), n));
  assert.deepEqual(await soon(), [3]);
  const got = (await mails(await mail(c), 3)).find((m) => /^Upcoming payment: \$6,000\.00/.test(m.subject));
  assert.match(JSON.stringify(got), /charged automatically/);
});

test("a payment that fails waits its days, the next one starts the tries again, and a new card pays both", async () => {
  const s = await sent(await client(), { plan: [{ id: "p1", name: "Deposit", percent: 20, when: "start" }, { id: "p2", name: "Second", percent: 20, when: "days", n: 10 }, { id: "p3", name: "Third", when: "days", n: 20 }] });
  await pays(s);
  await fake({ saved: "insufficient_funds" });
  for (let n = 10; n <= 19; n++) await run(at(plus(today(), n)));
  const tries = async () => (await api(admin, "GET", `sale_tries?sale_id=eq.${s.id}&select=amount,state&order=created_at`)).data;
  assert.equal((await tries()).length, 5, "the first payment, then days 0, 3, 5 and 7");
  await run(at(plus(today(), 20)));
  assert.equal((await tries()).at(-1).amount, 800000);
  await fake({ saved: null });
  assert.equal((await page(s)).terms.due, 800000);
  assert.equal(await pays(s, { number: "5555555555554444" }), "paid");
  assert.ok((await charges(s)).every((i) => i.status === "paid"));
  assert.equal((await sale(s)).failed_on, null);
});

test("cancelling stops what's to come and keeps what was paid; after a long stop everything due is one charge", async () => {
  const s = await sent(await client(), { plan: monthly(6) });
  await pays(s);
  await run(at(later(today(), 3)));
  assert.deepEqual((await charges(s)).map((i) => [i.part, i.status]), [[1, "paid"], [2, "paid"], [3, "paid"], [4, "paid"]]);
  assert.equal((await get(`payments?sale_id=eq.${s.id}&select=id`)).length, 2);
  assert.ok((await rpc(ana, "sale_cancel", { p_id: s.id })).ok);
  await run(at(later(today(), 8)));
  assert.equal((await charges(s)).length, 4);
  const { terms, status } = await page(s);
  assert.deepEqual([status, terms.due, terms.keep, terms.plan, terms.early], ["sent", 0, false, [], null]);
  assert.match((await rpc(ana, "sale_move", { p_id: s.id, p_part: 5, p_on: later(today(), 9) })).data.message, /already been charged or cancelled/);
});
