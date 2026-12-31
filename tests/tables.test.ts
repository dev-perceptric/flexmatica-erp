import assert from "node:assert/strict";
import { test } from "node:test";
import { colOf, colsIn, columnsOf, compareCells, dateOf, dateText, fitted, lookOf, numberOf, TICK, type Col } from "../src/lib/tables.ts";

const cell = (t: string) => ({ type: "tableCell", content: [{ type: "paragraph", ...(t ? { content: [{ type: "text", text: t }] } : {}) }] });
const col = (kind: Col["kind"], options: string[] = []): Col => ({ kind, options: options.map((name) => ({ name, tone: "blue" })) });
test("numbers, whichever way they're written", () => {
  for (const [t, n] of [["12", 12], ["1,234.50", 1234.5], ["1.234,50", 1234.5], ["1,234", 1234], ["1,5", 1.5], ["€ 1 234", 1234], ["-$12.5", -12.5], ["USD 40", 40], ["40 EUR", 40], ["12%", 12], ["1.234.567", 1234567], [".5", 0.5]] as const) assert.equal(numberOf(t), n, t);
  for (const t of ["", "twelve", "12 apples", "1-2", "v2", ","]) assert.equal(numberOf(t), null, t);
});
test("dates that exist", () => {
  for (const t of ["2026-01-05", "5 Jan 2026", "5. January 2026", "Jan 5, 2026", "january 5 2026"]) assert.equal(dateOf(t), "2026-01-05", t);
  for (const t of ["", "30 Feb 2026", "5/1/2026", "2026-13-01", "5 Foo 2026"]) assert.equal(dateOf(t), null, t);
  assert.equal(dateOf(dateText("2028-02-29")), "2028-02-29");
});
test("a cell that doesn't fit is marked, and an empty one never is", () => {
  assert.deepEqual(lookOf(col("number"), cell("x")), { bad: "Not a number" });
  for (const k of ["number", "date", "choice", "people", "text"] as const) assert.deepEqual(lookOf(col(k), cell("")), {});
  assert.deepEqual(lookOf(col("choice", ["High"]), cell("High")), { kind: "choice", tone: "blue" });
  assert.deepEqual(lookOf(col("tick"), cell("")), { kind: "tick", on: false });
  assert.deepEqual(lookOf(col("tick"), cell(TICK)), { kind: "tick", on: true });
  assert.ok(lookOf(col("people"), cell("Max")).bad);
  assert.deepEqual(lookOf(col("people"), { type: "tableCell", content: [{ type: "paragraph", content: [{ type: "mention", attrs: { id: "1", label: "Max" } }, { type: "text", text: " " }] }] }), { kind: "people" });
});
test("text turns into the new kind where it can, and stays where it can't", () => {
  assert.equal(fitted(col("date"), "2026-01-05"), "5 Jan 2026");
  assert.equal(fitted(col("date"), "soon"), "soon");
  assert.deepEqual(["yes", "x", "no", "maybe"].map((t) => fitted(col("tick"), t)), [TICK, TICK, "", "maybe"]);
  assert.equal(fitted(col("choice", ["High"]), "high"), "High");
  assert.equal(fitted(col("choice", ["Top"]), "High", { High: "Top" }), "Top");
});
test("order: by what a cell means, with the empty ones last both ways", () => {
  const order = (c: Col, list: string[], down = false) => list.map(cell).sort((a, b) => compareCells(c, a, b, down)).map((x) => x.content[0]!.content?.[0]?.text ?? "");
  assert.deepEqual(order(col("number"), ["10", "", "9", "x"]), ["9", "10", "x", ""]);
  assert.deepEqual(order(col("number"), ["10", "", "9", "x"], true), ["10", "9", "x", ""]);
  assert.deepEqual(order(col("date"), ["5 Feb 2026", "20 Jan 2026"]), ["20 Jan 2026", "5 Feb 2026"]);
  assert.deepEqual(order(col("choice", ["Low", "High"]), ["High", "Low"]), ["Low", "High"]);
  assert.deepEqual(order(col("text"), ["b10", "a", "b9"]), ["a", "b9", "b10"]);
});
test("which column a cell is in, with merged cells above it", () => {
  const c = (colspan = 1, rowspan = 1) => ({ type: "tableCell", attrs: { colspan, rowspan } });
  assert.deepEqual(columnsOf({ type: "table", content: [{ type: "tableRow", content: [c(1, 2), c(2), c()] }, { type: "tableRow", content: [c(), c(), c()] }, { type: "tableRow", content: [c(), c(), c(), c()] }] }), [[0, 1, 3], [1, 2, 3], [0, 1, 2, 3]]);
  const cols = colsIn({ type: "table", content: [{ type: "tableRow", content: [{ type: "tableHeader", attrs: { colspan: 2, col: "date" } }, { type: "tableHeader", attrs: { col: "odd" } }] }] });
  assert.deepEqual([cols[0]?.kind, cols[1], cols[2]?.kind], ["date", undefined, "text"]);
  assert.deepEqual(colOf({ col: "choice", options: [{ name: "A", tone: "pink" }, { name: "" }, null] }).options, [{ name: "A", tone: "gray" }]);
});
