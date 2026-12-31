import assert from "node:assert/strict";
import { test } from "node:test";
import { daysLeft, PLANS, planFor, planHas, planLine, type PlanNow } from "../src/lib/plan.ts";

const now = Date.parse("2026-12-31T12:00:00Z");
const p = (more: Partial<PlanNow>): PlanNow => ({ state: "trial", plan: "studio", chosen: null, ends: "2027-01-03T11:00:00Z", cancels: false, paid: false, billed: false, free: false, people: 1, seats: 30, ...more });

test("what each plan has", () => {
  assert.deepEqual(PLANS.map((x) => planHas(p({ plan: x.id }), "time")), [false, true, true]);
  assert.deepEqual(PLANS.map((x) => planHas(p({ plan: x.id }), "private")), [false, false, true]);
  assert.equal(planHas(null, "private"), true);
  assert.equal(planFor("roles").name, "Studio");
});
test("the line above the screens only shows up when it matters", () => {
  assert.equal(planLine(null, now), null);
  assert.equal(planLine(p({ state: "active" }), now), null);
  assert.equal(planLine(p({ ends: "2027-01-10T12:00:00Z" }), now), null);
  assert.equal(planLine(p({}), now), "Your trial ends in 3 days.");
  assert.equal(planLine(p({ ends: "2026-12-31T20:00:00Z" }), now), "Your trial ends in 1 day.");
  assert.match(planLine(p({ state: "ended" }), now)!, /Everything is still here/);
  assert.equal(daysLeft("2026-12-01T00:00:00Z", now), 0);
});
