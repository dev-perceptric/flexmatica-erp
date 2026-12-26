import assert from "node:assert/strict";
import { test } from "node:test";
import { ageOf, ages, daysText, fromFirst, lengthText, median, percent, monthLong, monthsBetween, monthShort, quoteMonths, shareOf, shares, ticks, type QuoteRow } from "../src/lib/reports.ts";

test("an axis has round steps, holds every value and has zero on it", () => {
  assert.deepEqual(ticks(0, 0), [0]);
  assert.deepEqual(ticks(0, 100), [0, 25, 50, 75, 100]);
  assert.deepEqual(ticks(0, 865_000), [0, 250_000, 500_000, 750_000, 1_000_000]);
  assert.deepEqual(ticks(-30, 70), [-50, -25, 0, 25, 50, 75]);
  assert.deepEqual(ticks(0, 1), [0, 0.25, 0.5, 0.75, 1]);
  for (let i = 0; i < 2000; i++) {
    const high = Math.floor(Math.random() * 10 ** (1 + (i % 9)));
    const low = i % 3 ? 0 : -Math.floor(Math.random() * high);
    const t = ticks(low, high);
    assert.ok(t.includes(0) && t[0]! <= low && t.at(-1)! >= high && t.length <= 8, `${low} to ${high}: ${t}`);
  }
});

test("a new agency sees six months, an older one starts at its first", () => {
  const months = (some: number) => Array.from({ length: 12 }, (_, i) => (i >= 12 - some ? 1 : 0));
  assert.equal(fromFirst(months(0), Boolean).length, 6);
  assert.equal(fromFirst(months(1), Boolean).length, 6);
  assert.equal(fromFirst(months(9), Boolean).length, 9);
  assert.equal(fromFirst(months(12), Boolean).length, 12);
  assert.equal(fromFirst([1, 1], Boolean).length, 2);
});

test("months keep their names and cross a year", () => {
  assert.deepEqual(monthsBetween("2026-11-01", "2027-02-09"), ["2026-11-01", "2026-12-01", "2027-01-01", "2027-02-01"]);
  assert.deepEqual([monthShort("2026-12-01"), monthLong("2027-01-01")], ["Dec", "January 2027"]);
});

const q = (more: Partial<QuoteRow>): QuoteRow => ({ id: "1", number: 1, company: "c", name: "C", renewal: false, currency: "USD", by: "ana@example.com", services: ["SEO"], sent: "2027-01-03", state: "signed", days: 2, monthly: 100, once: 0, ...more });

test("the share signed leaves out what can still be signed", () => {
  const rows = [q({}), q({ state: "pending" }), q({ state: "declined" }), q({ state: "expired" }), q({ state: "signed" })];
  assert.deepEqual(shareOf(rows), { sent: 5, signed: 2, closed: 4, share: 0.5 });
  assert.equal(shareOf([q({ state: "pending" })]).share, null);
  assert.deepEqual(quoteMonths({ first: "2026-12-01", today: "2027-01-20", rows }).map((m) => [m.month, m.signed, m.pending, m.declined, m.expired]), [["2026-12-01", 0, 0, 0, 0], ["2027-01-01", 2, 1, 1, 1]]);
});

test("a quote with two services counts for both, once each", () => {
  const rows = [q({ services: ["SEO", "Ads", "SEO"] }), q({ services: ["Ads"], state: "declined" }), q({ services: [], state: "pending" })];
  assert.deepEqual(shares(rows, (r) => r.services), [{ key: "Ads", sent: 2, signed: 1, closed: 2, share: 0.5 }, { key: "SEO", sent: 1, signed: 1, closed: 1, share: 1 }]);
  assert.equal(shares(Array.from({ length: 30 }, (_, i) => q({ services: [`S${i}`] })), (r) => r.services).length, 10);
});

test("ages, and other currencies stay out of the sum", () => {
  assert.deepEqual([0, 1, 30, 31, 60, 61, 90, 91, 900].map(ageOf), ["Not due", "1–30 days", "1–30 days", "31–60 days", "31–60 days", "61–90 days", "61–90 days", "Over 90 days", "Over 90 days"]);
  const row = (late: number, amount: number, currency = "USD") => ({ id: "1", number: 1, company: "c", name: "C", sale: null, due: "2027-01-01", late, amount, currency, failed: false });
  assert.deepEqual(ages({ currency: "USD", rows: [row(0, 5), row(31, 7), row(45, 1), row(45, 100, "EUR")] }).map((a) => [a.amount, a.count]), [[5, 1], [0, 0], [8, 2], [0, 0], [0, 0]]);
});

test("the middle one, and lengths in words", () => {
  assert.deepEqual([median([]), median([3]), median([5, 1, 3]), median([1, 2])], [null, 3, 3, 1.5]);
  assert.deepEqual([percent(0), percent(0.002), percent(0.256), percent(1)], ["0%", "<1%", "26%", "100%"]);
  assert.deepEqual([daysText(1), daysText(3), daysText(1.5)], ["1 day", "3 days", "1.5 days"]);
  assert.deepEqual([0, 1, 11, 12, 14, 25].map(lengthText), ["Under a month", "1 month", "11 months", "1 year", "1 year 2 months", "2 years 1 month"]);
});
