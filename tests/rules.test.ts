import assert from "node:assert/strict";
import { test } from "node:test";
import { formulaProblem, refsOf, toIds, toNames, work, type FormulaValue } from "../src/lib/formula.ts";
import { aroundApproval, fieldsFor, fitsIn, formulaOf, ruleProblem, ruleText, startsIn, wayOut, type FlowState, type Rule, type TaskField, type Words } from "../src/lib/rules.ts";

const has: Record<string, FormulaValue> = { hours: 7.5, rate: 80, note: "Rush", none: null, due: { day: "2030-03-01" }, start: { day: "2030-02-20" } };
const is = (f: string) => work(f, (k) => has[k]!, "2030-02-25");

test("a formula counts, compares and joins", () => {
  assert.equal(is("1 + 2 * 3"), 7);
  assert.equal(is("(1 + 2) * 3 - 4 / 2"), 7);
  assert.equal(is("10 - 3 - 2"), 5);
  assert.equal(is("-2 * -3"), 6);
  assert.equal(is("0.1 + 0.2"), 0.3);
  assert.equal(is("{hours} * {rate}"), 600);
  assert.equal(is('IF({hours} > 5, "Large", "Small")'), "Large");
  assert.equal(is('if({note} = "rush", 1, 0)'), 1);
  assert.equal(is('CONCAT({note}, " ", {hours})'), "Rush 7.5");
  assert.equal(is('UPPER({note}) & "!"'), "RUSH!");
  assert.equal(is("ROUND(2.345, 2)"), 2.35);
  assert.equal(is("ROUND(1.005, 2)"), 1.01);
  assert.equal(is("SUM({hours}, {none}, 2)"), 9.5);
  assert.equal(is("MAX(1, 5, 3)"), 5);
  assert.equal(is('LEN("héllo")'), 5);
});
test("dates go some days on, and two of them make a number", () => {
  assert.equal(is("{due} - {start}"), 9);
  assert.deepEqual(is("{start} + 14"), { day: "2030-03-06" });
  assert.equal(is("DAYS(TODAY(), {due})"), 4);
  assert.equal(is("{due} > TODAY()"), true);
  assert.equal(is('{due} = "2030-03-01"'), true);
  assert.equal(is('{due} < "2030-03-02"'), true);
});
test("nothing filled in gives no answer, and says so where it's asked", () => {
  assert.equal(is("{none} * 2"), null);
  assert.equal(is("ROUND({none})"), null);
  assert.equal(is('IF(EMPTY({none}), "Ask", "Fine")'), "Ask");
});
test("what can't be worked out says why", () => {
  for (const [f, why] of [["1 +", /stops halfway/], ["(1 + 2", /\) is missing/], ["1 2", /between two values/], ["FOO(1)", /isn't a function/], ["ROUND()", /takes/], ["1 / 0", /zero/], ['"a" * 2', /text/], ["{due} * 2", /days on or back/], ["1 $ 2", /Can't read/], ["{due} + {start}", /subtracted/], [`${"(".repeat(200)}1`, /nested/]] as const) assert.throws(() => is(f), why, f);
});
test("names become ids and back, also when they look alike", () => {
  const fields = [{ id: "a1", name: "Budget", kind: "number", formula: "" }, { id: "b2", name: "Due date", kind: "date", formula: "" }];
  const kept = toIds('{budget} * 2 + {Estimate} & "{Budget}" & {Due Date}', fields);
  assert.equal(kept, '{a1} * 2 + {estimate} & "{Budget}" & {b2}');
  assert.equal(toNames(kept, fields), '{Budget} * 2 + {Estimate} & "{Budget}" & {Due date}');
  assert.deepEqual(refsOf(kept), ["a1", "estimate", "b2"]);
});
test("a formula can't use a field that isn't there, or its own answer", () => {
  const f = (id: string, formula: string) => ({ id, name: id, kind: "formula", formula });
  assert.match(formulaProblem("{Nope} + 1", [], null)!, /no field called Nope/);
  assert.match(formulaProblem("{b}", [f("a", "1"), f("b", "{a}")], "a")!, /own answer/);
  assert.equal(formulaProblem("{b} + 1", [f("a", "1"), f("b", "2")], "a"), null);
  assert.equal(formulaProblem("", [], null), "Formula required");
});

const field = (id: string, kind: TaskField["kind"], more: Partial<TaskField> = {}): TaskField => ({ id, name: id, kind, options: [], formula: "", about: "", type_ids: [], required: false, is_off: false, position: 0, ...more });
test("a formula reads a task's own fields, and one that goes round says so", () => {
  const fields = [field("size", "choice", { options: [{ id: "o1", name: "Big", color: "red" }] }), field("sum", "formula", { formula: '{size} & " " & {estimate}' }), field("x", "formula", { formula: "{y}" }), field("y", "formula", { formula: "{x}" }), field("ok", "yes")];
  const t = { title: "T", type_id: null, state_id: null, priority: "none", estimate: 3, start_on: null, due_at: null, created_at: "2030-01-01T10:00:00Z", done_at: null, fields: { size: "o1" } };
  const around = { fields, states: [], name: (x: string) => x, today: "2030-01-02", zone: "America/New_York" };
  assert.deepEqual(formulaOf(fields[1]!, t, around), { value: "Big 3", problem: null });
  assert.match(formulaOf(fields[2]!, t, around).problem!, /own answer/);
  assert.match(formulaOf({ formula: "{gone}" }, t, around).problem!, /deleted/);
  assert.equal(formulaOf({ formula: "IF({ok}, 1, 2)" }, t, around).value, 2);
});
test("which fields a type has, and what goes inside what", () => {
  const fields = [field("all", "text"), field("bugs", "text", { type_ids: ["bug"] }), field("off", "text", { is_off: true })];
  assert.deepEqual(fieldsFor(fields, "bug").map((f) => f.id), ["all", "bugs"]);
  assert.deepEqual(fieldsFor(fields, null).map((f) => f.id), ["all"]);
  const type = (level: number) => ({ id: String(level), name: "", color: "sky" as const, about: "", level, position: 0, is_default: false, is_off: false });
  assert.equal(fitsIn(type(0), type(0)), true);
  assert.equal(fitsIn(type(0), type(1)), true);
  assert.equal(fitsIn(type(1), type(1)), false);
  assert.equal(fitsIn(type(1), type(0)), false);
});
test("a day in a formula is the agency's own", () => {
  const t = { title: "T", type_id: null, state_id: null, priority: "none", estimate: null, start_on: null, due_at: null, created_at: "2030-01-02T03:00:00Z", done_at: "2030-02-01T12:00:00Z", fields: {} };
  const at = (zone: string, formula: string) => formulaOf({ formula }, t, { fields: [], states: [], name: (x) => x, today: "2030-02-02", zone }).value;
  assert.deepEqual([at("America/New_York", "DAYS({done}, {created})"), at("Europe/Warsaw", "DAYS({done}, {created})")], [-31, -30]);
});
test("where a task can go from its column", () => {
  const s = (id: string, more: Partial<FlowState> = {}): FlowState => ({ id, name: id, kind: "todo", position: 0, no_new: false, moves: [], yes_to: null, no_to: null, approvers: [], ...more });
  const states = [s("a", { moves: [{ to: "b", by: ["joe"] }] }), s("b", { yes_to: "c", no_to: "a" }), s("c")];
  const to = (from: string, me = "joe", manages = false, on = true) => wayOut(states, from, on, me, manages).map((x) => x.id);
  assert.deepEqual(to("a"), ["a", "b"]);
  assert.deepEqual(to("a", "eve"), ["a"]);
  assert.deepEqual(to("a", "eve", true), ["a", "b"]);
  assert.deepEqual(to("b"), ["b"]);
  assert.deepEqual(to("c"), ["a", "b", "c"]);
  assert.deepEqual(to("a", "eve", false, false), ["a", "b", "c"]);
});
test("nobody but a manager goes around an approval", () => {
  const s = (id: string, position: number, kind: FlowState["kind"], more: Partial<FlowState> = {}): FlowState => ({ id, name: id, kind, position, no_new: false, moves: [], yes_to: null, no_to: null, approvers: [], ...more });
  const states = [s("todo", 0, "todo"), s("review", 1, "doing", { yes_to: "build", no_to: "todo" }), s("build", 2, "doing"), s("check", 3, "doing"), s("done", 4, "done"), s("off", 5, "cancelled")];
  const to = (from: string, manages = false) => wayOut(states, from, true, "joe", manages).map((x) => x.id);
  assert.deepEqual(to("todo"), ["todo", "review", "off"]);
  assert.deepEqual(to("todo", true), ["todo", "review", "build", "check", "done", "off"]);
  assert.deepEqual(to("build"), ["todo", "review", "build", "check", "done", "off"], "already approved");
  assert.equal(aroundApproval(states, "todo", states[4]!)?.id, "review");
  assert.deepEqual(startsIn(states, true, false).map((x) => x.id), ["todo", "review", "off"]);
  // A move the column itself lists was meant to be there.
  states[0]!.moves = [{ to: "done", by: [] }];
  assert.ok(to("todo").includes("done"));
});
test("an automation reads as a sentence, and says what's missing", () => {
  const w: Words = { states: [{ id: "s1", name: "Review" }], types: [], fields: [field("Size", "choice", { options: [{ id: "o1", name: "Big", color: "red" }] })], people: () => "Sam", milestones: [], modules: [], hooks: [] };
  const r: Rule = { id: "", name: "x", is_on: true, trigger: "state", days: null, any_of: false, position: 0, conditions: [{ field: "state", not: false, values: ["s1"] }, { field: "Size", not: true, values: ["o1", ""] }], actions: [{ do: "assign", how: "add", people: ["lead", "u1"] }, { do: "due", in: 1 }] };
  assert.equal(ruleText(r, w), "When the status changes, and the status is Review and the Size is not Big or empty: assign it to the project lead and Sam and make it due 1 day later.");
  assert.equal(ruleText({ ...r, trigger: "due", days: -2, conditions: [], actions: [{ do: "state", to: "gone" }] }, w), "2 days after the due date: move it to something that was deleted.");
  assert.equal(ruleProblem(r), null);
  assert.match(ruleProblem({ ...r, actions: [{ do: "labels", labels: [] }] })!, /Change the labels/);
  assert.match(ruleProblem({ ...r, name: " " })!, /Name/);
});

test("formulas that use each other many times are still quick", () => {
  const fields = Array.from({ length: 30 }, (_, i) => ({ id: `f${i}`, name: `F${i}`, kind: "formula", formula: i ? `{f${i - 1}} + {f${i - 1}}` : "1", options: [], type_ids: [], about: "", required: false, is_off: false, position: i })) as unknown as TaskField[];
  const at = performance.now();
  assert.equal(formulaOf(fields[29]!, { fields: {} } as never, { fields, states: [], name: String, today: "2030-01-01" } as never).value, 2 ** 29);
  assert.ok(performance.now() - at < 200);
});
