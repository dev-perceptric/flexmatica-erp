import assert from "node:assert/strict";
import { test } from "node:test";
import { hiddenNote, notesFrom, stageLook, stagePicks, stagesProblem, stageTones, worstHealth, type Stage } from "../src/lib/above.ts";
import { viewPath } from "../src/lib/viewPaths.ts";

const stages: Stage[] = [{ id: "r", name: "Review", kind: "active", position: 3 }, { id: "p", name: "Kickoff", kind: "planned", position: 1 }, { id: "d", name: "Design", kind: "active", position: 2 }, { id: "x", name: "Launched", kind: "done", position: 4 }];

test("a project shows its stage, or its status without any", () => {
  assert.equal(stageLook({ status: "active", stage_id: "d" }, stages).label, "Design");
  assert.equal(stageLook({ status: "active", stage_id: null }, []).label, "Active");
  // A stage that's gone since falls back to the status.
  assert.equal(stageLook({ status: "done", stage_id: "gone" }, stages).label, "Completed");
  const tones = stageTones(stages);
  assert.notEqual(tones.get("d"), tones.get("r"));
  assert.deepEqual(stagePicks(stages).map((s) => [s.label, s.key, s.value]), [["Kickoff", "stage_id", "p"], ["Design", "stage_id", "d"], ["Review", "stage_id", "r"], ["Launched", "stage_id", "x"]]);
  assert.deepEqual(stagePicks([]).map((s) => s.key), ["status", "status", "status", "status"]);
});

test("stages need names of their own, one running and one finished", () => {
  const of = (...x: [string, Stage["kind"]][]) => x.map(([name, kind]) => ({ name, kind }));
  assert.equal(stagesProblem(of(["Now", "active"], ["Done", "done"])), null);
  assert.match(stagesProblem(of(["Now", "active"], [" ", "done"]))!, /needs a name/);
  assert.match(stagesProblem(of(["Now", "active"], ["now ", "done"]))!, /own name/);
  assert.match(stagesProblem(of(["Soon", "planned"], ["Done", "done"]))!, /active/);
  assert.match(stagesProblem(of(["Now", "active"], ["Later", "hold"]))!, /completed/);
});

test("what's left out is said without naming it", () => {
  assert.equal(hiddenNote(undefined), null);
  assert.equal(hiddenNote({ projects: 0, tasks: 0 }), null);
  assert.equal(hiddenNote({ projects: 1, tasks: 0 }), "1 private project isn't shown or counted here.");
  assert.equal(hiddenNote({ projects: 1, tasks: 2 }), "1 private project and 2 private tasks aren't shown or counted here.");
});

test("a goal is as healthy as its worst project", () => {
  assert.equal(worstHealth([]), null);
  assert.equal(worstHealth([undefined, "nonsense"]), null);
  assert.equal(worstHealth(["on_track", "off_track", "at_risk"]), "off_track");
});

test("release notes start from the finished tasks of each project", () => {
  const doc = notesFrom([{ title: "Header", project: "Website" }, { title: "Call", project: null }, { title: "Pictures", project: "Ads" }]);
  assert.deepEqual(doc.content!.map((n) => (n.type === "heading" ? n.content![0]!.text : n.content!.length)), ["Ads", 1, "Website", 1, "Other", 1]);
});

test("saved views of a goal, a release and a team have their own address", () => {
  assert.match(viewPath("goal", null, "v"), /^\/projects\/goals\?view=v$/);
  assert.match(viewPath("team_task", "t", "v"), /^\/projects\/teams\/t\/work\?view=v$/);
});
