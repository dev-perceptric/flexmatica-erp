import assert from "node:assert/strict";
import { test } from "node:test";
import { blocked, newLine, packFacts, roomOf, type Line, type Rate } from "../src/lib/quotes.ts";
import { amountOf, chargeDay, exampleOf, outcome, rateWords, readCount, roomWords, usageWords, withTax } from "../src/lib/rates.ts";

const ADS: Rate = { kind: "share", of: "ad spend", bp: 1000, most: 500_000 };
const TEXTS: Rate = { kind: "unit", unit: "article", each: 15_000, most: 180_000 };
const HELP: Rate = { kind: "range", most: 90_000 };
const line = (x: Partial<Line>): Line => ({ id: "a", name: "Ads", description: "", qty: 1, price: 150_000, every: "month", optional: false, picked: false, ...x });

test("each kind of price in the words the client agrees to", () => {
  assert.equal(rateWords({ price: 150_000, rate: ADS }, "USD"), "10% of ad spend, at least $1,500.00 and at most $5,000.00 a month");
  assert.equal(rateWords({ price: 60_000, rate: TEXTS }, "USD"), "$150.00 per article, at least $600.00 and at most $1,800.00 a month");
  assert.equal(rateWords({ price: 50_000, rate: HELP }, "USD"), "$500.00 to $900.00 a month");
  assert.equal(roomWords([line({ rate: ADS })], 1000, "USD"), ", plus up to $3,850.00 a month for variable prices, announced two days before each charge");
  assert.equal(roomWords([line({})], 1000, "USD"), "");
});
test("an example lies between the minimum and the maximum", () => {
  assert.equal(exampleOf({ price: 150_000, rate: ADS }, "USD"), "10% of $30,000.00 ad spend = $3,000.00");
  assert.equal(exampleOf({ price: 60_000, rate: TEXTS }, "USD"), "8 × $150.00 per article = $1,200.00");
  assert.equal(exampleOf({ price: 50_000, rate: HELP }, "USD"), null);
  assert.equal(exampleOf({ price: 0, rate: { ...TEXTS, each: 0 } }, "USD"), null);
});
test("a number becomes an amount, held between the limits", () => {
  assert.deepEqual(outcome(ADS, 150_000, 2_400_000), { full: 240_000, counts: 240_000, extra: 90_000, over: false });
  assert.deepEqual(outcome(ADS, 150_000, 100), { full: 10, counts: 150_000, extra: 0, over: false });
  assert.deepEqual(outcome(TEXTS, 60_000, 20), { full: 300_000, counts: 180_000, extra: 120_000, over: true });
  assert.equal(amountOf(TEXTS, 2.35), 35_250);
  assert.equal(amountOf(ADS, 105), 11, "half a cent goes up");
  assert.equal(usageWords(TEXTS, 6.5, "USD"), "6.5 × $150.00 per article = $975.00");
  assert.equal(withTax(90_000, 825), 97_425);
});
test("what's typed is read as units or money, and nothing isn't zero", () => {
  assert.equal(readCount(TEXTS, "", "USD"), undefined);
  assert.equal(readCount(TEXTS, "0", "USD"), 0);
  assert.equal(readCount(TEXTS, "1,200", "USD"), 1200);
  assert.equal(readCount(TEXTS, "7,5", "USD"), 7.5);
  assert.equal(readCount(TEXTS, "7.123", "USD"), null);
  assert.equal(readCount(TEXTS, "-3", "USD"), null);
  assert.equal(readCount(ADS, "$24,000", "USD"), 2_400_000);
  assert.equal(readCount(ADS, "-5", "USD"), null);
  assert.equal(readCount(ADS, "a lot", "USD"), null);
});
test("it joins the payment right after its month, while two days are left", () => {
  const b = { status: "active", next_on: "2027-03-10" };
  assert.equal(chargeDay(b, "2027-03-09", "2027-03-08"), "2027-03-10");
  assert.equal(chargeDay(b, "2027-03-09", "2027-03-09"), "2027-03-11");
  assert.equal(chargeDay(b, "2027-02-09", "2027-03-01"), "2027-03-03", "a late one doesn't wait a month");
  assert.equal(chargeDay({ ...b, status: "ended" }, "2027-03-09", "2027-03-01"), "2027-03-03");
});
test("a quote with an unfinished variable price isn't sent", () => {
  const why = (l: Partial<Line>, more = {}) => blocked({ title: "Ads", lines: [line(l)], tax_bp: 0, expires_on: null, ...more }, "a@b.test", "2027-01-01", true);
  assert.equal(why({ rate: ADS }), null);
  assert.equal(why({ rate: ADS, price: 0 }), "Monthly minimum required for Ads");
  assert.equal(why({ rate: { ...ADS, bp: 0 } }), "Variable price required for Ads");
  assert.equal(why({ rate: { ...ADS, most: 150_000 } }), "Maximum above the minimum required for Ads");
  assert.equal(why({ rate: { ...ADS, most: 99_999_999 } }, { tax_bp: 100 }), "Total above the card payment limit");
  assert.equal(why({ rate: ADS }, { yearly_bp: 500 }), "A yearly increase needs a fixed recurring price");
});
test("totals count the minimum, and the room above it apart", () => {
  const lines = [line({ rate: ADS, optional: true, package: "p" }), line({ id: "b", price: 100_000 })];
  assert.deepEqual([packFacts(lines, "p").totals, packFacts(lines, "p").room], [[{ every: "month", total: 250_000 }], 350_000]);
  assert.equal(roomOf([line({ rate: ADS, optional: true })], 0), 0, "an extra nobody added");
  assert.ok(!("rate" in newLine("month", { rate: null })));
});
