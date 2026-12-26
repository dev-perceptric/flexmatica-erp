// Quarterly and yearly services on quotes: what is agreed to, what falls on which day, and that nobody pays for the same year twice.
// Needs the same as pay.test.mjs. Run with: npm run test:periods
import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import { admin, ana, api, client, connect, fake, get, job, line, mails, open, paid, post, card, check, rpc, signed, today, ws } from "./kit.mjs";

await connect();
beforeEach(() => fake({ saved: null, hold: false, broken: false }));

const SEO = line({ id: "seo" });
const HOST = line({ id: "host", name: "Hosting", price: 60000, every: "year" });
const REPORT = line({ id: "rep", name: "Report", price: 30000, every: "quarter" });
const SETUP = line({ id: "set", name: "Setup", price: 50000, every: "once" });
const T = today();
/** The billing day some months after today, as the database counts it. */
const day = (months, from = T, anchor = Number(T.slice(8))) => {
  const [y, m] = from.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1 + months, Math.min(anchor, new Date(Date.UTC(y, m + months, 0)).getUTCDate()))).toISOString().slice(0, 10);
};
const long = (d) => new Date(`${d}T00:00:00Z`).toLocaleDateString("en-US", { timeZone: "UTC", month: "long", day: "numeric", year: "numeric" });
// Twice, as it keeps running for real: a client whose last payment is being written down at that moment is left for the next run.
const run = async (d) => { for (const at of ["15:00", "15:15"]) { const r = await job(`${d}T${at}:00Z`); assert.ok(r.ok, JSON.stringify(r)); } };
const bill = async (c) => (await get(`billing?company_id=eq.${c.id}&select=*`))[0];
const parts = async (c) => get(`billing_parts?company_id=eq.${c.id}&ended_on=is.null&select=*&order=created_at`);
const page = async (c) => (await rpc(null, "bill_open", { p_token: (await bill(c)).token })).data;
const invoices = async (c) => (await get(`invoices?company_id=eq.${c.id}&select=due_on,amount,status,period_to,lines&order=due_on,number`));
const sums = async (c) => (await invoices(c)).map((i) => [i.due_on, i.amount]);
const address = async (c) => (await get(`contacts?id=eq.${c.who}&select=email`))[0].email;
const ok = (r) => { assert.ok(r.ok, JSON.stringify(r.data)); return r.data; };

test("signing says every amount with its day, and pays the first of each", async () => {
  const c = await client();
  const q = await signed(c, { lines: [SEO, HOST, REPORT, SETUP], tax_bp: 825 });
  // $1,948.50, $649.50, $324.75 and $541.25.
  assert.equal(q.terms.statement.split(" Stripe ").pop().replace(/^I authorize Agency A to charge this card /, ""),
    `$3,464.00 today, $1,948.50 every month from ${long(day(1))}, $324.75 every three months from ${long(day(3))} and $649.50 every year from ${long(day(12))} until the agreement ends.`);
  assert.deepEqual((await open(q)).pay.repeats, [{ every: "month", amount: 194850, on: day(1) }, { every: "quarter", amount: 32475, on: day(3) }, { every: "year", amount: 64950, on: day(12) }]);
  const [deal] = await get(`deals?company_id=eq.${c.id}&select=monthly,amount`);
  if (deal) assert.equal(Number(deal.monthly), 2110.88);

  const d = await client();
  await paid(d, { lines: [SEO, HOST, REPORT, SETUP], tax_bp: 825 });
  const b = await bill(d);
  assert.deepEqual([b.monthly, b.next_on], [194850 + 10825 + 5413, day(1)], "a quarter counts as a third, a year as a twelfth");
  const [first] = await invoices(d);
  assert.deepEqual([first.amount, first.period_to < day(1), first.lines.map((l) => l.name)], [346400, true, ["SEO retainer", "Report", "Hosting", "Setup"]]);
  assert.equal(first.lines[2].description, `${long(T)} to ${long(new Date(Date.parse(day(12)) - 86400000).toISOString().slice(0, 10))}`);
  assert.ok(!first.lines[2].due);
});

test("each day has one invoice with what is due on it, for more than a year", async () => {
  const c = await client();
  await paid(c, { lines: [SEO, HOST, REPORT] });
  for (let i = 1; i <= 13; i++) {
    const ahead = (await page(c)).next_amount;
    await run(day(i));
    assert.equal((await invoices(c)).at(-1).amount, ahead, `month ${i} was announced as it is charged`);
  }
  assert.deepEqual(await sums(c), Array.from({ length: 14 }, (_, i) => [day(i), 180000 + (i % 3 ? 0 : 30000) + (i % 12 ? 0 : 60000)]));
  assert.ok((await invoices(c)).every((i) => i.status === "paid"));
});

test("only a yearly service: no empty invoices, and the next payment is next year's", async () => {
  const c = await client();
  await paid(c, { lines: [HOST] });
  let b = await bill(c);
  assert.deepEqual([b.monthly, b.next_on], [5000, day(12)]);
  assert.deepEqual((await page(c)).repeats, [{ every: "year", amount: 60000, on: day(12) }]);
  assert.equal((await invoices(c))[0].period_to, null);
  await run(day(5));
  assert.equal((await invoices(c)).length, 1);
  // The yearly payment is announced a month ahead, once.
  const to = await address(c);
  const early = new Date(Date.parse(day(12)) - 31 * 86400000).toISOString().slice(0, 10);
  const before = (await mails(to, null, `${early}T15:00:00Z`)).length;
  const told = new Date(Date.parse(day(12)) - 29 * 86400000).toISOString().slice(0, 10);
  const all = await mails(to, before + 1, `${told}T15:00:00Z`);
  assert.match(all.at(-1).subject, /^Yearly payment to Agency A: \$600\.00 on /);
  await mails(to, before + 1, `${told}T16:00:00Z`);
  await run(day(12));
  b = await bill(c);
  assert.deepEqual([await sums(c), b.next_on], [[[T, 60000], [day(12), 60000]], day(24)]);
  // Ending has no last payment to wait for: the next one would start another year.
  assert.match((await rpc(ana, "billing_end", { p_company: c.id, p_now: false })).data.message, /starts a new period/);
  assert.equal((await bill(c)).ending, false);
  ok(await rpc(ana, "billing_end", { p_company: c.id, p_now: true }));
});

test("monthly work added to a yearly client starts next month, and the year stays where it is", async () => {
  const c = await client();
  await paid(c, { lines: [HOST] });
  const q = await signed(c, { lines: [SEO] });
  assert.match(q.terms.statement, new RegExp(` a new monthly total of \\$1,800\\.00 from ${long(day(1))} until the agreement ends\\.$`));
  assert.equal((await post(`/api/pay/${q.token}`, { statement: q.terms.statement, way: "saved" })).data.state, "paid");
  assert.deepEqual([(await bill(c)).monthly, (await bill(c)).next_on], [185000, day(1)]);
  await run(day(1));
  await run(day(2));
  assert.deepEqual(await sums(c), [[T, 60000], [day(1), 180000], [day(2), 180000]]);
  assert.deepEqual((await page(c)).repeats, [{ every: "month", amount: 180000, on: day(3) }, { every: "year", amount: 60000, on: day(12) }]);
});

test("a yearly service added to a monthly client joins their next payment", async () => {
  const c = await client();
  await paid(c, { lines: [SEO] });
  const q = await signed(c, { lines: [HOST, SETUP] });
  assert.match(q.terms.statement, new RegExp(` \\$500\\.00 today and \\$600\\.00 every year from ${long(day(1))} until the agreement ends\\.$`));
  assert.equal((await post(`/api/pay/${q.token}`, { statement: q.terms.statement, way: "saved" })).data.state, "paid");
  await run(day(1));
  assert.deepEqual((await sums(c)).at(-1), [day(1), 240000]);
  // Among what's still to come, next year's payment has its own row.
  const rows = ok(await rpc(ana, "scheduled", { p_ws: ws })).filter((r) => r.company === c.id);
  assert.deepEqual(rows.map((r) => [r.what, r.day, r.amount]), [["monthly", day(2), 180000], ["later", day(13), 60000]]);
  await run(day(2));
  assert.deepEqual((await sums(c)).at(-1), [day(2), 180000]);
  assert.equal((await parts(c))[1].lines[0].due, day(13));
});

test("a renewal keeps the day of a year that is already paid", async () => {
  const c = await client();
  c.quote = await paid(c, { lines: [SEO, HOST] });
  const id = ok(await rpc(ana, "quote_renew", { p_company: c.id, p_prices: [{ quote: c.quote.id, line: "host", price: 72000 }], p_months: 12 }));
  const [r] = await get(`quotes?id=eq.${id}&select=token,lines`);
  assert.ok(r.lines.every((l) => !l.due));
  ok(await rpc(ana, "quote_send", { p_id: id }));
  const terms = (await rpc(null, "pay_preview", { p_token: r.token, p_picked: [] })).data;
  assert.match(terms.statement, new RegExp(` a new monthly total of \\$1,800\\.00 from ${long(day(1))} and \\$720\\.00 every year from ${long(day(12))} until`));
  ok(await rpc(null, "quote_sign", { p_token: r.token, p_version: 1, p_name: "Ana Ruiz", p_picked: [], p_consent: terms.statement }));
  assert.equal((await post(`/api/pay/${r.token}`, { statement: terms.statement, way: "saved" })).data.state, "paid");
  await run(day(1));
  assert.deepEqual((await sums(c)).at(-1), [day(1), 180000], "no second year");
  assert.equal((await parts(c)).length, 1);
  assert.equal((await parts(c))[0].lines.find((l) => l.name === "Hosting").due, day(12));
});

test("a year that falls due while billing is paused comes with the first payment after it", async () => {
  const c = await client();
  await paid(c, { lines: [SEO, HOST] });
  ok(await rpc(ana, "billing_pause", { p_company: c.id }));
  // As if the pause went past the day.
  const [p] = await parts(c);
  await api(admin, "PATCH", `billing_parts?quote_id=eq.${p.quote_id}`, { lines: p.lines.map((l) => (l.due ? { ...l, due: day(-1) } : l)) });
  ok(await rpc(ana, "billing_resume", { p_company: c.id }));
  const on = (await bill(c)).next_on;
  assert.equal((await page(c)).next_amount, 240000);
  await run(on);
  assert.deepEqual((await sums(c)).at(-1), [on, 240000]);
  assert.equal((await parts(c))[0].lines.find((l) => l.name === "Hosting").due, day(12, on));
});

test("an increase of a yearly service names its own total and day, and even a cent needs a yes", async () => {
  const c = await client();
  c.quote = await paid(c, { lines: [SEO, HOST] });
  const by = (line, price) => rpc(ana, "billing_price", { p_quote: c.quote.id, p_line: line, p_price: price });
  assert.equal(ok(await by("host", 60001)), "approval");
  assert.equal(ok(await by("host", 66000)), "approval");
  const { change } = await page(c);
  assert.equal(change.statement, `I approve a new yearly total of $660.00 from ${long(day(12))} until the agreement ends.`);
  assert.deepEqual([change.repeats, change.items[0].every], [[{ every: "year", amount: 66000, on: day(12) }], "year"]);
  const token = (await bill(c)).token;
  ok(await rpc(null, "bill_answer", { p_token: token, p_change: change.id, p_yes: true, p_statement: change.statement, p_name: "Ana Ruiz" }));
  assert.deepEqual([(await bill(c)).monthly, (await bill(c)).next_on], [185500, day(1)]);
  // Lower needs no yes. Without the monthly service, next year's day is what's left.
  assert.equal(ok(await by("host", 48000)), "changed");
  assert.equal(ok(await by("seo", null)), "changed");
  assert.deepEqual([(await bill(c)).monthly, (await bill(c)).next_on], [4000, day(12)]);
  assert.match((await by("host", null)).data.message, /last service/);
});

test("a last payment starts no new year", async () => {
  const c = await client();
  await paid(c, { lines: [SEO, HOST] });
  const [p] = await parts(c);
  await api(admin, "PATCH", `billing_parts?quote_id=eq.${p.quote_id}`, { lines: p.lines.map((l) => (l.due ? { ...l, due: day(1) } : l)) });
  assert.equal((await page(c)).next_amount, 240000);
  ok(await rpc(ana, "billing_end", { p_company: c.id, p_now: false }));
  assert.equal((await page(c)).next_amount, 180000);
  assert.match((await page(c)).terms.statement, new RegExp(` \\$1,800\\.00 on ${long(day(1))}\\.$`));
  await run(day(1));
  assert.deepEqual([(await sums(c)).at(-1), (await bill(c)).status], [[day(1), 180000], "ended"]);
});

test("a yearly package beside a monthly one, and what can't be sent", async () => {
  const c = await client();
  const packages = [{ id: "p-m", name: "Monthly", text: "", best: true }, { id: "p-y", name: "Yearly", text: "", best: false }];
  const lines = [{ ...SEO, optional: true, picked: true, package: "p-m" }, line({ id: "y", price: 1944000, every: "year", optional: true, package: "p-y" })];
  const q = await signed(c, { lines, packages }, ["p-y"]);
  assert.match(q.terms.statement, new RegExp(` \\$19,440\\.00 today and \\$19,440\\.00 every year from ${long(day(12))} until`));
  const { data } = await post(`/api/pay/${q.token}`, { statement: (await open(q)).pay.statement, way: "card" });
  await card(data.url, "4242424242424242");
  assert.equal(await check(q), "paid");
  assert.equal((await bill(c)).monthly, 162000);

  const send = async (lines, more = {}) => {
    const made = await api(ana, "POST", "quotes?select=id", { workspace_id: ws, company_id: c.id, contact_id: c.who, title: "Ads", lines, ...more });
    return made.ok ? (await rpc(ana, "quote_send", { p_id: made.data[0].id })).data : made.data;
  };
  assert.match((await send([SEO, { ...HOST, price: 20 }])).message, /below the card payment minimum/);
  assert.match((await send([{ ...HOST, price: 99999999 }, SEO])).message, /above the card payment limit/);
  assert.match((await send([{ ...HOST, every: "week" }])).message, /violates check/);
  assert.match((await send([{ ...HOST, rate: { kind: "range", most: 90000 } }])).message, /violates check/);
});
