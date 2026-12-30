import assert from "node:assert/strict";
import { test } from "node:test";
import { fileSize, mentioned, mentionParts, share, statesProblem, stateTones, typingName, type State } from "../src/lib/projects.ts";

const team = [{ value: "1", label: "Sam" }, { value: "2", label: "Sam Lee" }, { value: "3", label: "J.R. (Ops)" }];
test("a comment names teammates, the longest name first", () => {
  assert.deepEqual(mentioned("@Sam Lee and @sam, see @J.R. (Ops)", team), ["2", "1", "3"]);
  assert.deepEqual(mentioned("write to x@Sam.com or @Samuel", team), []);
  assert.deepEqual(mentionParts("Hi @Sam!", team), [{ text: "Hi " }, { text: "@Sam", who: "1" }, { text: "!" }]);
  assert.deepEqual(mentionParts("", team), []);
});
test("the name being typed", () => {
  assert.deepEqual(typingName("Hi @sa", 6), { from: 3, q: "sa" });
  assert.deepEqual(typingName("@", 1), { from: 0, q: "" });
  assert.equal(typingName("a@b", 3), null);
  assert.equal(typingName("@Sam Lee is here", 16), null);
});
test("columns that can't be saved", () => {
  const ok = [{ name: "To do", kind: "todo" as const }, { name: "Done", kind: "done" as const }];
  assert.equal(statesProblem(ok), null);
  assert.match(statesProblem([...ok, { name: " done ", kind: "doing" }])!, /own name/);
  assert.match(statesProblem([ok[0]!, { name: "", kind: "done" }])!, /needs a name/);
  assert.match(statesProblem([ok[0]!, { name: "Dropped", kind: "cancelled" }])!, /done tasks/);
  assert.match(statesProblem([ok[1]!, { name: "Dropped", kind: "cancelled" }])!, /open tasks/);
});
test("colors, shares and sizes", () => {
  const s = (name: string, kind: State["kind"]) => ({ id: name, name, kind, position: 0 });
  assert.deepEqual(stateTones([s("A", "doing"), s("B", "doing"), s("C", "done")]), { A: "amber", B: "violet", C: "green" });
  assert.deepEqual([share(0, 0), share(1, 3), share(3, 3)], [0, 33, 100]);
  assert.deepEqual([fileSize(10), fileSize(45_300), fileSize(2_340_000)], ["10 B", "45 KB", "2.3 MB"]);
});
