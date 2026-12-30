import assert from "node:assert/strict";
import { test } from "node:test";
import { amount, datesOf, engine, listed, overTime, readWidget, show, slots, workload, type Fact, type Facts } from "../src/lib/work.ts";

const today = "2030-05-15"; // A Wednesday.
const task = (id: string, more: Partial<Fact> = {}): Fact => ({ id, code: `WEB-${id}`, title: `Task ${id}`, project: "p1", state: "To do", kind: "todo", made: "2030-05-01", ...more });
const facts = (tasks: Fact[], more: Partial<Facts> = {}): Facts => ({
  today, since: "2028-01-01", projects: [{ id: "p1", name: "Website", client: "Northwind", in: "hours" }, { id: "p2", name: "Ads", in: "points" }], people: { a: "ana.hart@x.test", b: "ben@x.test" },
  states: [["To do", "todo"], ["Doing", "doing"], ["Done", "done"]], tasks, time: [], ...more,
});
const done = (id: string, day: string, took: number, more: Partial<Fact> = {}) => task(id, { state: "Done", kind: "done", done: day, took, ...more });

test("periods end today and compare with the same stretch before", () => {
  assert.deepEqual(datesOf("7", today), { from: "2030-05-09", to: today, before: { from: "2030-05-02", to: "2030-05-08" } });
  assert.deepEqual(datesOf("month", today), { from: "2030-05-01", to: today, before: { from: "2030-04-01", to: "2030-04-15" } });
  assert.deepEqual(datesOf("last_month", "2030-01-10"), { from: "2029-12-01", to: "2029-12-31", before: { from: "2029-11-01", to: "2029-11-30" } });
  assert.deepEqual(datesOf("quarter", today), { from: "2030-04-01", to: today, before: { from: "2030-01-01", to: "2030-02-14" } });
  assert.equal(datesOf("month", "2030-03-31").before.to, "2030-02-28", "a longer month doesn't run into itself");
});

test("a chart has days, weeks from Monday or months, and covers every day once", () => {
  assert.equal(slots({ from: "2030-05-09", to: today }).length, 7);
  const weeks = slots({ from: "2030-02-15", to: today });
  assert.deepEqual([weeks[0]!.from, weeks[0]!.to, weeks[1]!.from, weeks.at(-1)!.to], ["2030-02-15", "2030-02-17", "2030-02-18", today]);
  const months = slots({ from: "2029-05-16", to: today });
  assert.deepEqual([months.length, months[0]!.to, months.at(-1)!.from], [13, "2029-05-31", "2030-05-01"]);
  for (const s of [weeks, months]) for (let i = 1; i < s.length; i++) assert.equal(Date.parse(s[i]!.from) - Date.parse(s[i - 1]!.to), 864e5);
});

test("figures count what they say, and cancelled work nowhere", () => {
  const e = engine(facts([task("1", { due: "2030-05-14" }), task("2", { due: today }), done("3", "2030-05-10", 2), done("4", "2030-05-12", 5), done("5", "2030-04-02", 9), task("6", { state: "Cancelled", kind: "cancelled", done: "2030-05-10", took: 1 })]));
  const r = datesOf("month", today);
  assert.deepEqual((["made", "done", "open", "late", "took"] as const).map((m) => e.value(m, r)), [5, 2, 2, 1, 3.5]);
  assert.equal(e.value("took", { from: "2030-01-01", to: "2030-01-02" }), null);
  assert.deepEqual([amount("took", null), amount("took", 1), amount("logged", 90), amount("hours", 2.5)], ["—", "1 day", "1 h 30 min", "2.5 h"]);
});

test("a task of two people counts for both and shares its hours", () => {
  const e = engine(facts([task("1", { who: ["a", "b"], estimate: 6 }), task("2", { who: ["a"], estimate: 2 }), task("3"), task("4", { project: "p2", estimate: 8, who: ["b"] })]));
  const r = datesOf("30", today);
  assert.deepEqual(e.groups("open", e.items("open", r), "who").map((g) => [g.label, g.value]), [["Ana Hart", 2], ["Ben", 2], ["Nobody", 1]]);
  assert.deepEqual(e.groups("hours", e.items("hours", r), "who").map((g) => [g.label, g.value]), [["Ana Hart", 5], ["Ben", 3]], "points are no hours");
  assert.deepEqual(e.groups("open", e.items("open", r, [{ field: "who", not: true, values: ["a"] }]), "client").map((g) => [g.label, g.value]), [["No client", 1], ["Northwind", 1]]);
  assert.equal(e.items("open", r, [{ field: "who", not: false, values: [""] }]).length, 1, "nobody");
});

test("logged time follows who logged it, also without its task", () => {
  const e = engine(facts([task("1", { who: ["a"], type: "Bug" })], { time: [{ project: "p1", task: "1", who: "b", day: "2030-05-14", minutes: 30 }, { project: "p1", day: "2030-05-13", minutes: 15 }, { project: "p1", who: "b", day: "2030-01-13", minutes: 99 }] }));
  const r = datesOf("7", today);
  assert.deepEqual(e.groups("logged", e.items("logged", r), "who").map((g) => [g.label, g.value]), [["Ben", 30], ["Nobody", 15]]);
  assert.deepEqual(e.groups("logged", e.items("logged", r), "type").map((g) => [g.label, g.value]), [["Bug", 30], ["No type", 15]]);
});

test("created next to finished, and a split that keeps five colors", () => {
  const e = engine(facts([...Array.from({ length: 9 }, (_, i) => task(String(i), { made: today, labels: [`L${i}`] })), done("x", "2030-05-14", 1, { labels: ["L1", "L2"] })]));
  const flow = overTime(e, "flow", datesOf("7", today));
  assert.deepEqual([flow.series, flow.columns.at(-1)!.values, flow.columns.at(-2)!.values], [["Created", "Finished"], [9, 0], [0, 1]]);
  const split = overTime(e, "made", datesOf("7", today), { split: "labels" });
  assert.deepEqual([split.series.length, split.series.at(-1), split.columns.at(-1)!.values], [6, "The rest", [1, 1, 1, 1, 1, 4]]);
  assert.equal(overTime(e, "logged", datesOf("7", today)).empty, true);
});

test("the workload puts open tasks where they're due", () => {
  const e = engine(facts([task("1", { who: ["a"], due: "2030-05-14" }), task("2", { who: ["a"], due: "2030-05-19" }), task("3", { who: ["a"], due: "2030-05-20" }), task("4", { who: ["a"], due: "2030-06-02" }), task("5", { who: ["a"], due: "2030-06-03" }), task("6")]));
  assert.deepEqual(workload(e, "tasks").map(({ label, late, week, next, later, none, total }) => [label, late, week, next, later, none, total]), [["Ana Hart", 1, 1, 2, 1, 0, 5], ["Nobody", 0, 0, 0, 0, 1, 1]]);
});

test("a widget from anywhere opens, and what it shows holds no ids of people or addresses", () => {
  const e = engine(facts([task("1", { who: ["a"], due: "2030-05-01" }), done("2", "2030-05-10", 2, { who: ["b"] })]));
  for (const raw of [null, {}, { kind: "made up" }, { id: 4, kind: "over", split: "__proto__", every: 9 }, { kind: "table", measures: ["constructor", "done"], most: "x", filters: [null, { field: "toString" }, { field: "who", values: [1, "a"] }] }]) {
    const w = readWidget(raw);
    assert.ok(show(e, w, "30").title);
  }
  for (const kind of ["number", "over", "ranking", "progress", "table", "tasks"] as const) assert.doesNotMatch(JSON.stringify(show(e, readWidget({ id: "w", kind }), "30")), /@|"who":"a"|x\.test/);
  assert.deepEqual(show(e, readWidget({ id: "w", kind: "number", measure: "done" }), "30"), { id: "w", kind: "number", title: "Finished tasks", wide: 1, value: "1", sub: "0 in the period before" });
  const p = show(e, readWidget({ id: "w", kind: "progress", by: "project" }), "30");
  assert.deepEqual(p.kind === "progress" && p.rows, [{ label: "Website", done: 1, all: 2 }]);
  const t = show(e, readWidget({ id: "w", kind: "table", by: "who", measures: ["open", "took"] }), "30");
  assert.deepEqual(t.kind === "table" && t.rows, [{ label: "Ana Hart", cells: ["1", "—"] }, { label: "Ben", cells: ["0", "2 days"] }]);
  assert.deepEqual(listed(e, "late", datesOf("30", today)).map((r) => [r.code, r.late, r.who]), [["WEB-1", true, "Ana Hart"]]);
});
