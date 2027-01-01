import assert from "node:assert/strict";
import { test } from "node:test";
import { burnDown, daysLeft, estimateText, nextAfter, phaseOf, repeatText, seedOf, takesOver, unitLabel } from "../src/lib/planning.ts";

test("estimates read in the project's own unit", () => {
  assert.deepEqual([estimateText(2.5, "hours"), estimateText(1, "points"), estimateText(5, "sizes"), estimateText(4, "sizes"), estimateText(3, undefined)], ["2.5 h", "1 point", "L", "4", "3 h"]);
  assert.equal(unitLabel("sizes"), "Size");
});

test("a cycle is upcoming, running or ended", () => {
  assert.deepEqual([phaseOf({ start_on: "2027-01-02", ended_at: null }, "2027-01-01"), phaseOf({ start_on: "2027-01-01", ended_at: null }, "2027-01-01"), phaseOf({ start_on: "2027-01-01", ended_at: "x" }, "2027-01-01")], ["upcoming", "running", "ended"]);
  assert.deepEqual([daysLeft("2027-01-03", "2027-01-01"), daysLeft("2027-01-02", "2027-01-01"), daysLeft("2027-01-01", "2027-01-01")], ["2 days left", "1 day left", "Last day"]);
});

test("the chart keeps finished days, counts today live and leaves gaps where nothing was written down", () => {
  const c = { start_on: "2027-01-01", end_on: "2027-01-04" };
  const day = (d: string, total: number, done: number) => ({ day: d, total, done, work: total * 2, worked: done * 2 });
  const b = burnDown(c, [day("2027-01-01", 8, 2)], { total: 10, done: 6, work: 20, worked: 12 }, "2027-01-03", "tasks");
  assert.deepEqual(b.map((x) => x.left), [8, 6, null, 4, null]);
  assert.deepEqual(b.map((x) => x.ideal), [10, 7.5, 5, 2.5, 0]);
  assert.deepEqual(burnDown(c, [day("2027-01-01", 8, 2)], null, "2027-02-01", "work").map((x) => x.left), [16, 12, null, null, null]);
  assert.deepEqual(burnDown(c, [], null, "2026-12-01", "tasks").map((x) => [x.left, x.ideal]), [[null, 0], [null, 0], [null, 0], [null, 0], [null, 0]]);
});

test("a repeating task says when it comes", () => {
  const r = { step: 1, days: [], start_on: "2027-01-01" };
  assert.equal(repeatText({ ...r, every: "day" }), "Every day");
  assert.equal(repeatText({ ...r, every: "week" }), "Every week on Friday");
  assert.equal(repeatText({ ...r, every: "week", step: 2, days: [5, 0, 1] }), "Every 2 weeks on Monday, Friday and Sunday");
  assert.equal(repeatText({ ...r, every: "week", days: [1, 2, 3, 4, 5] }), "Every weekday");
  assert.equal(repeatText({ ...r, every: "month", step: 3 }), "Every 3 months on day 1");
  assert.equal(repeatText({ ...r, every: "month", start_on: "2027-01-31" }), "Every month on day 31, or the last day");
  assert.equal(repeatText({ ...r, every: "cycle" }), "At the start of each cycle");
});

test("a task as a seed counts its dates from its start, and drops a due date that's over", () => {
  const t = { title: "A", priority: "high", assignees: [], labels: [], estimate: null, start_on: "2027-01-01", due_at: "2027-01-05", modules: [], milestone_id: null, subs: [{ title: "B" }] };
  const s = seedOf(t, "2027-02-01");
  assert.deepEqual([s.start_in, s.due_in, s.subs], [0, 4, [{ title: "B" }]]);
  const late = seedOf({ ...t, start_on: null }, "2027-02-01");
  assert.deepEqual([late.start_in, late.due_in], [undefined, undefined]);
});

test("a repeat made from a task starts after it", () => {
  assert.deepEqual([nextAfter("day", "2026-12-31"), nextAfter("week", "2026-12-30"), nextAfter("cycle", "2026-12-30"), nextAfter("month", "2027-01-31"), nextAfter("month", "2026-12-15")], ["2027-01-01", "2027-01-06", "2026-12-31", "2027-02-28", "2027-01-15"]);
});

test("repeating work whose people are all gone says who gets it", () => {
  const here = ["ana", "max"];
  assert.equal(takesOver(["gus", "ana"], here, ["max", null]), null);
  assert.equal(takesOver([], here, ["max", null]), null);
  assert.equal(takesOver(["gus"], here, [null, "ana"]), "ana");
  assert.equal(takesOver(["gus"], here, ["lee", "max"]), "max");
  assert.equal(takesOver(["gus"], here, [null, "gus"]), "");
});
