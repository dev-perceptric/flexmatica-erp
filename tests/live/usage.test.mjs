// Variable prices: what the client agrees to, the minimum in advance, the number after the month, and what ends up on the invoice.
// Needs the same as pay.test.mjs. Run with: npm run test:usage
import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import { admin, ana, api, ben, client, connect, fake, get, job, line, mails, nextMonth, open, paid, person, rpc, signed, today, ws } from "./kit.mjs";

await connect();
const cy = await person("cy");
await rpc(cy, "invite_accept", { p_token: (await rpc(ana, "invite_create", { p_ws: ws, p_email: cy.email, p_role: "member" })).data });
beforeEach(() => fake({ saved: null, hold: false, broken: false }));

const ADS = line({ id: "ads", name: "Ad management", price: 150000, rate: { kind: "share", of: "ad spend", bp: 1000, most: 500000 } });
const TEXTS = line({ id: "txt", name: "Articles", price: 60000, rate: { kind: "unit", unit: "article", each: 15000, most: 180000 } });
const HELP = line({ id: "hlp", name: "Support", price: 50000, rate: { kind: "range", most: 90000 } });
const SEO = line({ id: "seo" });
const at = (day, time = "15:00") => `${day}T${time}:00Z`;
const run = async (now) => { const r = await job(now); assert.ok(r.ok, JSON.stringify(r)); };
const bill = async (c) => (await get(`billing?company_id=eq.${c.id}&select=*`))[0];
const page = async (c, who = null) => (await rpc(who, "bill_open", { p_token: (await bill(c)).token })).data;
const invoices = async (c, select = "due_on,status,amount") => get(`invoices?company_id=eq.${c.id}&quote_id=is.null&select=${select}&order=due_on`);
const usages = async (c, select = "*") => get(`usages?company_id=eq.${c.id}&select=${select}&order=from_on,name`);
const enter = (rows, who = ana) => rpc(who, "usages_enter", { p_ws: ws, p_rows: rows });
const address = async (c) => (await get(`contacts?id=eq.${c.who}&select=email`))[0].email;
/** A client with these services, next charged on `next`. The month from signing is out of the way. */
async function running(lines, next, more = {}) {
  const c = await client();
  c.quote = await paid(c, { lines, ...more });
  await api(admin, "PATCH", `billing?company_id=eq.${c.id}`, { next_on: next, anchor: Number(next.slice(8)) });
  await api(admin, "DELETE", `usages?company_id=eq.${c.id}`);
  return c;
}

test("a variable price needs a minimum, a maximum above it and its rule before it can be sent", async () => {
  const c = await client();
  const send = async (lines, more = {}) => {
    const made = await api(ana, "POST", "quotes?select=id", { workspace_id: ws, company_id: c.id, contact_id: c.who, title: "Ads", lines, ...more });
    return made.ok ? (await rpc(ana, "quote_send", { p_id: made.data[0].id })).data : made.data;
  };
  assert.match((await send([{ ...ADS, price: 0 }])).message, /Monthly minimum required for Ad management/);
  assert.match((await send([{ ...ADS, rate: { ...ADS.rate, most: 150000 } }])).message, /Maximum above the minimum required/);
  assert.match((await send([{ ...TEXTS, rate: { ...TEXTS.rate, unit: " " } }])).message, /Variable price required for Articles/);
  assert.match((await send([{ ...TEXTS, rate: { ...TEXTS.rate, each: 0 } }])).message, /Variable price required for Articles/);
  assert.match((await send([ADS], { yearly_bp: 500 })).message, /fixed recurring price/);
  // Not even as a draft: a quantity, a one-time service, or a rule nobody knows.
  for (const bad of [{ ...ADS, qty: 2 }, { ...ADS, every: "once" }, { ...ADS, rate: { ...ADS.rate, more: 1 } }, { ...ADS, rate: { kind: "guess", most: 5 } }, { ...ADS, rate: { ...ADS.rate, bp: 10001 } }])
    assert.match((await send([bad])).message, /quotes_lines_check|violates check/, JSON.stringify(bad));
  assert.match((await api(ana, "POST", "sales?select=id", { workspace_id: ws, company_id: c.id, lines: [{ ...ADS, every: "once" }] })).data.message, /violates check|check constraint/);
});

test("the client agrees to the most it can cost, and pays the minimum when signing", async () => {
  const c = await client();
  const q = await signed(c, { lines: [SEO, ADS], tax_bp: 1000 });
  // $4,500 of room above the minimum of $1,500 is $3,500, with 10% tax.
  assert.match(q.terms.statement, /\$3,630\.00/);
  assert.match(q.terms.statement, /, plus up to \$3,850\.00 a month for variable prices, announced two days before each charge\.$/);
  const plain = await signed(await client(), { lines: [SEO] });
  assert.doesNotMatch(plain.terms.statement, /variable/);
  // An optional one that isn't picked doesn't count.
  const left = await signed(await client(), { lines: [SEO, { ...ADS, optional: true }] });
  assert.doesNotMatch(left.terms.statement, /variable/);

  const d = await client();
  const s = await paid(d, { lines: [SEO, ADS] });
  assert.equal((await bill(d)).monthly, 330000, "the minimum is what counts as monthly revenue");
  const [first] = await get(`invoices?company_id=eq.${d.id}&select=lines,amount`);
  assert.equal(first.amount, 330000);
  assert.equal(first.lines[1].description, "Monthly minimum. 10% of ad spend, at least $1,500.00 and at most $5,000.00 a month");
  assert.ok(!first.lines[1].rate);
  const [u, ...none] = await usages(d);
  assert.deepEqual([none.length, u.state, u.name, u.least, u.from_on, u.to_on < nextMonth(), u.count], [0, "open", "Ad management", 150000, today(), true, null]);
  assert.ok((await open(s)).lines[1].rate, "the quote keeps the rule");
});

test("a share above the minimum is announced, then charged with the next payment in the words they agreed to", async () => {
  const c = await running([SEO, ADS], "2030-02-10", { tax_bp: 825 });
  await run(at("2030-02-10"));
  assert.deepEqual(await invoices(c), [{ due_on: "2030-02-10", status: "paid", amount: 357225 }]);
  const [u] = await usages(c);
  assert.deepEqual([u.from_on, u.to_on, u.state], ["2030-02-10", "2030-03-09", "open"]);
  const to = await address(c);
  const before = (await mails(to, null)).length;
  // Ad spend of $24,000.
  const { data } = await enter([{ id: u.id, count: 2400000 }]);
  assert.deepEqual(data, { told: 1, asked: 0, none: 0, left: [] });
  const [told] = await usages(c, "state,amount,extra,charge_on");
  assert.deepEqual(told, { state: "told", amount: 240000, extra: 90000, charge_on: "2030-03-10" });
  const note = "10% of $24,000.00 ad spend = $2,400.00, minimum of $1,500.00 already charged";
  const { extras } = await page(c);
  assert.deepEqual(extras, [{ name: "Ad management", days: "February 10 to March 9, 2030", note, amount: 97425, on: "2030-03-10" }]);
  const got = await mails(to, before + 1);
  assert.match(got.at(-1).subject, /\$974\.25/);
  assert.match(got.at(-1).html, /10% of \$24,000\.00 ad spend/);
  // Once they've been told, it stays.
  assert.deepEqual((await enter([{ id: u.id, count: 100 }])).data.left, [{ id: u.id, why: "Already sent" }]);
  await Promise.all([run(at("2030-03-10")), run(at("2030-03-10"))]);
  const [, next] = await invoices(c, "due_on,status,lines,subtotal,tax,amount");
  assert.deepEqual([next.due_on, next.status, next.subtotal, next.tax, next.amount], ["2030-03-10", "paid", 420000, 34650, 454650]);
  assert.deepEqual([next.lines.length, next.lines[2].name, next.lines[2].description, next.lines[2].price], [3, "Ad management, February 10 to March 9, 2030", note, 90000]);
  assert.deepEqual((await usages(c, "state,from_on")), [{ state: "charged", from_on: "2030-02-10" }, { state: "open", from_on: "2030-03-10" }]);
  assert.equal((await bill(c)).monthly, 357225, "the monthly total stays the agreed one");
});

test("the minimum covers a small month, and nobody is emailed about it", async () => {
  const c = await running([TEXTS], "2030-04-10");
  await run(at("2030-04-10"));
  const [u] = await usages(c);
  const to = await address(c);
  const before = (await mails(to, null)).length;
  assert.deepEqual((await enter([{ id: u.id, count: 3 }])).data, { told: 0, asked: 0, none: 1, left: [] });
  await mails(to, before);
  await run(at("2030-05-10"));
  assert.deepEqual((await invoices(c)).map((i) => i.amount), [60000, 60000]);
  const [, v] = await usages(c);
  await enter([{ id: v.id, count: 6 }]);
  await run(at("2030-06-10"));
  const last = (await invoices(c, "due_on,amount,lines")).at(-1);
  assert.equal(last.amount, 60000 + 30000);
  assert.equal(last.lines[1].description, "6 × $150.00 per article = $900.00, minimum of $600.00 already charged");
});

test("above the maximum, the maximum is charged unless the client approves more", async () => {
  const c = await running([TEXTS, HELP], "2030-07-10");
  await run(at("2030-07-10"));
  const [texts, help] = await usages(c);
  // 20 articles are $3,000, and the most is $1,800.
  await enter([{ id: texts.id, count: 20 }, { id: help.id, count: 75000 }]);
  await run(at("2030-08-10"));
  const [, second] = await invoices(c, "lines,amount");
  assert.equal(second.amount, 110000 + 120000 + 25000);
  assert.deepEqual(second.lines.slice(2).map((l) => l.description), ["20 × $150.00 per article = $3,000.00, agreed maximum $1,800.00, minimum of $600.00 already charged", "$750.00, minimum of $500.00 already charged"]);

  // This time the client is asked.
  const more = (await usages(c)).filter((u) => u.state === "open").find((u) => u.name === "Articles");
  assert.deepEqual((await enter([{ id: more.id, count: 20, ask: true }])).data, { told: 0, asked: 1, none: 0, left: [] });
  const { asks } = await page(c);
  assert.equal(asks[0].statement, "I approve a charge of $2,400.00 for Articles, August 10 to September 9, 2030, above the agreed maximum of $1,800.00.");
  const token = (await bill(c)).token;
  const answer = (yes, body = {}, who = null) => rpc(who, "usage_answer", { p_token: token, p_id: more.id, p_yes: yes, p_statement: asks[0].statement, p_name: "Ana Ruiz", ...body });
  assert.match((await answer(true, {}, ana)).data.message, /Only the client/);
  assert.match((await answer(true, { p_statement: "I approve." })).data.message, /updated/);
  assert.match((await answer(true, { p_name: " " })).data.message, /Full name required/);
  assert.match((await answer(true, { p_token: "nope" })).data.message, /Invalid link/);
  assert.ok((await answer(true)).ok);
  assert.match((await answer(false)).data.message, /updated/, "one answer");
  await run(at("2030-09-10"));
  const third = (await invoices(c, "lines,amount")).at(-1);
  assert.equal(third.amount, 110000 + 240000);
  assert.equal(third.lines[2].description, "20 × $150.00 per article = $3,000.00, minimum of $600.00 already charged");
  const [kept] = (await usages(c, "id,answer,signed_name,statement,answered_at")).filter((u) => u.id === more.id);
  assert.deepEqual([kept.answer, kept.signed_name, kept.statement], ["approved", "Ana Ruiz", asks[0].statement]);
});

test("a no, or the agency not waiting, charges the maximum", async () => {
  const c = await running([TEXTS], "2030-10-10");
  await run(at("2030-10-10"));
  const [u] = await usages(c);
  await enter([{ id: u.id, count: 20, ask: true }]);
  // Without an answer only the minimum goes out.
  await run(at("2030-11-10"));
  assert.equal((await invoices(c)).at(-1).amount, 60000);
  assert.ok((await rpc(null, "usage_answer", { p_token: (await bill(c)).token, p_id: u.id, p_yes: false, p_statement: null, p_name: null })).ok);
  assert.deepEqual((await usages(c, "state,extra,answer"))[0], { state: "told", extra: 120000, answer: "declined" });
  const [, v] = await usages(c);
  await enter([{ id: v.id, count: 20, ask: true }]);
  assert.match((await rpc(cy, "usage_cap", { p_id: v.id })).data.message, /Only an owner or admin/);
  assert.match((await rpc(ben, "usage_cap", { p_id: v.id })).data.message, /not found/);
  assert.ok((await rpc(ana, "usage_cap", { p_id: v.id })).ok);
  await run(at("2030-12-10"));
  assert.deepEqual((await usages(c, "state")).map((x) => x.state), ["charged", "charged", "open"]);
});

test("a missing number holds back only itself, and is charged once it comes", async () => {
  const c = await running([SEO, ADS], "2031-01-10");
  await run(at("2031-01-10"));
  await run(at("2031-02-10"));
  assert.deepEqual((await invoices(c)).map((i) => i.amount), [330000, 330000], "the fixed price and the minimum, never a guess");
  const [u] = await usages(c);
  // Home counts by the real day.
  const needs = async () => (await rpc(ana, "home", { p_ws: ws })).data.needs.filter((n) => n.kind === "usage");
  const before = (await needs())[0]?.count ?? 0;
  await api(admin, "PATCH", `usages?id=eq.${u.id}`, { from_on: "2025-01-10", to_on: "2025-02-09" });
  assert.equal((await needs())[0].count, before + 1);
  await enter([{ id: u.id, count: 3000000 }]);
  const [late] = await usages(c, "state,charge_on");
  assert.equal(late.state, "told");
  // The day after tomorrow, without waiting for the next month.
  const soon = new Date(Date.parse(today()) + 2 * 86400e3).toISOString().slice(0, 10);
  assert.equal(late.charge_on, soon);
  const extra = async () => (await invoices(c, "amount,period_to,status,lines")).filter((i) => !i.period_to);
  await run(at(new Date(Date.parse(soon) - 86400e3).toISOString().slice(0, 10)));
  assert.equal((await extra()).length, 0, "not before that day");
  await run(at(soon));
  await run(at(soon));
  assert.deepEqual((await extra()).map((i) => [i.amount, i.status, i.lines.length]), [[150000, "paid", 1]]);
});

test("many clients at once, and what can't be sent stays with its reason", async () => {
  const [a, b, d] = await Promise.all([running([ADS], "2031-03-10"), running([ADS], "2031-03-10"), running([ADS], "2031-03-10")]);
  await run(at("2031-03-10"));
  const [[ua], [ub], [ud]] = await Promise.all([a, b, d].map((c) => usages(c)));
  await rpc(ana, "billing_pause", { p_company: b.id });
  const { data } = await enter([{ id: ua.id, count: 2000000 }, { id: ub.id, count: 2000000 }, { id: ud.id, count: -5 }]);
  assert.equal(data.told, 1);
  assert.deepEqual(Object.fromEntries(data.left.map((l) => [l.id, l.why])), { [ub.id]: "Billing is paused", [ud.id]: "Invalid number" });
  assert.match((await enter([{ id: ud.id, count: 1 }], cy)).data.message, /Only an owner or admin/);
  assert.match((await enter([{ id: ud.id, count: 1 }], ben)).data.message, /Workspace not found/);
  assert.equal((await enter([{ id: ud.id, count: 100.5 }])).data.left[0].why, "Invalid number", "money has no half cents");
  // Another agency's number isn't found from this one.
  const other = (await rpc(ben, "create_workspace", { p_name: "Agency C" })).data;
  assert.deepEqual((await rpc(ben, "usages_enter", { p_ws: other, p_rows: [{ id: ud.id, count: 1 }] })).data, { told: 0, asked: 0, none: 0, left: [] });
});

test("after billing ends, the last month is still settled", async () => {
  const c = await running([ADS], "2031-05-10");
  await rpc(ana, "billing_end", { p_company: c.id, p_now: false });
  await run(at("2031-05-10"));
  assert.equal((await bill(c)).status, "ended");
  const [u] = await usages(c);
  assert.equal(u.state, "open");
  assert.deepEqual((await enter([{ id: u.id, count: 2000000 }])).data.told, 1);
  const [t] = await usages(c, "charge_on");
  await run(at(t.charge_on));
  assert.deepEqual((await invoices(c)).map((i) => [i.amount, i.status]).sort(), [[150000, "paid"], [50000, "paid"]]);
});

test("a yearly increase and new prices leave a variable price alone", async () => {
  const c = await running([SEO, ADS], "2031-06-10", { yearly_bp: 1000 });
  const [p] = await get(`billing_parts?company_id=eq.${c.id}&select=quote_id,lines,raise_on`);
  assert.match((await rpc(ana, "billing_price", { p_quote: p.quote_id, p_line: "ads", p_price: 200000 })).data.message, /renewal/);
  await api(admin, "PATCH", `billing_parts?company_id=eq.${c.id}`, { raise_on: "2031-06-10", told_on: "2031-05-10" });
  await run(at("2031-06-10"));
  const [after] = await get(`billing_parts?company_id=eq.${c.id}&select=lines`);
  assert.deepEqual(after.lines.map((l) => l.price), [198000, 150000]);
  assert.ok((await rpc(ana, "billing_price", { p_quote: p.quote_id, p_line: "ads", p_price: null })).ok, "it can be removed");
});

test("saved services keep a variable price", async () => {
  const save = (rate, more = {}) => api(ana, "POST", "services?select=id,rate", { workspace_id: ws, name: "Ads", description: "", price: 150000, every: "month", rate, ...more });
  assert.deepEqual((await save(ADS.rate)).data[0].rate, ADS.rate);
  assert.ok(!(await save({ ...ADS.rate, most: 1000 })).ok);
  assert.ok(!(await save(ADS.rate, { every: "once" })).ok);
});

test("an amount the client approves on their billing day is charged that day, on an invoice of its own", async () => {
  const c = await running([TEXTS], "2031-07-10");
  await run(at("2031-07-10"));
  const [u] = await usages(c);
  await enter([{ id: u.id, count: 20, ask: true }]);
  await run(at("2031-08-10"));
  const { asks } = await page(c);
  assert.ok((await rpc(null, "usage_answer", { p_token: (await bill(c)).token, p_id: u.id, p_yes: true, p_statement: asks[0].statement, p_name: "Ana Ruiz" })).ok);
  // Approved after that morning's charge.
  await api(admin, "PATCH", `usages?id=eq.${u.id}`, { charge_on: "2031-08-10" });
  for (const time of ["16:00", "17:00"]) await run(at("2031-08-10", time));
  assert.deepEqual((await invoices(c)).slice(1).sort((a, b) => a.amount - b.amount), [{ due_on: "2031-08-10", status: "paid", amount: 60000 }, { due_on: "2031-08-10", status: "paid", amount: 240000 }]);
  await run(at("2031-09-10"));
  assert.deepEqual((await invoices(c)).at(-1), { due_on: "2031-09-10", status: "paid", amount: 60000 });
});
