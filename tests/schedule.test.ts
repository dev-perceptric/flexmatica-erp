import { test } from "node:test";
import assert from "node:assert/strict";
import { drag, fromDay, room, shift, toDay, weekdayOf, type Span, type Tie, type TieKind } from "../src/lib/schedule.ts";
import { moveCard, moveFocus, swapOne } from "../src/lib/boardOrder.ts";

const tie = (a: string, b: string, kind: TieKind = "blocks"): Tie => ({ id: a + b, a, b, kind });
const map = (o: Record<string, [number | null, number | null]>) => new Map<string, Span>(Object.entries(o).map(([k, [start, end]]) => [k, { start, end }]));
const moved = (m: Map<string, Span>) => Object.fromEntries([...m].map(([k, s]) => [k, [s.start, s.end]]));

test("days are the same whatever the clock does", () => {
  assert.equal(toDay("1970-01-01"), 0);
  for (const d of ["2026-03-08", "2026-03-29", "2026-11-01", "2028-02-29"]) assert.equal(fromDay(toDay(d)), d);
  assert.equal(toDay("2026-11-02")! - toDay("2026-11-01")!, 1);
  assert.equal(weekdayOf(toDay("2026-12-27")!), 0);
  assert.equal(toDay(null), null);
  assert.equal(fromDay(null), null);
});

test("what each kind of link asks for", () => {
  const s = (start: number | null, end: number | null) => ({ start, end });
  assert.equal(room("blocks", s(1, 3), s(4, 5)), 0);
  assert.equal(room("blocks", s(1, 3), s(3, 5)), -1);
  assert.equal(room("starts", s(2, 9), s(1, 5)), -1);
  assert.equal(room("finishes", s(2, 9), s(1, 9)), 0);
  assert.equal(room("blocks", s(1, null), s(4, 5)), null);
});

test("free days are used up first, then the whole chain moves", () => {
  const spans = map({ a: [1, 3], b: [6, 8], c: [9, 9], d: [20, 21] });
  const ties = [tie("a", "b"), tie("b", "c"), tie("c", "d")];
  assert.deepEqual(moved(shift(spans, ties, "a", { start: 3, end: 5 })), { a: [3, 5] });
  assert.deepEqual(moved(shift(spans, ties, "a", { start: 5, end: 7 })), { a: [5, 7], b: [8, 10], c: [11, 11] });
});

test("earlier pushes what comes before, and nothing is ever pulled along", () => {
  const spans = map({ a: [1, 3], b: [4, 6], c: [7, 8] });
  const ties = [tie("a", "b"), tie("b", "c")];
  assert.deepEqual(moved(shift(spans, ties, "b", { start: 2, end: 4 })), { b: [2, 4], a: [-1, 1] });
  assert.deepEqual(moved(shift(spans, ties, "a", { start: -5, end: -3 })), { a: [-5, -3] });
});

test("the largest push wins, whichever link it comes through", () => {
  const spans = map({ a: [1, 2], b: [3, 4], c: [3, 10], d: [11, 12] });
  const ties = [tie("a", "b"), tie("a", "c"), tie("b", "d"), tie("c", "d")];
  assert.deepEqual(moved(shift(spans, ties, "a", { start: 4, end: 5 })), { a: [4, 5], b: [6, 7], c: [6, 13], d: [14, 15] });
});

test("starts and finishes follow only the side that's linked", () => {
  const spans = map({ a: [1, 5], b: [1, 9], c: [2, 5] });
  const ties = [tie("a", "b", "starts"), tie("a", "c", "finishes")];
  assert.deepEqual(moved(shift(spans, ties, "a", { start: 1, end: 7 })), { a: [1, 7], c: [4, 7] });
  assert.deepEqual(moved(shift(spans, ties, "a", { start: 3, end: 5 })), { a: [3, 5], b: [3, 11] });
});

test("a link that didn't fit keeps its overlap", () => {
  const spans = map({ a: [1, 5], b: [3, 4] });
  assert.deepEqual(moved(shift(spans, [tie("a", "b")], "a", { start: 2, end: 6 })), { a: [2, 6], b: [4, 5] });
  assert.deepEqual(moved(shift(spans, [tie("a", "b")], "a", { start: 0, end: 4 })), { a: [0, 4] });
});

test("missing dates stop a push, and one date moves by itself", () => {
  const spans = map({ a: [1, 2], b: [3, null], c: [null, null], d: [3, 4] });
  assert.deepEqual(moved(shift(spans, [tie("a", "b"), tie("a", "c"), tie("c", "d"), tie("a", "gone")], "a", { start: 3, end: 4 })), { a: [3, 4], b: [5, null] });
});

test("circles and long chains end", () => {
  const spans = map({ a: [1, 2], b: [3, 4], c: [5, 6] });
  assert.deepEqual(moved(shift(spans, [tie("a", "b"), tie("b", "c"), tie("c", "a")], "a", { start: 11, end: 12 })), { a: [11, 12], b: [13, 14], c: [15, 16] });
  assert.deepEqual(moved(shift(spans, [tie("a", "b"), tie("b", "c", "starts"), tie("c", "b", "starts")], "a", { start: 11, end: 12 })).a, [11, 12]);
  const n = 2000;
  const long = new Map(Array.from({ length: n }, (_, i) => [`t${i}`, { start: i, end: i }] as const));
  const from = performance.now();
  const out = shift(long, Array.from({ length: n - 1 }, (_, i) => tie(`t${i}`, `t${i + 1}`)), "t0", { start: 400, end: 400 });
  assert.equal(out.get(`t${n - 1}`)!.start, n - 1 + 400);
  assert.ok(performance.now() - from < 200);
});

test("dragging a bar and its ends", () => {
  assert.deepEqual(drag({ start: 3, end: 5 }, "move", -2), { start: 1, end: 3 });
  assert.deepEqual(drag({ start: 3, end: 5 }, "start", 9), { start: 5, end: 5 });
  assert.deepEqual(drag({ start: 3, end: 5 }, "end", -9), { start: 3, end: 3 });
  assert.deepEqual(drag({ start: null, end: 5 }, "start", -2), { start: 3, end: 5 });
  assert.deepEqual(drag({ start: null, end: 5 }, "start", 0), { start: null, end: 5 });
  assert.deepEqual(drag({ start: null, end: 5 }, "move", 1), { start: null, end: 6 });
});

test("cards move through rows and columns with the keyboard", () => {
  // Two rows of three cells.
  const sizes = [2, 0, 1, 0, 0, 3];
  assert.deepEqual(moveFocus(sizes, { lane: 2, index: 0 }, "ArrowDown", 3), { lane: 5, index: 0 });
  assert.deepEqual(moveFocus(sizes, { lane: 5, index: 0 }, "ArrowUp", 3), { lane: 2, index: 0 });
  assert.deepEqual(moveFocus(sizes, { lane: 0, index: 1 }, "ArrowRight", 3), { lane: 2, index: 0 });
  assert.equal(moveFocus(sizes, { lane: 2, index: 0 }, "ArrowRight", 3), null);
  assert.deepEqual(moveCard(sizes, { lane: 0, index: 2 }, "ArrowDown", 3), { lane: 3, index: 0 });
  assert.equal(moveCard(sizes, { lane: 2, index: 0 }, "ArrowRight", 3), null);
  assert.deepEqual(moveCard(sizes, { lane: 3, index: 0 }, "ArrowUp", 3), { lane: 0, index: 2 });
});

test("dragging between groups swaps one value and keeps the rest", () => {
  assert.deepEqual(swapOne(["ana", "max"], "ana", "mia"), ["mia", "max"]);
  assert.deepEqual(swapOne(["ana", "max"], "ana", "max"), ["max"]);
  assert.deepEqual(swapOne(["ana", "max"], "ana", "ana"), ["ana", "max"]);
  assert.deepEqual(swapOne(["ana", "max"], "ana", ""), ["max"]);
  assert.deepEqual(swapOne([], "", "ana"), ["ana"]);
});
