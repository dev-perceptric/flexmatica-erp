import assert from "node:assert/strict";
import { test } from "node:test";
import { addDays, blocked, box, freeLines, mixedTax, newLine, oneTax, paidTwice, pickedBefore, pickWords, priceWords, serviceLine, statusOf, taxesOf, toBp, todayIn, type Line } from "../src/lib/quotes.ts";

const line = (x: Partial<Line>): Line => ({ id: "a", name: "SEO", description: "", qty: 1, price: 180_000, every: "month", optional: false, picked: false, ...x });
const quote = { title: "SEO retainer", lines: [line({})], tax_bp: 0, expires_on: "2027-01-24" as string | null };

test("monthly and one-time are added up and taxed apart", () => {
  const lines = [line({}), line({ price: 50_000, every: "once" }), line({ price: 333, qty: 3, every: "once" })];
  assert.deepEqual(box(lines, "month", 825), { subtotal: 180_000, tax: 14_850, total: 194_850 });
  assert.deepEqual(box(lines, "once", 825), { subtotal: 50_999, tax: 4207, total: 55_206 });
});
test("an extra counts only once the client adds it", () => {
  const extra = line({ optional: true, price: 30_000 });
  assert.equal(box([line({}), extra], "month", 0).total, 180_000);
  assert.equal(box([line({}), { ...extra, picked: true }], "month", 0).total, 210_000);
});
test("half a cent of tax rounds up, also on very large sums", () => {
  assert.equal(box([line({ price: 50 })], "month", 100).tax, 1);
  assert.equal(box([line({ price: 99_999_999, qty: 9999 })], "month", 825).tax, 82_491_749_175);
});
test("a quote is sent only when nothing is missing", () => {
  const why = (q: Partial<typeof quote>, email: string | null = "ana@northwind.example") => blocked({ ...quote, ...q }, email, "2026-12-25", true);
  assert.equal(why({}), null);
  assert.equal(why({}, null), "Signatory with an email address required");
  assert.equal(why({ title: " " }), "Quote title required");
  assert.equal(why({ lines: [] }), "Service required");
  assert.equal(why({ lines: [line({ optional: true })] }), "At least one included service with a price required");
  assert.equal(why({ lines: [line({ price: 0 })] }), "At least one included service with a price required");
  assert.equal(why({ lines: [line({ price: 99_999_999 })] }), null);
  assert.equal(why({ lines: [line({ price: 99_999_999 }), line({ price: 1, optional: true })] }), "Total above the card payment limit");
  assert.equal(why({ expires_on: null }), null, "30 days after it is sent");
  assert.equal(why({ expires_on: "2026-12-24" }), "Expiry date in the past");
});
test("a quote expires after its last day in the agency's time zone", () => {
  const at = new Date("2027-01-25T03:00:00Z");
  assert.equal(statusOf({ status: "viewed", expires_on: "2027-01-24", paid_at: null }, todayIn("America/New_York", at)), "viewed");
  assert.equal(statusOf({ status: "viewed", expires_on: "2027-01-24", paid_at: null }, todayIn("Europe/London", at)), "expired");
  assert.equal(statusOf({ status: "signed", expires_on: "2020-01-01", paid_at: "2026-12-25" }, "2026-12-25"), "signed");
  assert.equal(statusOf({ status: "signed", expires_on: "2020-01-01", paid_at: null }, "2026-12-25"), "unpaid");
  assert.equal(addDays("2026-12-25", 14), "2027-01-08");
});
test("a tax rate is read as people type it", () => {
  assert.deepEqual(["8.25", "8,25 %", "", "100", "100.01", "abc", "-1"].map(toBp), [825, 825, 0, 10_000, null, null, null]);
});

test("sending needs Stripe, and a total a card can be charged", () => {
  const q = { title: "SEO", tax_bp: 0, expires_on: null, lines: [newLine("once", { id: "a", name: "Audit", price: 50 })] };
  assert.equal(blocked(q, "a@b.co", "2026-12-25", true), null);
  assert.equal(blocked(q, "a@b.co", "2026-12-25", false), "Stripe connection required");
  assert.equal(blocked(q, "a@b.co", "2026-12-25", true, true), "Unpaid invoice on this client");
  assert.equal(blocked({ ...q, lines: [{ ...q.lines[0]!, price: 49 }] }, "a@b.co", "2026-12-25", true), "Total below the card payment minimum");
  // 2.50 is enough in dollars and not in Swedish kronor.
  const small = { ...q, lines: [{ ...q.lines[0]!, price: 250 }] };
  assert.equal(blocked({ ...small, currency: "USD" }, "a@b.co", "2026-12-25", true), null);
  assert.equal(blocked({ ...small, currency: "SEK" }, "a@b.co", "2026-12-25", true), "Total below the card payment minimum");
});

test("a quote with one of two signatures is partly signed until it expires", () => {
  const q = { status: "viewed" as const, expires_on: "2027-01-10", paid_at: null, half: "2027-01-02T10:00:00Z" };
  assert.deepEqual([statusOf(q, "2027-01-10"), statusOf(q, "2027-01-11"), statusOf({ ...q, half: null }, "2027-01-10")], ["partial", "expired", "viewed"]);
});

test("a signed quote that was withdrawn isn't waiting for money, and a paid one stays signed", () => {
  const q = { status: "signed" as const, expires_on: null, paid_at: null, withdrawn_at: "2027-01-02T10:00:00Z" };
  assert.equal(statusOf(q, "2027-01-03"), "withdrawn");
  assert.equal(statusOf({ ...q, withdrawn_at: null }, "2027-01-03"), "unpaid");
  assert.equal(statusOf({ ...q, paid_at: "2027-01-01T10:00:00Z" }, "2027-01-03"), "signed");
});
test("a saved service keeps its id on the line, so its tasks follow", () => {
  const l = serviceLine({ id: "s1", name: "SEO", description: "Monthly", price: 900, every: "month", rate: null });
  assert.deepEqual([l.service, l.name, l.price, l.every, l.optional], ["s1", "SEO", 900, "month", false]);
});
test("a service without a price is named before sending, and never reads as 0.00", () => {
  const ads = line({ name: " Google Ads ", price: 0 });
  assert.deepEqual(freeLines([line({}), ads, line({ name: "Articles", price: 0, rate: { kind: "range", most: 100 } })]), ["Google Ads"]);
  const money = (n: number) => `$${n}`;
  assert.deepEqual([priceWords(ads, money), priceWords({ ...ads, optional: true }, money), priceWords(line({ price: 5, qty: 2 }), money)], ["Included", "Free", "$10"]);
});
test("recurring services the client pays for already are named", () => {
  const running = [{ name: "SEO", every: "month" as const }, { name: "Audit", every: "once" as const }];
  assert.deepEqual(paidTwice([line({ name: "seo " }), line({ name: "Audit", every: "once" }), line({ name: "Ads" })], running), ["seo"]);
});
test("what a client ticked comes back from the address, for the same version and only what's on offer", () => {
  const q = { version: 2, lines: [line({}), line({ id: "x", optional: true }), line({ id: "y", optional: true }), line({ id: "z", optional: true, package: "k" })], packages: [{ id: "k", name: "Basic", text: "", best: false }] };
  assert.deepEqual(pickedBefore(q, pickWords(2, ["k", "x"])), { extras: ["x"], pack: "k" });
  assert.deepEqual(pickedBefore(q, pickWords(2, ["a", "z", "gone"])), { extras: [], pack: undefined });
  assert.equal(pickedBefore(q, pickWords(1, ["x"])), null);
  assert.equal(pickedBefore(q, null), null);
  assert.equal(pickedBefore(q, "nonsense"), null);
});

test("a service with a tax rate of its own keeps it, and each rate is rounded by itself", () => {
  const lines: Line[] = [{ ...newLine("month", { name: "SEO", price: 120_000 }), tax_bp: 0 }, newLine("month", { name: "Hosting", price: 20_000 }), { ...newLine("month", { name: "Ads", price: 333 }), tax_bp: 500 }];
  assert.deepEqual(box(lines, "month", 825), { subtotal: 140_333, tax: 1667, total: 142_000 });
  assert.deepEqual(taxesOf(lines, "month", 825), [{ bp: 825, tax: 1650 }, { bp: 500, tax: 17 }]);
  assert.deepEqual([mixedTax(lines, 825), mixedTax(oneTax(lines), 825)], [true, false]);
  assert.equal(box(oneTax(lines), "month", 0).tax, 0);
});
