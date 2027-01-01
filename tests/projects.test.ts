import assert from "node:assert/strict";
import { test } from "node:test";
import { fileSize, mentioned, mentionParts, noticeText, share, sharedText, statesProblem, stateTones, type State } from "../src/lib/projects.ts";

const team = [{ value: "1", label: "Sam" }, { value: "2", label: "Sam Lee" }, { value: "3", label: "J.R. (Ops)" }];
test("a comment names teammates, the longest name first", () => {
  assert.deepEqual(mentioned("@Sam Lee and @sam, see @J.R. (Ops)", team), ["2", "1", "3"]);
  assert.deepEqual(mentioned("write to x@Sam.com or @Samuel", team), []);
  assert.deepEqual(mentionParts("Hi @Sam!", team), [{ text: "Hi " }, { text: "@Sam", who: "1" }, { text: "!" }]);
  assert.deepEqual(mentionParts("", team), []);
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
test("what a line in the Inbox says", () => {
  const say = (kind: Parameters<typeof noticeText>[0], data = {}, n = 1) => noticeText(kind, data, n, (d) => d);
  assert.equal(say("change", { fields: ["due_at"] }), "changed the due date");
  assert.equal(say("change", { fields: ["due_at", "labels", "priority"] }, 4), "changed the due date, labels and priority");
  assert.equal(say("change", { fields: ["archived"] }), "archived this task");
  assert.equal(say("change", { fields: ["something_new"] }), "changed this task");
  assert.equal(say("state", { was: "To do", now: "Done" }), "moved this from To do to Done");
  assert.deepEqual([say("comment"), say("comment", {}, 3)], ["commented", "left the latest of 3 new comments"]);
  assert.deepEqual([say("mentioned", { comment: "c" }), say("mentioned", { comment: null }), say("due", { due: "2027-01-10" })], ["mentioned you in a comment", "mentioned you in the description", "Due 2027-01-10"]);
});

test("showing tasks to the client counts the ones they see", () => {
  const some = (yes: number, no: number) => sharedText([...Array<boolean>(yes).fill(true), ...Array<boolean>(no).fill(false)]);
  assert.equal(some(10, 0), "The client sees 10 tasks");
  assert.equal(some(7, 3), "The client sees 7 tasks. 3 are hidden, and stay that way");
  assert.equal(some(1, 1), "The client sees 1 task. 1 is hidden, and stays that way");
  assert.equal(some(0, 2), "The client sees none of them. 2 are hidden, and stay that way");
});

test("news about repeating tasks: who left, and what couldn't be made", () => {
  const say = (data: Record<string, unknown>) => noticeText("repeat", data, 1, (d) => d);
  assert.equal(say({ gone: "gus@x.test", n: 2 }), "Gus left the team, and 2 repeating tasks were theirs");
  assert.equal(say({ gone: "gus@x.test", n: 1 }), "Gus left the team, and a repeating task was theirs");
  assert.match(say({ title: "Weekly mail" }), /couldn't make a repeating task: Weekly mail/);
});
