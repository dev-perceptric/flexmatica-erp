import assert from "node:assert/strict";
import { test } from "node:test";
import { emailText, letter, type Facts, type Mail } from "../src/lib/emails.ts";
import { needWords, type Need } from "../src/lib/home.ts";
import { newLine, type Line } from "../src/lib/quotes.ts";
import { addPart, dropPart, kindOf, monthsOn, partName, planSums, quotePlanBlocked, scheduleWords, starter, whenWords, type Plan } from "../src/lib/plans.ts";
import { backWords } from "../src/lib/openBill.ts";
import { saleBlocked, saleState, stepFrom, type OpenSale, type SaleTerms } from "../src/lib/sales.ts";
import { buildTimeline } from "../src/lib/timeline.ts";

const line = (price: number, name = "Website") => ({ id: "a", name, description: "", qty: 1, price, every: "once", optional: false }) as unknown as Line;
const terms: SaleTerms = { plan: [], due_days: 7, repeat: null };
const half = starter("half");

test("a plan adds up to the cent, and the last payment takes the rest", () => {
  for (const total of [101, 99999, 433000, 9999999]) for (const plan of [half, starter("steps"), starter("monthly", 7), starter("monthly", 12)]) assert.equal(planSums(plan, total).reduce((a, b) => a + b), total);
  assert.deepEqual(planSums(half, 101), [51, 50]);
  assert.deepEqual(planSums(starter("monthly", 3), 1000000), [333333, 333333, 333334]);
  assert.deepEqual(planSums(starter("steps"), 1000000), [400000, 300000, 300000]);
  assert.deepEqual(planSums([{ ...half[0]!, percent: undefined, amount: 250000 }, half[1]!], 1000000), [250000, 750000]);
});

test("changing a plan keeps it one that can be saved", () => {
  const more = addPart(starter("monthly", 2));
  assert.deepEqual(more.map((p) => [p.id, p.when, p.n]), [["p1", "start", undefined], ["p2", "months", 1], ["p3", "months", 2]]);
  assert.equal(kindOf(more), "monthly");
  const steps = dropPart(starter("steps"), "p3");
  assert.deepEqual([steps.length, steps[1]!.percent, kindOf(steps)], [2, undefined, "steps"]);
  assert.equal(kindOf(half), "half");
  assert.deepEqual([monthsOn("2027-01-31", 1), monthsOn("2027-11-30", 3)], ["2027-02-28", "2028-02-29"]);
  assert.deepEqual([whenWords(more[1]!, "At signing"), whenWords(more[0]!, "At signing"), whenWords(more[1]!, "At signing", "2027-01-31"), whenWords(half[1]!, "")], ["After 1 month", "At signing", "Feb 28, 2027", "On completion"]);
});

test("a period ends on the same day, or the last one of a shorter month", () => {
  assert.equal(stepFrom("2027-01-31", "month"), "2027-02-28");
  assert.equal(stepFrom("2027-11-30", "quarter"), "2028-02-29");
  assert.equal(stepFrom("2028-02-29", "year"), "2029-02-28");
});

test("an invoice says what it still needs", () => {
  const why = (s: object, email: string | null = "a@b.test", stripe = true) => saleBlocked({ ...terms, lines: [line(400000)], tax_bp: 0, ...s }, email, "2027-01-10", stripe);
  assert.equal(why({}), null);
  assert.match(why({}, null)!, /email address/);
  assert.match(why({ lines: [] })!, /Service required/);
  assert.match(why({ lines: [line(400000, " ")] })!, /name required/);
  assert.match(why({ lines: [line(0)] })!, /price required/);
  assert.match(why({ plan: [{ ...half[0]!, percent: 10 }, half[1]!], lines: [line(200)] })!, /minimum/);
  const dated = (on: string | null): Plan => [half[0]!, { id: "p2", name: "Balance", when: "date", on }];
  assert.match(why({ plan: dated("2027-01-10") })!, /after the first payment/);
  assert.match(why({ plan: dated(null) })!, /date required/);
  assert.equal(why({ plan: dated("2027-01-11") }), null);
  assert.match(why({ plan: [half[0]!, { ...half[1]!, name: " " }] })!, /Payment name/);
  assert.match(why({ plan: [{ id: "p1", name: "a", when: "start", amount: 400000 }, half[1]!] })!, /above the total/);
  assert.ok(why({}, "a@b.test", false));
});

test("a quote's plan fits every package, and a contract says when the project is paid", () => {
  const day = "2026-12-26";
  const plan: Plan = [{ id: "p1", name: "Deposit", amount: 50000, when: "start" }, { id: "p2", name: "Balance", when: "done" }];
  const site = (price: number, more: Partial<Line> = {}) => newLine("once", { name: "Site", price, ...more });
  const packages = ["Basic", "Plus"].map((name) => ({ id: name, name, text: "", best: false }));
  assert.equal(quotePlanBlocked(plan, { lines: [site(100000)], packages: [], tax_bp: 0 }, day), null);
  assert.equal(quotePlanBlocked(plan, { lines: [site(40000, { package: "Basic", optional: true }), site(100000, { package: "Plus", optional: true })], packages, tax_bp: 0 }, day), "Payments above the total in Basic");
  assert.equal(quotePlanBlocked(plan, { lines: [site(40000, { optional: true }), site(90000, { optional: true })], packages: [], tax_bp: 0 }, day), "Payments above the total");
  assert.equal(quotePlanBlocked(plan, { lines: [newLine("month", { name: "SEO", price: 100000 })], packages: [], tax_bp: 0 }, day), null, "nothing to split");
  assert.equal(quotePlanBlocked([plan[0]!, { ...plan[1]!, when: "date", on: day }], { lines: [site(100000)], packages: [], tax_bp: 0 }, day), "Payment dates after the first payment required");
  assert.equal(scheduleWords(plan, 100000, "USD"), "$500.00 at signing and $500.00 when the work is complete");
  assert.equal(scheduleWords([{ ...plan[0]!, amount: undefined, percent: 40 } as Plan[number], { id: "a", name: "Design", percent: 30, when: "done" }, { id: "b", name: "Copy", percent: 10, when: "months", n: 1 }, { id: "c", name: "Launch", when: "done" }], 100000, "USD"), "$400.00 at signing, $300.00 for “Design” when that work is complete, $100.00 1 month after the first payment and $200.00 for “Launch” when that work is complete");
  assert.deepEqual([scheduleWords([], 100000, "USD"), scheduleWords(plan, 0, "USD")], ["$1,000.00 at signing", "None"]);
});

test("where an invoice stands", () => {
  const say = (s: object, ...c: [string, number, string?][]) => saleState({ status: "sent", parts: 0, repeat: null, stopped: false, failing: false, ...s } as Parameters<typeof saleState>[0], c.map(([status, part, due_on = "2027-01-10"]) => ({ status, part, due_on }) as never), "2027-01-10").label;
  assert.equal(say({}, ["due", 1]), "Payment due");
  assert.equal(say({}, ["due", 1, "2027-01-09"]), "Overdue");
  assert.equal(say({ failing: true }, ["due", 1, "2027-01-09"]), "Payment failed");
  assert.equal(say({ parts: 3 }, ["paid", 1]), "Partially paid");
  assert.equal(say({ parts: 3 }, ["paid", 1], ["due", 2]), "Payment due");
  assert.equal(say({ parts: 2 }, ["paid", 1], ["paid", 2]), "Paid");
  assert.equal(say({ parts: 2, stopped: true }, ["paid", 1]), "Paid");
  assert.equal(say({ repeat: "quarter" }, ["paid", 1]), "Quarterly");
  assert.equal(say({ repeat: "quarter", stopped: true }, ["paid", 1]), "Paid");
  assert.equal(say({}, ["processing", 1]), "Processing");
  assert.deepEqual([partName(half, 2), partName([], 1)], ["Balance", "Payment"]);
});

const sale = (more: Partial<OpenSale> = {}): OpenSale => ({ ...terms, agency: "Bright Search", logo: null, mine: false, client: "Harbor Law", email: "ana@client.test", id: "s", number: 1004, status: "sent", note: "", lines: [line(400000)], tax_bp: 0, currency: "USD", sent_on: "2027-01-03", next_on: null, stopped: false, failure: null, needs_card: false, card: null,
  terms: { due: 200000, keep: true, ready: true, started: false, last: null, later: null, plan: [{ part: 2, name: "Balance", amount: 200000, on: null }], ways: [], early: null },
  charges: [{ number: 1004, part: 1, token: "t", status: "due", amount: 200000, due_on: "2027-01-10", paid_on: null, method: null, kind: null, brand: null, last4: null, expected_on: null, refunded: false }], plan: half, ...more });
const write = (kind: string, s: OpenSale, data: object = {}) => {
  const m = { id: "e", kind, to: "ana@client.test", name: "Ana", reply: "sam@agency.test", data, tries: 1, made: "2027-01-03T12:00:00Z", workspace: "w", agency: "Bright Search", client: "Harbor Law", sale: { id: "s", token: "SALE" } } as unknown as Mail;
  const l = letter(m, { sale: s } as Facts, "https://app.example.test");
  return l && emailText(m, l);
};

test("an invoice's email leads to its own page, and says what comes later", () => {
  const text = write("invoice", sale())!;
  assert.match(text, /\$2,000\.00/);
  assert.match(text, /January 10, 2027/);
  assert.match(text, /Balance/);
  assert.match(text, /https:\/\/app\.example\.test\/p\/SALE/);
});

test("a notice names the payment and its day, and is left out once that payment isn't to come", () => {
  const s = sale();
  const dated = { ...s, card: { kind: "card" as const, brand: "visa", last4: "4242" }, terms: { ...s.terms, plan: [{ part: 2, name: "Balance", amount: 200000, on: "2027-02-10" }] } };
  assert.match(write("invoice_soon", dated, { part: 2 })!, /charged automatically[\s\S]*February 10, 2027[\s\S]*4242/);
  assert.match(write("invoice_soon", { ...dated, card: null }, { part: 2 })!, /payment link will follow/);
  assert.match(write("invoice_moved", dated, { part: 2, was: "2027-01-20" })!, /January 20, 2027[\s\S]*February 10, 2027/);
  assert.equal(write("invoice_soon", s, { part: 2 }), null);
  assert.equal(write("invoice_soon", dated, { part: 3 }), null);
});

test("nothing is asked for once it's paid or cancelled", () => {
  const paid = sale({ charges: [{ ...sale().charges[0]!, status: "paid" }] });
  for (const kind of ["invoice", "invoice_reminder", "invoice_failed"]) {
    assert.equal(write(kind, paid), null, `${kind}, paid`);
    assert.equal(write(kind, sale({ status: "void" })), null, `${kind}, cancelled`);
  }
  assert.equal(write("invoice_failed", sale()), null, "it hasn't failed");
});

test("Home and the client's activity name the invoice", () => {
  const say = (n: Partial<Need>) => needWords({ company: "c", name: "Northwind", sale: "s", number: 1004, ...n } as Need, (d) => `<${d}>`);
  assert.equal(say({ kind: "overdue", day: "2027-01-10" }), "Invoice 1004, due <2027-01-10>");
  assert.match(say({ kind: "failed", note: "Card declined: expired card", day: null, card: true }), /^Invoice 1004\. Card declined: expired card/);
  const s = { id: "s", number: 1004, sent_at: "2027-01-03T10:00:00Z", viewed_at: "2027-01-03T11:00:00Z" };
  const [month] = buildTimeline({ id: "c", created_at: "2027-01-01T09:00:00Z", notes: [], deals: [], contacts: [], tasks: [], quotes: [], payments: [], sales: [s, { id: "d", number: null, sent_at: null, viewed_at: null }], meetings: [] });
  assert.deepEqual(month!.rows.map((r) => (r.kind === "invoice" ? r.what : r.kind)), ["viewed", "sent", "client"]);
});

test("what was given back, on the invoice", () => {
  const say = (amount: number, of: number, invoice: number, on: string | null = "2027-01-05") => backWords({ amount, of, on }, invoice, "USD", (d) => `<${d}>`);
  assert.equal(say(40000, 100000, 100000), "Refunded $400.00 on <2027-01-05>. Net paid: $600.00");
  assert.equal(say(100000, 100000, 100000), "Refunded $1,000.00 on <2027-01-05>");
  assert.equal(say(40000, 100000, 100000, null), "Refunded $400.00. Net paid: $600.00");
  // One payment for two months: nobody knows which month the money was for.
  assert.equal(say(40000, 360000, 180000), "Refunded $400.00 of a payment of $3,600.00 on <2027-01-05>");
  assert.equal(say(360000, 360000, 180000), "Refunded $1,800.00 on <2027-01-05>");
});
