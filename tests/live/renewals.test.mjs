// Price increases for many clients, renewals and yearly increases: the running app, the real database, the stand-ins for
// Stripe and Claritia, and a pretended date. Run with: npm run test:renewals
import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import { admin, ana, api, ben, card, check, client, connect, fake, get, job, line, mails, MONTH, open, paid, pay, person, rpc, settled, signed, ws } from "./kit.mjs";

await connect();
const cy = await person("cy");
await rpc(cy, "invite_accept", { p_token: (await rpc(ana, "invite_create", { p_ws: ws, p_email: cy.email, p_role: "member" })).data });
beforeEach(() => fake({ saved: null, hold: false, broken: false }));

const at = (day, time = "15:00") => `${day}T${time}:00Z`;
const run = async (now) => { const r = await job(now); assert.ok(r.ok, JSON.stringify(r)); return r.data; };
const bill = async (c) => (await get(`billing?company_id=eq.${c.id}&select=*`))[0];
const parts = async (c) => get(`billing_parts?company_id=eq.${c.id}&select=quote_id,monthly,pending,ended_on,from_on&order=created_at`);
const months = async (c) => (await get(`invoices?company_id=eq.${c.id}&quote_id=is.null&select=due_on,amount&order=due_on`)).map((i) => [i.due_on, i.amount]);
const page = async (c, who = null) => (await rpc(who, "bill_open", { p_token: (await bill(c)).token })).data;
const mailOf = async (c) => (await api(admin, "GET", `contacts?id=eq.${c.who}&select=email`)).data[0].email;
const set = async (c, more) => { const r = await api(admin, "PATCH", `billing?company_id=eq.${c.id}`, more); assert.ok(r.ok, JSON.stringify(r.data)); };
const uid = () => crypto.randomUUID();
const ok = (r) => { assert.ok(r.ok, JSON.stringify(r.data)); return r.data; };
async function monthly(next, more = {}) {
  const c = await client();
  c.quote = await paid(c, { lines: MONTH, ...more });
  await set(c, { next_on: next, anchor: Number(next.slice(8)) });
  return c;
}
const row = (c, price, was = 180000, id = "a") => ({ company: c.id, items: [{ quote: c.quote.id, line: id, was, price }] });
const raise = (rows, from = null, who = ana, id = uid()) => rpc(who, "price_raise", { p_id: id, p_ws: ws, p_from: from, p_rows: rows });
async function answer(c, yes = true) {
  const { change } = await page(c);
  return rpc(null, "bill_answer", { p_token: (await bill(c)).token, p_change: change.id, p_yes: yes, p_statement: change.statement, p_name: "Ana Ruiz" });
}
/** Days from now, as a date. */
const days = (n) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10);
// A month without that day has its last one, as in billing.
const plus = (day, n) => { const [y, m, d] = day.split("-").map(Number); return new Date(Date.UTC(y, m - 1 + n, Math.min(d, new Date(Date.UTC(y, m + n, 0)).getUTCDate()))).toISOString().slice(0, 10); };

test("25 clients raised in one go: exactly the ones who approve pay the new price", async () => {
  const all = [];
  for (let i = 0; i < 5; i++) all.push(...(await Promise.all(Array.from({ length: 5 }, () => monthly("2041-03-10")))));
  const id = uid();
  const made = ok(await raise(all.map((c) => row(c, 190000)), null, ana, id));
  assert.deepEqual(made, { made: 25, left: [] });
  assert.equal(ok(await raise(all.map((c) => row(c, 190000)), null, ana, id)).made, 25, "twice is once");
  assert.equal((await get(`billing_changes?raise_id=eq.${id}&select=id`)).length, 25);
  assert.equal(ok(await raise([row(all[0], 200000)])).left[0].why, "Price change already pending");
  for (const [i, c] of all.entries()) if (i % 5 < 3) ok(await answer(c, i % 5 < 2));
  for (let i = 0; i < 3; i++) await run(at("2041-03-10"));
  for (const [i, c] of all.entries()) assert.deepEqual(await months(c), [["2041-03-10", i % 5 < 2 ? 190000 : 180000]], `client ${i}`);
});

test("an increase from a later day waits for that charge, and the next payment still says the old price", async () => {
  const c = await monthly(plus(days(0), 1));
  const { next_on, anchor } = await bill(c);
  const from = plus(next_on, 1);
  ok(await raise([row(c, 200000)], from));
  const { change } = await page(c);
  assert.equal(change.on, (await get(`billing_changes?company_id=eq.${c.id}&select=from_on`))[0].from_on === from ? change.on : null);
  assert.ok(change.on >= from && change.items.length === 1 && change.service === "SEO retainer");
  ok(await answer(c));
  assert.equal((await bill(c)).monthly, 180000);
  const p = await page(c);
  assert.deepEqual([p.next_amount, p.soon.monthly, p.soon.why, p.soon.on], [180000, 200000, "increase", change.on]);
  assert.match(p.terms.statement, /\$1,800\.00 every month .* until the agreement ends, with the price changes already agreed\.$/);
  // Neither a second increase nor another raise fits in between, and lowering the service drops the increase.
  assert.equal(ok(await raise([row(c, 210000)])).left[0].why, "Increase already approved");
  assert.match((await rpc(ana, "billing_price", { p_quote: c.quote.id, p_line: "a", p_price: 210000 })).data.message, /already scheduled/);
  await run(at(next_on));
  await run(at(change.on));
  assert.deepEqual(await months(c), [[next_on, 180000], [change.on, 200000]]);
  assert.deepEqual([(await bill(c)).monthly, (await page(c)).soon, anchor], [200000, null, Number(next_on.slice(8))]);
});

test("a service lowered later loses the increase it had coming", async () => {
  const c = await monthly(plus(days(0), 1), { lines: [line({}), line({ id: "b", name: "Ads", price: 60000 })] });
  const { next_on } = await bill(c);
  ok(await raise([{ company: c.id, items: [{ quote: c.quote.id, line: "a", was: 180000, price: 200000 }, { quote: c.quote.id, line: "b", was: 60000, price: 70000 }] }], plus(next_on, 1)));
  const { change } = await page(c);
  assert.equal(change.monthly, 270000);
  ok(await answer(c));
  assert.equal(ok(await rpc(ana, "billing_price", { p_quote: c.quote.id, p_line: "a", p_price: 150000 })), "changed");
  await run(at(change.on));
  const [, last] = await months(c);
  assert.deepEqual(last, [change.on, 220000]);
});

test("what can't be raised is left out and named, and the others still go", async () => {
  const [good, moved, over, ending] = await Promise.all([monthly("2042-03-10"), monthly("2042-03-10"), monthly("2042-03-10"), monthly("2042-03-10")]);
  const lead = await client();
  ok(await rpc(ana, "billing_end", { p_company: over.id, p_now: true }));
  ok(await rpc(ana, "billing_end", { p_company: ending.id, p_now: false }));
  const r = ok(await raise([row(good, 190000), row(moved, 190000, 170000), row(over, 190000), row(ending, 190000), { company: lead.id, items: [{ quote: good.quote.id, line: "a", was: 180000, price: 1 }] }]));
  assert.equal(r.made, 1);
  const why = Object.fromEntries(r.left.map((x) => [x.company, x.why]));
  assert.deepEqual([why[moved.id], why[over.id], why[ending.id], why[lead.id]], ["Price changed since", "No recurring billing", "Final payment already set", "No recurring billing"]);
  assert.equal(ok(await raise([row(moved, 170000)])).left[0].why, "New price not higher");
  assert.match((await raise([row(moved, 190000)], null, cy)).data.message, /owner or admin/);
  assert.match((await raise([row(moved, 190000)], null, ben)).data.message, /not found/);
  assert.equal((await raise([row(moved, 190000)], null, null)).ok, false);
  assert.match((await raise([row(moved, 190000)], "2020-01-01")).data.message, /within a year/);
});

test("one reminder for everyone who hasn't answered, and not again the same day", async () => {
  await api(admin, "PATCH", `billing_changes?workspace_id=eq.${ws}&state=eq.open`, { state: "cancelled" });
  const [a, b] = await Promise.all([monthly("2043-03-10"), monthly("2043-03-10")]);
  ok(await raise([row(a, 190000), row(b, 190000)]));
  assert.equal(ok(await rpc(ana, "price_remind", { p_ws: ws })), 0, "they were just emailed");
  await api(admin, "PATCH", `emails?kind=eq.price_change&company_id=in.(${a.id},${b.id})`, { created_at: new Date(Date.now() - 86_400_000).toISOString() });
  ok(await answer(b));
  assert.equal(ok(await rpc(ana, "price_remind", { p_ws: ws })), 1);
  assert.equal(ok(await rpc(ana, "price_remind", { p_ws: ws })), 0);
  const got = await mails(await mailOf(a), null);
  assert.match(got.at(-1).subject, /^Reminder: price change/);
  assert.equal((await rpc(cy, "price_remind", { p_ws: ws })).ok, false);
});

/** Makes the renewal, changes it, sends it, and signs and pays it like the client would. */
async function renew(c, { price = 200000, more = {}, p_months = 12, p_from } = {}) {
  const id = ok(await rpc(ana, "quote_renew", { p_company: c.id, p_months, p_prices: [{ quote: c.quote.id, line: "a", price }], ...(p_from ? { p_from } : {}) }));
  if (Object.keys(more).length) ok(await api(ana, "PATCH", `quotes?id=eq.${id}`, more));
  const [q] = await get(`quotes?id=eq.${id}&select=id,token,number,lines,min_months,renew_on,title,contact_id`);
  ok(await rpc(ana, "quote_send", { p_id: id }));
  return q;
}
async function sign(q) {
  const terms = (await rpc(null, "pay_preview", { p_token: q.token, p_picked: [] })).data;
  ok(await rpc(null, "quote_sign", { p_token: q.token, p_version: 1, p_name: "Ana Ruiz", p_picked: [], p_consent: terms.statement }));
  const { data } = await pay(q);
  if (data.state === "go") { await card(data.url, "4242424242424242"); assert.equal(await check(q), "paid"); } else assert.equal(data.state, "paid", JSON.stringify(data));
  return terms;
}

test("a renewal signed early starts with the first charge after the term, and never adds up", async () => {
  const c = await monthly(plus(days(0), 1), { min_months: 3 });
  const b = await bill(c);
  const term = plus(b.next_on, 1);
  await set(c, { min_until: term });
  const q = await renew(c);
  assert.deepEqual([q.renew_on, q.min_months, q.lines[0].price, q.title, q.contact_id], [term, 12, 200000, "Renewal: SEO", c.who]);
  assert.match((await rpc(ana, "quote_renew", { p_company: c.id })).data.message, /already open/);
  assert.equal((await open(q)).renews.on, term);
  assert.deepEqual((await parts(c)).map((p) => p.monthly), [180000], "nothing changes before it's signed");
  const terms = await sign(q);
  assert.match(terms.statement, new RegExp(`a new monthly total of \\$2,000\\.00 from .* until the agreement ends`));
  assert.deepEqual([terms.first_on, terms.monthly, terms.due], [term, 200000, 0]);
  assert.deepEqual((await parts(c)).map((p) => [p.monthly, p.pending, p.ended_on]), [[180000, false, null], [200000, true, null]]);
  assert.deepEqual([(await bill(c)).monthly, (await bill(c)).min_until], [180000, plus(term, 12)]);
  assert.match((await rpc(ana, "quote_renew", { p_company: c.id })).data.message, /already signed/);
  assert.equal(ok(await raise([row(c, 190000)])).left[0].why, "Renewal already signed");
  assert.deepEqual((await page(c)).services.map((s) => s.price), [180000]);
  assert.deepEqual([(await page(c)).soon.why, (await page(c)).soon.monthly], ["renewal", 200000]);
  const after = plus(b.next_on, 2);
  for (const day of [b.next_on, term, after]) await Promise.all([run(at(day)), run(at(day))]);
  assert.deepEqual(await months(c), [[b.next_on, 180000], [term, 200000], [after, 200000]]);
  assert.deepEqual((await parts(c)).map((p) => [p.pending, p.ended_on]), [[false, term], [false, null]]);
});

test("a copy of a renewal still replaces the services, and never adds them a second time", async () => {
  const c = await monthly(plus(days(0), 1), { min_months: 3 });
  const q = await renew(c);
  // Only the running services count, so an open one has to go first.
  assert.match((await rpc(ana, "quote_renew_copy", { p_id: q.id })).data.message, /already open/);
  ok(await rpc(null, "quote_decline", { p_token: q.token, p_version: 1 }));
  const made = ok(await rpc(ana, "quote_renew_copy", { p_id: q.id }));
  assert.equal(made.same, true);
  const [copy] = await get(`quotes?id=eq.${made.id}&select=renews,title,lines,status,renew_on`);
  assert.deepEqual([copy.status, copy.title, copy.lines[0].price, copy.renews.length, copy.renew_on], ["draft", "Renewal: SEO", 200000, 1, q.renew_on]);
  assert.equal((await rpc(ben, "quote_renew_copy", { p_id: q.id })).ok, false);
});

test("signed on the day, before and after that day's invoice, each makes one invoice for the month", async () => {
  const [before, after] = await Promise.all([monthly(days(0)), monthly(days(0))]);
  for (const c of [before, after]) await set(c, { min_until: days(0) });
  await sign(await renew(before));
  assert.equal((await bill(before)).monthly, 200000);
  await run(new Date(Date.now() + 86_400_000).toISOString());
  await sign(await renew(after));
  for (let n = 0; n < 2; n++) await run(at(plus(days(0), 1), "20:00"));
  assert.deepEqual((await months(before)).map((m) => m[1]), [200000, 200000]);
  assert.deepEqual((await months(after)).map((m) => m[1]), [180000, 200000]);
});

test("signed late, and after a long stop, each month still has one price", async () => {
  const c = await monthly("2044-01-15", { min_months: 3 });
  await set(c, { min_until: "2044-01-15" });
  const q = await renew(c);
  await run(at("2044-01-15"));
  await run(at("2044-02-15"));
  await sign(q);
  await run(at("2044-05-20"));
  assert.deepEqual(await months(c), [["2044-01-15", 180000], ["2044-02-15", 180000], ["2044-03-15", 200000], ["2044-04-15", 200000], ["2044-05-15", 200000]]);
});

test("work added in between stays, and two renewals of the same services count once", async () => {
  const c = await monthly("2045-01-15");
  await set(c, { min_until: "2045-02-15" });
  const one = await renew(c);
  // They pay with the card they already have.
  const extra = await signed(c, { lines: [line({ id: "x", name: "Ads", price: 50000 })] });
  assert.equal((await pay(extra)).data.state, "paid");
  assert.equal((await bill(c)).monthly, 230000);
  await sign(one);
  // A second one, made by hand in the database, as if two people renewed at the same moment.
  const two = (await api(admin, "POST", "quotes?select=id,token,number", { workspace_id: ws, company_id: c.id, contact_id: c.who, title: "Again", lines: [line({ price: 210000 })], renews: [c.quote.id], renew_on: "2045-02-15" })).data[0];
  ok(await rpc(ana, "quote_send", { p_id: two.id }));
  const terms = await sign(two);
  assert.equal(terms.monthly, 260000);
  await run(at("2045-01-15"));
  await run(at("2045-02-15"));
  assert.deepEqual(await months(c), [["2045-01-15", 230000], ["2045-02-15", 260000]]);
  assert.ok(extra.id);
});

test("a renewal after billing ended is an ordinary start", async () => {
  const c = await monthly("2046-01-15");
  const q = await renew(c);
  ok(await rpc(ana, "billing_end", { p_company: c.id, p_now: true }));
  const terms = await sign(q);
  assert.deepEqual([terms.due, terms.joins, (await bill(c)).status, (await bill(c)).monthly, (await bill(c)).net], [200000, false, "active", 200000, 200000]);
  assert.match((await rpc(ben, "quote_renew", { p_company: c.id })).data.message, /not found/);
});

test("a yearly increase is announced a month ahead, starts without asking, and can be taken out", async () => {
  const c = await client();
  const q = await paid(c, { lines: MONTH, yearly_bp: 300 });
  assert.match(q.terms.statement, /until the agreement ends, with a yearly increase of 3%\.$/);
  const to = await mailOf(c);
  const [p] = await get(`billing_parts?company_id=eq.${c.id}&select=raise_on,yearly_bp`);
  assert.equal(p.yearly_bp, 300);
  const day = plus(days(0), 2);
  await set(c, { next_on: plus(days(0), 1), anchor: Number(days(0).slice(8)) });
  await api(admin, "PATCH", `billing_parts?company_id=eq.${c.id}`, { raise_on: day });
  const n = (await mails(to, null)).length;
  await mails(to, n, new Date(Date.parse(`${day}T17:00:00Z`) - 40 * 86_400_000).toISOString());
  const told = (await mails(to, n + 1, new Date(Date.parse(`${day}T17:00:00Z`) - 34 * 86_400_000).toISOString()))[n];
  assert.match(told.subject, /^Yearly price increase from Agency A/);
  assert.match(told.text, /Current monthly total: \$1,800\.00\nNew monthly total: \$1,854\.00/);
  assert.equal((await page(c)).soon.why, "yearly");
  await run(at(plus(days(0), 1)));
  await run(at(day, "20:00"));
  assert.deepEqual((await months(c)).map((m) => m[1]), [180000, 185400]);
  assert.equal((await get(`billing_parts?company_id=eq.${c.id}&select=raise_on`))[0].raise_on, plus(day, 12));
  assert.equal((await rpc(cy, "billing_yearly_stop", { p_quote: q.id })).ok, false);
  ok(await rpc(ana, "billing_yearly_stop", { p_quote: q.id }));
  assert.equal((await get(`billing_parts?company_id=eq.${c.id}&select=yearly_bp`))[0].yearly_bp, 0);
});

test("Monday's summary goes to owners once, and only when there's something to say", async () => {
  // A Monday past the days other checks pretend it is, since one of those can be a Monday too.
  const monday = (() => { const d = new Date(Date.now() + 100 * 86_400_000); do d.setUTCDate(d.getUTCDate() + 1); while (d.getUTCDay() !== 1); return d.toISOString().slice(0, 10); })();
  const c = await monthly(plus(monday, 1));
  await set(c, { min_until: new Date(Date.parse(monday) + 19 * 86_400_000).toISOString().slice(0, 10) });
  const sent = async (now) => (await mails(ana.email, null, now)).filter((m) => m.subject.startsWith("Weekly summary"));
  const had = (await sent()).length;
  const week = async (now) => (await sent(now)).slice(had);
  assert.equal((await week(at(monday, "11:00"))).length, 0, "too early");
  const [m, ...rest] = await week(at(monday, "15:00"));
  assert.equal(rest.length, 0);
  assert.match(m.text, /Ending agreements: \d+/);
  assert.equal((await week(at(monday, "19:00"))).length, 1);
  assert.equal((await mails(cy.email, null)).filter((x) => x.subject.startsWith("Weekly summary")).length, 0);
});

test("a renewal keeps the increase the client already approved", async () => {
  const c = await monthly(plus(days(0), 1));
  const { next_on } = await bill(c);
  const from = plus(next_on, 1);
  ok(await raise([row(c, 240000)], from));
  ok(await answer(c));
  const start = async (p_from) => ok(await rpc(ana, "renew_start", { p_company: c.id, p_from }));
  const early = await start(next_on);
  assert.deepEqual([early.parts[0].lines[0].price, early.later >= from], [180000, true], "before the increase, it says there is one");
  const then = await start(plus(next_on, 1));
  assert.deepEqual([then.parts[0].lines[0].price, then.later], [240000, null]);
  for (const who of [ben, null]) assert.equal((await rpc(who, "renew_start", { p_company: c.id })).ok, false);
  const id = ok(await rpc(ana, "quote_renew", { p_company: c.id, p_from: plus(next_on, 1) }));
  const [q] = await get(`quotes?id=eq.${id}&select=id,token,lines`);
  assert.equal(q.lines[0].price, 240000);
  ok(await rpc(ana, "quote_send", { p_id: id }));
  await sign(q);
  for (const n of [0, 1, 2]) await run(at(plus(next_on, n)));
  assert.deepEqual((await months(c)).map((m) => m[1]), [180000, 240000, 240000]);
});

test("a renewal keeps each service's own tax, down to the invoice", async () => {
  const c = await monthly(plus(days(0), 1), { lines: [line({ price: 120000 })], yearly_bp: 500 });
  const more = await signed(c, { lines: [line({ name: "Hosting", price: 20000 })], tax_bp: 825 });
  assert.equal((await pay(more)).data.state, "paid", "with the card they have");
  assert.equal((await bill(c)).monthly, 141650);
  assert.equal((await bill(c)).net, 140000);
  const id = ok(await rpc(ana, "quote_renew", { p_company: c.id }));
  const [q] = await get(`quotes?id=eq.${id}&select=id,token,lines,tax_bp,yearly_bp`);
  assert.deepEqual([q.tax_bp, q.yearly_bp, q.lines.map((l) => [l.name, l.tax_bp])], [825, 0, [["SEO retainer", 0], ["Hosting", undefined]]]);
  for (const bad of [-1, 10001, "0", 1.5]) assert.equal((await api(ana, "PATCH", `quotes?id=eq.${id}`, { lines: [{ ...q.lines[0], tax_bp: bad }] })).ok, false, String(bad));
  ok(await rpc(ana, "quote_send", { p_id: id }));
  assert.equal((await sign(q)).monthly, 141650);
  const { next_on } = await bill(c);
  await run(at(next_on));
  assert.deepEqual(await months(c), [[next_on, 141650]]);
  const [i] = await get(`invoices?company_id=eq.${c.id}&quote_id=is.null&select=subtotal,tax,lines`);
  assert.deepEqual([i.subtotal, i.tax, i.lines.map((l) => l.tax_bp)], [140000, 1650, [0, 825]]);
  assert.deepEqual([(await bill(c)).monthly, (await bill(c)).net], [141650, 140000]);
});

test("a client who says no to a price is on Home with their reason, and whoever asked is told", async () => {
  const c = await monthly("2041-06-10");
  ok(await raise([row(c, 200000)]));
  const { change } = await page(c);
  ok(await rpc(null, "bill_answer", { p_token: (await bill(c)).token, p_change: change.id, p_yes: false, p_statement: null, p_name: null, p_reason: " Too much for us \n" }));
  const no = async () => (await rpc(ana, "home", { p_ws: ws })).data.needs.find((n) => n.kind === "price_no" && n.company === c.id);
  assert.equal((await no()).note, "Too much for us");
  const [{ name }] = await get(`companies?id=eq.${c.id}&select=name`);
  // The app sends by itself too, so this one may be on its way from there.
  let mail;
  await settled(async () => (mail = (await mails(ana.email, null)).find((m) => m.subject === `Price increase declined by ${name}`)), "the email about it");
  assert.match(mail.text, /Reason: Too much for us/);
  assert.match(mail.text, /SEO retainer: \$1,800\.00, new price \$2,000\.00/);
  ok(await raise([row(c, 190000)]));
  assert.equal(await no(), undefined, "a newer one is waiting");
});

test("the yearly increase moves a year on from an approved one, only when asked, and never closer", async () => {
  const yearly = async (c) => (await get(`billing_parts?company_id=eq.${c.id}&select=raise_on`))[0].raise_on;
  for (const [later, yes, soon] of [[true, true, true], [false, true, true], [true, false, true], [true, true, false]]) {
    const c = await monthly(plus(days(0), 1), { yearly_bp: 1000 });
    const day = plus((await bill(c)).next_on, soon ? 2 : 30);
    await api(admin, "PATCH", `billing_parts?company_id=eq.${c.id}`, { raise_on: day });
    ok(await raise([{ ...row(c, 190000), later }]));
    const { change } = await page(c);
    ok(await answer(c, yes));
    assert.equal(await yearly(c), later && yes && soon ? plus(change.on, 12) : day);
  }
});

test("a term signed while billing is paused runs from the first payment after it", async () => {
  const c = await monthly(plus(days(0), 1), { yearly_bp: 300 });
  ok(await rpc(ana, "billing_pause", { p_company: c.id }));
  // Four months went by.
  await set(c, { next_on: plus(days(0), -4), min_until: null });
  const q = await renew(c, { p_from: days(0) });
  await sign(q);
  ok(await rpc(ana, "billing_resume", { p_company: c.id }));
  const b = await bill(c);
  assert.ok(b.next_on >= days(0));
  assert.ok(b.min_until >= plus(b.next_on, 12), `${b.min_until} from ${b.next_on}`);
  const [p] = await get(`billing_parts?quote_id=eq.${q.id}&select=raise_on`);
  assert.ok(p.raise_on >= plus(b.next_on, 12));
  // A pause in the middle of a term that runs doesn't make it longer.
  const d = await monthly(plus(days(0), 1), { min_months: 6 });
  const { min_until } = await bill(d);
  ok(await rpc(ana, "billing_pause", { p_company: d.id }));
  ok(await rpc(ana, "billing_resume", { p_company: d.id }));
  assert.equal((await bill(d)).min_until, min_until);
});
