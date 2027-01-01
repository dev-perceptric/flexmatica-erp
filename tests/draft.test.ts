import assert from "node:assert/strict";
import { test } from "node:test";
import { mergeDraft, same } from "../src/lib/draft.ts";

test("the order of keys and a missing value don't make a difference", () => {
  assert.ok(same({ a: 1, b: [{ x: 1, y: null }] }, { b: [{ y: undefined, x: 1 }], a: 1 }));
  assert.ok(!same([1, 2], [2, 1]));
  assert.ok(!same({ a: 1 }, { a: "1" }));
  assert.ok(!same([], {}));
});
test("two people on one draft: each keeps what only they changed, and the same field is asked about", () => {
  const base = { title: "SEO", intro: "", lines: [{ id: "a", price: 100 }], tax_bp: 0 };
  // A teammate changed the services, and this person the title.
  const now = { ...base, lines: [{ id: "a", price: 250 }] };
  assert.deepEqual(mergeDraft<typeof base>(base, now, { title: "SEO plus" }), { mine: { title: "SEO plus" }, theirs: { lines: now.lines }, clash: [] });
  // Both changed the services.
  const typed = { lines: [{ id: "a", price: 300 }] };
  assert.deepEqual(mergeDraft<typeof base>(base, now, typed), { mine: typed, theirs: {}, clash: ["lines"] });
  // The same change twice, or a save whose answer got lost, is nobody's problem.
  assert.deepEqual(mergeDraft<typeof base>(base, now, { lines: [{ price: 250, id: "a" }] }), { mine: {}, theirs: {}, clash: [] });
});
