import assert from "node:assert/strict";
import { test } from "node:test";
import { emailText, letter, type Facts, type Mail } from "../src/lib/emails.ts";
import { needWords, type Need } from "../src/lib/home.ts";
import type { Line } from "../src/lib/quotes.ts";
import { partName, saleBlocked, saleState, split, stepFrom, type OpenSale, type SaleTerms } from "../src/lib/sales.ts";
import { buildTimeline } from "../src/lib/timeline.ts";

const line = (price: number, name = "Website") => ({ id: "a", name, description: "", qty: 1, price, every: "once", optional: false }) as unknown as Line;
const terms: SaleTerms = { pay: "full", percent: 50, balance: "done", balance_on: null, due_days: 7, repeat: null };

test("a deposit and its balance add up to the cent", () => {
  for (const total of [100, 101, 99999, 433000, 7]) for (const p of [10, 25, 33, 50, 75, 90]) { const s = split(total, p); assert.equal(s.deposit + s.balance, total); }
  assert.deepEqual(split(101, 50), { deposit: 51, balance: 50 });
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
  assert.match(why({ pay: "deposit", percent: 10, lines: [line(200)] })!, /minimum/);
  assert.match(why({ pay: "deposit", balance: "date", balance_on: "2027-01-01" })!, /Balance date/);
  assert.ok(why({}, "a@b.test", false));
});

test("where an invoice stands", () => {
  const say = (s: object, ...c: [string, number, string?][]) => saleState({ status: "sent", pay: "full", repeat: null, stopped: false, failing: false, ...s } as Parameters<typeof saleState>[0], c.map(([status, part, due_on = "2027-01-10"]) => ({ status, part, due_on }) as never), "2027-01-10").label;
  assert.equal(say({}, ["due", 1]), "Payment due");
  assert.equal(say({}, ["due", 1, "2027-01-09"]), "Overdue");
  assert.equal(say({ failing: true }, ["due", 1, "2027-01-09"]), "Payment failed");
  assert.equal(say({ pay: "deposit" }, ["paid", 1]), "Deposit paid");
  assert.equal(say({ pay: "deposit" }, ["paid", 1], ["due", 2]), "Balance due");
  assert.equal(say({ pay: "deposit" }, ["paid", 1], ["paid", 2]), "Paid");
  assert.equal(say({ pay: "deposit", stopped: true }, ["paid", 1]), "Paid");
  assert.equal(say({ repeat: "quarter" }, ["paid", 1]), "Quarterly");
  assert.equal(say({ repeat: "quarter", stopped: true }, ["paid", 1]), "Paid");
  assert.equal(say({}, ["processing", 1]), "Processing");
  assert.equal(partName("deposit", 2), "Balance");
});

const sale = (more: Partial<OpenSale> = {}): OpenSale => ({ ...terms, agency: "Bright Search", logo: null, mine: false, client: "Harbor Law", email: "ana@client.test", id: "s", number: 1004, status: "sent", note: "", lines: [line(400000)], tax_bp: 0, currency: "USD", sent_on: "2027-01-03", next_on: null, stopped: false, failure: null, needs_card: false, card: null,
  terms: { due: 200000, keep: true, ready: true, started: false, last: null, later: { amount: 200000, on: null, every: null }, ways: [] },
  charges: [{ number: 1004, part: 1, token: "t", status: "due", amount: 200000, due_on: "2027-01-10", paid_on: null, method: null, kind: null, brand: null, last4: null, expected_on: null, refunded: false }], pay: "deposit", ...more });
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
