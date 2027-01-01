import { test } from "node:test";
import assert from "node:assert/strict";
import { dropCard, laneOrder, moveCard, moveFocus, placeCard, STEP } from "../src/lib/boardOrder.ts";
import { clearCommands, commandsFor, onCommands, publishCommands, publishedCommands } from "../src/lib/commands.ts";

const lane = (...ps: (number | null)[]) => ps.map((p, i) => ({ id: String.fromCharCode(97 + i), position: p }));

test("a lane shows placed cards by position, then the rest as they came", () => {
  const cards = [{ id: "a", p: null }, { id: "b", p: 20 }, { id: "c", p: 10 }, { id: "d", p: null }];
  assert.deepEqual(laneOrder(cards, (c) => c.p).map((c) => c.id), ["c", "b", "a", "d"]);
});

test("a card dropped between two placed cards takes the number halfway", () => {
  assert.deepEqual(placeCard(lane(1024, 2048, 3072), "x", 1), [{ id: "x", position: 1536 }]);
  assert.deepEqual(placeCard(lane(1024, 2048), "x", 0), [{ id: "x", position: 1024 - STEP }]);
  assert.deepEqual(placeCard(lane(1024, 2048), "x", 2), [{ id: "x", position: 2048 + STEP }]);
  assert.deepEqual(placeCard([], "x", 0), [{ id: "x", position: STEP }]);
});

test("moving a card within its own lane ignores its old place", () => {
  // a b c → move a below b: between b (2048) and c (3072).
  assert.deepEqual(placeCard(lane(1024, 2048, 3072), "a", 1), [{ id: "a", position: 2560 }]);
});

test("neighbours never placed, or no room left, number the whole lane again", () => {
  assert.deepEqual(placeCard(lane(null, null), "x", 1), [
    { id: "a", position: STEP },
    { id: "x", position: 2 * STEP },
    { id: "b", position: 3 * STEP },
  ]);
  const tight = placeCard(lane(1, 1 + 1e-9), "x", 1);
  assert.equal(tight.length, 3);
  assert.deepEqual(tight.map((t) => t.id), ["a", "x", "b"]);
});

test("a drop says which cards it's between, and which ones above it have no place yet", () => {
  // One on top of a lane nobody sorted: only it gets a place.
  assert.deepEqual(dropCard(lane(null, null, null), "c", 0), { id: "c", above: null, below: "a", over: [], saves: [{ id: "c", position: STEP }] });
  assert.deepEqual(dropCard(lane(500, 100, null), "x", 0).saves, [{ id: "x", position: 100 - STEP }]);
  // In between: the ones above get a place first, and the rest keep none.
  assert.deepEqual(dropCard(lane(1024, null, null, null), "d", 2), { id: "d", above: "b", below: "c", over: ["b"], saves: [{ id: "b", position: 2 * STEP }, { id: "d", position: 3 * STEP }] });
  assert.deepEqual(dropCard(lane(1024, 2048, 3072), "a", 1), { id: "a", above: "b", below: "c", over: [], saves: [{ id: "a", position: 2560 }] });
  const last = dropCard(lane(null, null), "a", 1);
  assert.deepEqual([last.above, last.below, last.over], ["b", null, ["b"]]);
  assert.deepEqual(dropCard([], "x", 0), { id: "x", above: null, below: null, over: [], saves: [{ id: "x", position: STEP }] });
});

test("arrow keys move focus between cards and skip empty lanes", () => {
  const sizes = [2, 0, 3];
  assert.deepEqual(moveFocus(sizes, { lane: 0, index: 1 }, "ArrowRight"), { lane: 2, index: 1 });
  assert.deepEqual(moveFocus(sizes, { lane: 2, index: 2 }, "ArrowLeft"), { lane: 0, index: 1 });
  assert.equal(moveFocus(sizes, { lane: 0, index: 0 }, "ArrowUp"), null);
  assert.deepEqual(moveFocus(sizes, { lane: 0, index: 0 }, "ArrowDown"), { lane: 0, index: 1 });
  assert.equal(moveFocus(sizes, { lane: 2, index: 2 }, "ArrowDown"), null);
});

test("a picked-up card moves into empty lanes and to the end of a lane", () => {
  const sizes = [1, 0, 3]; // without the moving card
  assert.deepEqual(moveCard(sizes, { lane: 0, index: 1 }, "ArrowRight"), { lane: 1, index: 0 });
  assert.deepEqual(moveCard(sizes, { lane: 2, index: 2 }, "ArrowDown"), { lane: 2, index: 3 });
  assert.equal(moveCard(sizes, { lane: 2, index: 3 }, "ArrowDown"), null);
  assert.equal(moveCard(sizes, { lane: 0, index: 0 }, "ArrowLeft"), null);
});

test("commands fit the number of records, dangerous ones last", () => {
  const run = () => {};
  const list = [
    { id: "delete", label: "Delete", icon: null, danger: true, run },
    { id: "open", label: "Open", icon: null, scope: "one" as const, run },
    { id: "merge", label: "Merge", icon: null, scope: "many" as const, run },
    { id: "export", label: "Export", icon: null, run },
  ];
  assert.deepEqual(commandsFor(list, 1).map((c) => c.id), ["open", "export", "delete"]);
  assert.deepEqual(commandsFor(list, 3).map((c) => c.id), ["merge", "export", "delete"]);
  assert.deepEqual(commandsFor(list, 0), []);
});

test("⌘K hears when the picked records change, not when the same ones are published again", () => {
  let heard = 0;
  const stop = onCommands(() => heard++);
  const p = { noun: "companies", ids: ["1"], commands: [{ id: "open", label: "Open", icon: null, run: () => {} }] };
  publishCommands(p);
  publishCommands({ ...p, commands: [...p.commands] });
  publishCommands({ ...p, ids: ["1", "2"] });
  const a = {};
  const b = {};
  publishCommands(p, a);
  publishCommands({ ...p, ids: ["9"] }, b);
  clearCommands(a);
  assert.deepEqual(publishedCommands()?.ids, ["9"]);
  clearCommands(b);
  stop();
  assert.equal(heard, 5);
  assert.equal(publishedCommands(), null);
});
