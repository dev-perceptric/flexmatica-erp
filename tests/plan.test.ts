import assert from "node:assert/strict";
import { test } from "node:test";
import { daysLeft, PLANS, planFor, planHas, planLine, restLines, type PlanNow } from "../src/lib/plan.ts";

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

test("a smaller plan says exactly what rests, and a larger one nothing", () => {
  const r = { pages: 2, guests: 1, rules: 3, timers: 1, roles: 1, private: 0 };
  const solo = restLines("studio", "solo", r);
  assert.deepEqual(solo, ["2 client pages close: their links stop opening, and clients can't send requests or comments there", "1 guest can't open shared projects", "3 automations stop running", "Nobody can log new time, except from the 1 timer that runs now", "The workload report closes", "New roles can't be made. The one you have keeps working", "New private projects can't be made"]);
  assert.equal(restLines("studio", "agency", r).length, 2);
  assert.equal(restLines("agency", "solo", r).length, 5);
  for (const [a, b] of [["solo", "studio"], ["agency", "agency"], ["solo", "solo"]] as const) assert.deepEqual(restLines(a, b, r), []);
});
