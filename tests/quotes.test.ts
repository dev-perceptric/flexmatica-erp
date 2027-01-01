import assert from "node:assert/strict";
import { test } from "node:test";
import { addDays, blocked, box, newLine, statusOf, toBp, todayIn, type Line } from "../src/lib/quotes.ts";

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
