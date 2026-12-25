import { test } from "node:test";
import assert from "node:assert/strict";
import { matches, passes, sortValue, valueKey, type FilterColumn } from "../src/lib/viewFilters.ts";

type Co = { name: string; statuses: string[]; renewals: string[] };
const status: FilterColumn<Co> = { type: "select", get: (r) => r.statuses.join(", "), many: (r) => r.statuses };
const renewal: FilterColumn<Co> = { type: "date", get: (r) => r.renewals[0] ?? null, many: (r) => r.renewals };
const acme: Co = { name: "Acme", statuses: ["Active", "Cancelled"], renewals: ["2027-03-01", "2027-01-15"] };
const globex: Co = { name: "Globex", statuses: ["Active"], renewals: ["2027-02-01"] };
const none: Co = { name: "Initech", statuses: [], renewals: [] };

test("a related field with several records: any, all or none must match", () => {
  const cancelled = { key: "s", op: "is" as const, value: "cancelled" };
  assert.deepEqual([acme, globex, none].map((r) => passes(status, r, cancelled)), [true, false, false]);
  const allActive = { key: "s", op: "is" as const, value: "active", quant: "all" as const };
  assert.deepEqual([acme, globex, none].map((r) => passes(status, r, allActive)), [false, true, false]);
  const noneCancelled = { ...cancelled, quant: "none" as const };
  assert.deepEqual([acme, globex, none].map((r) => passes(status, r, noneCancelled)), [false, true, true]);
});

test("empty means nothing related, and (Blanks) finds it in a values list", () => {
  assert.deepEqual([acme, none].map((r) => passes(status, r, { key: "s", op: "empty" })), [false, true]);
  assert.deepEqual([acme, none].map((r) => passes(status, r, { key: "s", op: "not_empty" })), [true, false]);
  assert.deepEqual([acme, globex, none].map((r) => passes(status, r, { key: "s", op: "in", values: [""] })), [false, false, true]);
  assert.deepEqual([acme, globex].map((r) => passes(status, r, { key: "s", op: "in", values: ["Cancelled"] })), [true, false]);
});

test("several related values sort by the earliest going up and the latest going down", () => {
  assert.equal(sortValue(renewal, acme, "asc"), "2027-01-15");
  assert.equal(sortValue(renewal, acme, "desc"), "2027-03-01");
  assert.equal(sortValue(renewal, none, "asc"), null);
  const num: FilterColumn<{ v: number[] }> = { type: "number", get: () => null, many: (r) => r.v };
  assert.equal(sortValue(num, { v: [10, 9, 100] }, "asc"), 9);
  assert.equal(sortValue(num, { v: [10, 9, 100] }, "desc"), 100);
});

test("a plain column filters as before", () => {
  const name: FilterColumn<Co> = { type: "text", get: (r) => r.name };
  assert.equal(passes(name, acme, { key: "n", op: "contains", value: "cm" }), true);
  assert.equal(sortValue(name, acme, "desc"), "Acme");
  assert.equal(valueKey("checkbox", true), "Yes");
  assert.equal(valueKey("date", "2026-05-04T10:00:00Z"), "2026-05-04");
  assert.equal(matches(null, { key: "x", op: "empty" }), true);
});
