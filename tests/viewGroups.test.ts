import { test } from "node:test";
import assert from "node:assert/strict";
import { flatAnd, isComplete, passesGroup, ruleCount, serverGroup, sortRows, sortsOf, whereOf, withSorts, type FilterColumn, type FilterGroup } from "../src/lib/viewFilters.ts";

type Row = { name: string; stage: string | null; amount: number | null; tags?: string[] };
const rows: Row[] = [
  { name: "Airbnb", stage: "Won", amount: 50000 },
  { name: "Stripe", stage: "Lead", amount: 120000 },
  { name: "Linear", stage: null, amount: null },
  { name: "Figma", stage: "Lead", amount: 8000 },
];
const cols: Record<string, FilterColumn<Row>> = {
  name: { type: "text", get: (r) => r.name },
  stage: { type: "select", get: (r) => r.stage },
  amount: { type: "currency", get: (r) => r.amount },
};
const colOf = (k: string) => cols[k];
const pick = (g: FilterGroup) => rows.filter((r) => passesGroup(g, r, colOf)).map((r) => r.name);

test("an and group keeps rows that pass every rule", () => {
  assert.deepEqual(pick({ op: "and", items: [{ key: "stage", op: "is", value: "lead" }, { key: "amount", op: "gt", value: "10000" }] }), ["Stripe"]);
});

test("an or group keeps rows that pass any rule", () => {
  assert.deepEqual(pick({ op: "or", items: [{ key: "stage", op: "is", value: "won" }, { key: "amount", op: "lt", value: "10000" }] }), ["Airbnb", "Figma"]);
});

test("groups nest: stage is Lead and (amount over 100k or name contains fig)", () => {
  const g: FilterGroup = {
    op: "and",
    items: [
      { key: "stage", op: "is", value: "lead" },
      { op: "or", items: [{ key: "amount", op: "gt", value: "100000" }, { key: "name", op: "contains", value: "fig" }] },
    ],
  };
  assert.deepEqual(pick(g), ["Stripe", "Figma"]);
});

test("half-made rules, unknown fields and empty groups are left out", () => {
  assert.equal(isComplete({ key: "name", op: "contains", value: "  " }), false);
  assert.equal(isComplete({ key: "name", op: "empty" }), true);
  assert.equal(isComplete({ key: "stage", op: "in", values: [] }), true);
  const g: FilterGroup = { op: "or", items: [{ key: "name", op: "contains", value: "" }, { key: "nope", op: "is", value: "x" }, { op: "and", items: [] }] };
  assert.equal(ruleCount(g), 1);
  assert.deepEqual(pick(g), ["Airbnb", "Stripe", "Linear", "Figma"]);
  // An or group with one real rule judges by that rule alone.
  assert.deepEqual(pick({ op: "or", items: [{ key: "name", op: "contains", value: "" }, { key: "stage", op: "empty" }] }), ["Linear"]);
});

test("the view's filters and its advanced filter join with and", () => {
  const where: FilterGroup = { op: "or", items: [{ key: "stage", op: "is", value: "won" }, { key: "stage", op: "is", value: "lead" }] };
  assert.deepEqual(pick(whereOf([{ key: "amount", op: "lt", value: "60000" }], where)), ["Airbnb", "Figma"]);
  assert.equal(whereOf([], { op: "and", items: [] }).items.length, 0);
});

test("the database gets what it can judge: and drops a rule, or drops the whole group", () => {
  const server = (k: string) => (k === "custom" ? null : { server: k === "name" ? "name" : `f:${k}`, type: "text" });
  const and: FilterGroup = { op: "and", items: [{ key: "name", op: "contains", value: "a" }, { key: "custom", op: "is", value: "x" }] };
  assert.deepEqual(serverGroup(and, server), { op: "and", items: [{ key: "name", op: "contains", value: "a", type: "text" }] });
  const or: FilterGroup = { op: "or", items: [{ key: "name", op: "contains", value: "a" }, { key: "custom", op: "is", value: "x" }] };
  assert.equal(serverGroup(or, server), null);
  const nested: FilterGroup = { op: "and", items: [{ key: "stage", op: "in", values: ["Lead"] }, or] };
  assert.deepEqual(serverGroup(nested, server), { op: "and", items: [{ key: "f:stage", op: "in", values: ["Lead"], type: "text" }] });
});

test("an older database gets only the and rules", () => {
  const g = { op: "and" as const, items: [{ key: "name", op: "contains" as const, value: "a", type: "text" }, { op: "or" as const, items: [{ key: "a", op: "empty" as const, type: "text" }, { key: "b", op: "empty" as const, type: "text" }] }] };
  assert.deepEqual(flatAnd(g), [{ key: "name", op: "contains", value: "a", type: "text" }]);
});

test("several sorts: the first decides, the next breaks ties, blanks stay last", () => {
  const sorted = sortRows(rows, [{ key: "stage", dir: "asc" }, { key: "amount", dir: "desc" }], colOf).map((r) => r.name);
  assert.deepEqual(sorted, ["Stripe", "Figma", "Airbnb", "Linear"]);
});

test("views saved with one sort still read, and new ones keep it as the first", () => {
  assert.deepEqual(sortsOf({ sort: { key: "name", dir: "asc" } }), [{ key: "name", dir: "asc" }]);
  assert.deepEqual(sortsOf({ sort: null }), []);
  const c = withSorts({ sort: null as { key: string; dir: "asc" | "desc" } | null }, [{ key: "amount", dir: "desc" }, { key: "name", dir: "asc" }]);
  assert.deepEqual(c.sort, { key: "amount", dir: "desc" });
  assert.equal(sortsOf(c).length, 2);
  assert.deepEqual(withSorts(c, []).sort, null);
});
