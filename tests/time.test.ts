import assert from "node:assert/strict";
import { test } from "node:test";
import { clock, periodOf, readTime, spans, sumBy, timeProblem, timeText, typed } from "../src/lib/time.ts";

test("time is read the ways people write it", () => {
  for (const [s, n] of [["1:30", 90], ["1h 30m", 90], ["1h30", null], ["90m", 90], ["1.5", 90], ["1,5", 90], [".25", 15], ["2h", 120], ["2 hours 5 min", 125], ["45 minutes", 45], ["0:07", 7], ["", null], ["soon", null], ["1:75", null], ["-1", null]] as const) assert.equal(readTime(s), n, s);
  assert.equal(readTime(typed(125)), 125);
  assert.match(timeProblem(null), /1:30/);
  assert.match(timeProblem(0), /1 minute/);
  assert.match(timeProblem(1441), /24 hours/);
  assert.equal(timeProblem(1440), "");
  // A timer that counted on two days.
  assert.equal(timeProblem(2880, 2), "");
  assert.match(timeProblem(2881, 2), /2 days can hold 48 hours/);
});
test("time is shown in hours and minutes", () => {
  assert.deepEqual([5, 60, 90, 0, 61200].map(timeText), ["5 min", "1 h", "1 h 30 min", "0 min", "1,020 h"]);
  assert.deepEqual([452, 3600, 90061].map(clock), ["0:07:32", "1:00:00", "25:01:01"]);
});
test("periods start on Monday and end with the month", () => {
  assert.deepEqual(periodOf("week", "2026-12-30"), { from: "2026-12-28", to: "2027-01-03" });
  assert.deepEqual(periodOf("week", "2027-01-03"), { from: "2026-12-28", to: "2027-01-03" });
  assert.deepEqual(periodOf("last_week", "2026-12-28"), { from: "2026-12-21", to: "2026-12-27" });
  assert.deepEqual(periodOf("month", "2028-02-10"), { from: "2028-02-01", to: "2028-02-29" });
  assert.deepEqual(periodOf("last_month", "2027-01-31"), { from: "2026-12-01", to: "2026-12-31" });
  assert.deepEqual(periodOf("year", "2027-01-31"), { from: "2027-01-01", to: "2027-12-31" });
});
test("sums and chart columns cover every day once", () => {
  const r = (day: string, user_id: string, minutes: number, billable = 0) => ({ day, project_id: "p", user_id, person: "", minutes, billable });
  assert.deepEqual(sumBy([r("2027-01-01", "a", 30), r("2027-01-02", "b", 60, 60), r("2027-01-03", "a", 45, 15)], (x) => x.user_id!), [{ key: "a", minutes: 75, billable: 15 }, { key: "b", minutes: 60, billable: 60 }]);
  for (const [a, b, n, by] of [["2027-01-01", "2027-01-31", 31, "day"], ["2027-01-01", "2027-03-31", 14, "week"], ["2027-01-15", "2027-12-31", 12, "month"]] as const) {
    const s = spans(a, b);
    assert.deepEqual([s.length, s[0]!.from, s.at(-1)!.to, s[0]!.by], [n, a, b, by]);
    for (let i = 1; i < s.length; i++) assert.equal(Date.parse(s[i]!.from) - Date.parse(s[i - 1]!.to), 864e5);
  }
});
