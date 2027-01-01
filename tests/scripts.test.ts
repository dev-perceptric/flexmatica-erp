import assert from "node:assert/strict";
import { test } from "node:test";
import { changeLines, changeText } from "../src/lib/controls.ts";
import { actionsOf, askedText, seen, type Asked, type Facts } from "../src/lib/scripts.ts";

const LONG = "A label that came from another app and is longer than forty letters";
const facts: Facts = {
  today: "2027-01-10", project: { id: "p", name: "Website" },
  task: { id: "t", code: "WEB-1", title: "Home page", status: "To do", priority: "urgent", type: null, start_on: null, due_on: null, done_at: null, labels: ["Design", "Old"], assignees: ["kim@a.test"], fields: {} },
  more: { description: null, estimate: null, created_on: "2027-01-01", milestone: null, client: false, subtasks: 0, open_subtasks: 0 },
  around: { assignees: ["u1"], labels: ["Design", "Old", LONG], states: [{ id: "s1", name: "To do" }, { id: "s2", name: "Done" }], types: [], milestones: [{ id: "m", name: "Launch" }], people: [{ id: "u1", email: "kim@a.test" }, { id: "u2", email: "Max@a.test" }],
    fields: [{ id: "f1", name: "Budget", kind: "number", options: [] }, { id: "f2", name: "Channel", kind: "choice", options: [{ id: "o1", name: "SEO", color: "gray" }] }, { id: "f3", name: "Sum", kind: "formula", options: [] }] },
};
const one = (set: string, to: unknown) => actionsOf([{ set, to }], facts);
test("names become what an automation does", () => {
  assert.deepEqual(one("status", "done"), [{ do: "state", to: "s2" }]);
  assert.deepEqual(one("priority", "High"), [{ do: "priority", to: "high" }]);
  assert.deepEqual(one("priority", null), [{ do: "priority", to: "none" }]);
  assert.deepEqual(one("due", "2027-01-13"), [{ do: "due", in: 3 }]);
  assert.deepEqual(one("due", "2027-01-08"), [{ do: "due", in: -2 }]);
  assert.deepEqual(one("due", null), [{ do: "due", clear: true }]);
  assert.deepEqual(one("assignees", ["max@a.test"]), [{ do: "assign", how: "only", people: ["u2"] }]);
  assert.deepEqual(one("assignees", []), [{ do: "assign", how: "drop", people: ["u1"] }]);
  assert.deepEqual(one("labels", ["design", "New"]), [{ do: "labels", how: "drop", labels: ["Old"] }, { do: "labels", how: "add", labels: ["New"] }]);
  assert.deepEqual(one("Budget", "12.5"), [{ do: "field", field: "f1", value: 12.5 }]);
  assert.deepEqual(one("channel", "seo"), [{ do: "field", field: "f2", value: "o1" }]);
  assert.deepEqual(one("Budget", null), [{ do: "field", field: "f1" }]);
});
test("labels asked for twice end as the last one says", () => {
  assert.deepEqual(actionsOf([{ set: "labels", to: ["A"] }, { set: "labels", to: ["B"] }], facts), [{ do: "labels", how: "drop", labels: ["Design", "Old"] }, { do: "labels", how: "add", labels: ["A"] }, { do: "labels", how: "drop", labels: ["A"] }, { do: "labels", how: "add", labels: ["B"] }]);
});
test("a long label stays whole, and a milestone can be cleared", () => {
  const had: Facts = { ...facts, task: { ...facts.task, labels: [LONG] } };
  assert.deepEqual(actionsOf([{ set: "labels", to: [LONG, "New"] }], had), [{ do: "labels", how: "add", labels: ["New"] }]);
  assert.deepEqual(one("labels", ["Design", "Old", LONG]), [{ do: "labels", how: "add", labels: [LONG] }]);
  assert.throws(() => one("labels", ["x".repeat(41)]), /up to 40 characters/);
  assert.deepEqual(one("milestone", null), [{ do: "milestone", clear: true }]);
});
test("what doesn't exist is said", () => {
  assert.throws(() => one("status", "Gone"), /no status “Gone”. There is To do, Done/);
  assert.throws(() => one("due", "tomorrow"), /needs a day/);
  assert.throws(() => one("due", "2027-02-30"), /needs a day/);
  assert.throws(() => one("assignees", "x@y.test"), /Nobody with the address/);
  assert.throws(() => one("Sum", 3), /worked out/);
  assert.throws(() => one("Nothing", 3), /no field/);
  assert.throws(() => actionsOf([{ comment: " " }], facts), /needs a text/);
  assert.throws(() => actionsOf(Array.from({ length: 51 }, (): Asked => ({ archive: true })), facts), /50 changes/);
});
test("in words", () => {
  assert.equal(askedText({ set: "labels", to: ["A", "B"] }), "Set labels to A, B");
  assert.equal(askedText({ set: "due", to: null }), "Set due to nothing");
  assert.equal(seen(facts).project, "Website");
});
test("a change in one line", () => {
  assert.equal(changeText({ what: "member", did: "changed", item: "kim@a.test", place: null, was: { role: "member" }, now: { role: "admin" } }), "Changed the member kim@a.test");
  assert.deepEqual(changeLines({ did: "changed", was: { role: "member" }, now: { role: "admin" } }), ["Role: member → admin"]);
  assert.equal(changeText({ what: "task", did: "changed", item: "Home", place: "Website", was: { trashed_at: null }, now: { trashed_at: "2027" } }), "Deleted the task Home in Website");
  assert.equal(changeText({ what: "task", did: "deleted", item: "Home", place: null, was: {}, now: null }), "Deleted the task Home for good");
  assert.deepEqual(changeLines({ did: "changed", was: { code: "a" }, now: { code: "b" } }), ["Code changed"]);
  // Money: what was done, in words an owner looks for.
  const money = (what: string, was: object | null, now: object | null, item = "Acme") => changeText({ what, did: was ? (now ? "changed" : "deleted") : "added", item, place: null, was: was as never, now: now as never });
  assert.equal(money("billing", { status: "active" }, { status: "paused" }), "Paused the billing of Acme");
  assert.equal(money("billing", { ending: false }, { ending: true }), "Ended the billing of Acme");
  assert.equal(money("invoice", { status: "open" }, { status: "paid", method: "cash" }, "12, Acme"), "Marked invoice 12, Acme as paid");
  assert.match(money("refund", null, { amount: 5000, currency: "USD" }), /^Refunded \$50(\.00)? of Acme$/);
  assert.match(changeLines({ did: "changed", was: { monthly: 180000 }, now: { monthly: 200000, currency: "USD" } }).join(), /^A month: \$1,800(\.00)? → \$2,000(\.00)?$/);
});
