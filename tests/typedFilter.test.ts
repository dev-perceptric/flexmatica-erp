import assert from "node:assert/strict";
import { test } from "node:test";
import { readFilter, suggest, writeFilter, type TypedField } from "../src/lib/typedFilter.ts";
import type { Filter, FilterGroup } from "../src/lib/viewFilters.ts";

const F: TypedField[] = [
  { key: "title", label: "Task", type: "text" }, { key: "status", label: "Status", type: "select", options: ["To do", "In progress", "Done and dusted", "Done"] }, { key: "priority", label: "Priority", type: "select", options: ["Urgent", "High", "Low"] },
  { key: "due", label: "Due date", type: "date" }, { key: "dueish", label: "Due", type: "text" }, { key: "labels", label: "Labels", type: "select", options: ["Web", "Q1, 2026"], many: true }, { key: "budget", label: "Budget (EUR)", type: "currency" }, { key: "est", label: "Estimate", type: "number" }, { key: "live", label: "Live", type: "checkbox" },
];
const read = (s: string) => { const p = readFilter(s, F); assert.equal(p.problem, undefined, s); return p.group!; };
const one = (s: string) => read(s).items[0];
const says = (s: string) => readFilter(s, F).problem;

test("each condition", () => {
  const all: [string, Filter][] = [
    ["Task contains home page", { key: "title", op: "contains", value: "home page" }], ["status is in progress", { key: "status", op: "is", value: "In progress" }], ["status = \"done and dusted\"", { key: "status", op: "is", value: "Done and dusted" }], ["Status is Done and dusted", { key: "status", op: "is", value: "Done and dusted" }],
    ["Status is not done", { key: "status", op: "nin", values: ["Done"] }], ["Priority is one of high, Urgent", { key: "priority", op: "in", values: ["High", "Urgent"] }], ["Priority is empty", { key: "priority", op: "empty" }],
    ["Labels is not web", { key: "labels", op: "in", values: ["Web"], quant: "none" }], ["every Labels is one of Web, \"Q1, 2026\"", { key: "labels", op: "in", values: ["Web", "Q1, 2026"], quant: "all" }], ["any Labels is not Web", { key: "labels", op: "nin", values: ["Web"] }], ["no Labels contains q", { key: "labels", op: "contains", value: "q", quant: "none" }],
    ["Due date before 2026-02-01", { key: "due", op: "before", value: "2026-02-01" }], ["due date is before today", { key: "due", op: "over_days", value: "0" }], ["Due date is in the past", { key: "due", op: "over_days", value: "0" }], ["Due date in the next 7 days", { key: "due", op: "next_days", value: "7" }], ["Due date is today", { key: "due", op: "next_days", value: "0" }],
    ["Due date more than 30 days ago", { key: "due", op: "over_days", value: "30" }], ["Due date more than 30 days ago or never", { key: "due", op: "stale", value: "30" }], ["Due date is 2026-02-01", { key: "due", op: "in", values: ["2026-02-01"] }], ["Due date > 2026-02-01", { key: "due", op: "after", value: "2026-02-01" }], ["Due contains x", { key: "dueish", op: "contains", value: "x" }],
    ["Budget (EUR) > 1,200.5", { key: "budget", op: "gt", value: "1200.5" }], ["Estimate is 3", { key: "est", op: "in", values: ["3"] }], ["Live is checked", { key: "live", op: "true" }], ["Live is no", { key: "live", op: "false" }], ["Live is not yes", { key: "live", op: "false" }],
  ];
  for (const [text, rule] of all) assert.deepEqual(one(text), rule, text);
  assert.deepEqual(read("Estimate >= 3"), { op: "and", items: [{ op: "or", items: [{ key: "est", op: "gt", value: "3" }, { key: "est", op: "in", values: ["3"] }] }] });
});
test("and comes before or, and brackets change that", () => {
  const a = { key: "est", op: "gt", value: "1" }, b = { key: "est", op: "gt", value: "2" }, c = { key: "est", op: "gt", value: "3" };
  assert.deepEqual(read("Estimate > 1 or Estimate > 2 and Estimate > 3"), { op: "or", items: [a, { op: "and", items: [b, c] }] });
  assert.deepEqual(read("(Estimate > 1 or Estimate > 2) AND Estimate > 3"), { op: "and", items: [{ op: "or", items: [a, b] }, c] });
  assert.deepEqual(read("  "), { op: "and", items: [] });
});
test("what's wrong is said in words", () => {
  const all: [string, RegExp][] = [["Colour is red", /no field called “Colour”/], ["Status", /Say what Status should be/], ["Status is", /Add a value/], ["Status is Done Priority", /./], ["Status before today", /can't be compared with “before”/], ["Estimate > many", /Write a number/], ["Due date is soon", /Write a date/], ["Due date after today", /in the next 30 days/], ["Due date in the next week", /how many days/],
    ["(Status is Done", /Close the bracket/], ["Status is Done)", /never opened/], ["Task is \"x", /Close the quotes/], ["every Status is Done", /holds one value/], ["Due date is 2026-02-31", /Write a date/], ["Due date before 2026-02-01 and", /Name a field/], ["(((Status is Done)))", /two levels/], ["Status is \"\"", /is empty/], [Array(31).fill("Estimate > 1").join(" and "), /Up to 30/]];
  for (const [text, why] of all) { if (text === "Status is Done Priority") assert.match(says(text)!, /Add “and” or “or”/); else assert.match(says(text) ?? "nothing wrong", why, text); }
});
test("any group can be written and read back", () => {
  const groups: FilterGroup[] = [
    { op: "or", items: [{ key: "status", op: "is", value: "Done and dusted" }, { op: "and", items: [{ key: "labels", op: "in", values: ["Q1, 2026"], quant: "none" }, { key: "labels", op: "nin", values: ["Web"] }, { op: "or", items: [{ key: "due", op: "stale", value: "9" }, { key: "due", op: "next_days", value: "0" }] }] }] },
    { op: "and", items: [{ key: "title", op: "contains", value: "say \"hi\" (now)" }, { key: "budget", op: "lt", value: "5.5" }, { key: "status", op: "in", values: ["", "To do"] }, { key: "live", op: "true" }, { key: "labels", op: "contains", value: "x", quant: "all" }] },
  ];
  for (const g of groups) { const text = writeFilter(g, F); assert.deepEqual(read(text), g, text); }
  assert.equal(writeFilter({ op: "and", items: [{ key: "gone", op: "is", value: "x" }, { key: "title", op: "is", value: "" }] }, F), "");
});
test("what could come next", () => {
  const of = (s: string) => { const x = suggest(s, F); return [x.from, x.list.map((y) => y.text)]; };
  assert.deepEqual(of("St"), [0, ["Status"]]);
  assert.deepEqual(of("bud"), [0, ["\"Budget (EUR)\""]]);
  assert.deepEqual(of("Status is "), [10, ["To do", "In progress", "\"Done and dusted\"", "Done"]]);
  assert.deepEqual(of("Status is in p"), [10, ["In progress"]]);
  assert.deepEqual(of("Status is \"done a"), [10, ["\"Done and dusted\""]]);
  assert.deepEqual(of("Status is Done "), [15, ["and", "or"]]);
  assert.deepEqual(of("(Status is Done "), [16, ["and", "or", ")"]]);
  assert.deepEqual(of("Status is Done and pri"), [19, ["Priority"]]);
  assert.deepEqual(of("Due date in the next "), [21, ["7 days", "14 days", "30 days"]]);
  assert.equal(suggest("", F).list.length, 8);
});

test("a value that starts like a condition", () => {
  const G: TypedField[] = [{ key: "s", label: "Status", type: "select", options: ["Not started", "Started", "Empty", "One of many", "Many"] }, { key: "t", label: "Task", type: "text" }];
  const go = (s: string) => readFilter(s, G).group?.items[0];
  assert.deepEqual(go("Status is Not started"), { key: "s", op: "is", value: "Not started" });
  assert.deepEqual(go("Status is not Not started"), { key: "s", op: "nin", values: ["Not started"] });
  assert.deepEqual(go("Status is One of many"), { key: "s", op: "is", value: "One of many" });
  assert.deepEqual(go("Status is empty"), { key: "s", op: "empty" });
  const rules: Filter[] = [...G[0]!.options!.flatMap((o): Filter[] => [{ key: "s", op: "is", value: o }, { key: "s", op: "nin", values: [o] }, { key: "s", op: "nin", values: [o, "Many"].slice(0, o === "Many" ? 1 : 2) }]), { key: "t", op: "is", value: "not now" }, { key: "t", op: "is", value: "empty" }, { key: "t", op: "is", value: "one of us" }];
  for (const r of rules) { const text = writeFilter({ op: "and", items: [r] }, G); assert.deepEqual(go(text), r, text); }
});
test("at least and at most count as what they become", () => {
  assert.match(says(Array.from({ length: 16 }, () => "Estimate >= 1").join(" and "))!, /count as two/);
  assert.equal(says(Array.from({ length: 15 }, () => "Estimate >= 1").join(" and ")), undefined);
  assert.match(says("Estimate > 1 and (Estimate > 2 or (Estimate >= 3 and Estimate > 4))")!, /three levels/);
});
