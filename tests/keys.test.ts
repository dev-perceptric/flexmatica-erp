import { test } from "node:test";
import assert from "node:assert/strict";
import { GO, keyName, NEW, NOTE_KEYS, PLACES, readKey } from "../src/lib/keys.ts";
import { viewPath } from "../src/lib/viewPaths.ts";

const press = (key: string, more = {}) => ({ key, metaKey: false, ctrlKey: false, altKey: false, ...more });

test("no two shortcuts share their keys", () => {
  const all = [...GO, ...NEW].map((g) => g.keys).concat(NOTE_KEYS);
  assert.equal(new Set(all).size, all.length);
  assert.ok([...GO, ...NEW, ...PLACES].every((g) => g.path.startsWith("/")));
});

test("only a key by itself counts", () => {
  assert.equal(keyName(press("G")), "g");
  assert.equal(keyName(press("k", { metaKey: true })), null);
  assert.equal(keyName(press("c", { ctrlKey: true })), null);
  assert.equal(keyName(press("Enter")), null);
  assert.equal(keyName(press(" ")), null);
});

test("two keys in a row, and a second one that doesn't fit", () => {
  const known = ["g h", "n t", "s"];
  assert.deepEqual(readKey("", "g", known), { wait: "g" });
  assert.deepEqual(readKey("g", "h", known), { run: "g h" });
  assert.deepEqual(readKey("g", "s", known), { run: "s" });
  assert.deepEqual(readKey("g", "n", known), { wait: "n" });
  assert.deepEqual(readKey("", "z", known), {});
});

test("a view's address goes to its own list", () => {
  assert.equal(viewPath("task", "p1", "v1"), "/projects/p1?view=v1");
  assert.equal(viewPath("all_task", null, "v1"), "/tasks/all?view=v1");
  assert.equal(viewPath("company", null, null), "/clients");
  assert.equal(viewPath("nothing", null, null), "/");
});
