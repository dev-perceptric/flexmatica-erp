import assert from "node:assert/strict";
import { test } from "node:test";
import { listDiff, saveField } from "../src/lib/saveField.ts";

test("a list is saved as what was put on and taken off", async () => {
  assert.deepEqual(listDiff(["seo", "copy"], ["copy", "urgent"]), { add: ["urgent"], drop: ["seo"] });
  const sent: unknown[] = [];
  const db = (data: unknown) => ({ rpc: async (fn: string, args: unknown) => { sent.push([fn, args]); return { data, error: null }; } }) as never;
  assert.equal(await saveField(db(1), "task", "t", "assignees", ["b"], ["a"]), null);
  assert.equal(await saveField(db(1), "task", "t", "labels", ["a"], ["a"]), null);
  assert.deepEqual(await saveField(db(0), "task", "t", "modules", [], ["m"]), { message: "This task is gone" });
  // Anything else, and a list nobody showed before, goes as it is.
  await saveField(db(null), "task", "t", "title", "New");
  await saveField(db(null), "project", "p", "labels", ["x"], ["y"]);
  assert.deepEqual(sent, [
    ["tasks_adjust", { p_ids: ["t"], p_add_people: ["b"], p_drop_people: ["a"] }],
    ["tasks_adjust", { p_ids: ["t"], p_add_modules: [], p_drop_modules: ["m"] }],
    ["update_record", { p_type: "task", p_id: "t", p_key: "title", p_value: "New" }],
    ["update_record", { p_type: "project", p_id: "p", p_key: "labels", p_value: ["x"] }],
  ]);
});
