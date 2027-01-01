import assert from "node:assert/strict";
import { test } from "node:test";
import { firstCharge, percent, raised, soonYearly } from "../src/lib/raises.ts";

const pct = (value: number, round = 0) => ({ kind: "percent" as const, value, round });
const amt = (value: number, round = 0) => ({ kind: "amount" as const, value, round });

test("a percentage, an amount, and rounding to 1, 5 and 10", () => {
  assert.equal(raised(180000, pct(500)), 189000);
  assert.equal(raised(123456, pct(350)), 127777);
  assert.equal(raised(123456, pct(350, 100)), 127800);
  assert.equal(raised(123456, pct(350, 500)), 128000);
  assert.equal(raised(123456, pct(350, 1000)), 128000);
  assert.equal(raised(100000, amt(5000)), 105000);
});
test("rounding never undoes an increase, and nothing stays nothing", () => {
  assert.equal(raised(10000, pct(100, 1000)), 11000);
  assert.equal(raised(10050, amt(1, 1000)), 11000);
  assert.equal(raised(0, pct(500)), 0);
  assert.equal(raised(5000, pct(0)), 5000);
  assert.equal(raised(99_999_990, pct(500)), 99_999_999);
});
test("the first charge on or after a day, also at the end of short months", () => {
  assert.equal(firstCharge("2027-01-10", "2027-01-01", 10), "2027-01-10");
  assert.equal(firstCharge("2027-01-10", "2027-03-10", 10), "2027-03-10");
  assert.equal(firstCharge("2027-01-10", "2027-03-11", 10), "2027-04-10");
  assert.equal(firstCharge("2027-01-31", "2027-02-15", 31), "2027-02-28");
  assert.equal(firstCharge("2027-12-31", "2027-12-31", 30), "2027-12-31");
  assert.equal(percent(250), "2.5%");
});

test("a yearly increase close to another one is pointed out", () => {
  const p = (raise_on: string | null, yearly_bp = 1000) => ({ raise_on, yearly_bp });
  assert.deepEqual(soonYearly([p("2027-09-01"), p("2027-03-01", 300)], "2027-01-15"), { bp: 300, on: "2027-03-01" });
  assert.deepEqual([soonYearly([p("2027-07-15")], "2027-01-15")?.on, soonYearly([p("2027-07-16")], "2027-01-15")], ["2027-07-15", null]);
  assert.equal(soonYearly([p("2027-02-28")], "2026-08-31")?.on, "2027-02-28", "a month without that day");
  assert.equal(soonYearly([p(null), p("2027-02-01", 0)], "2027-01-15"), null);
});
