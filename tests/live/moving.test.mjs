// Moving in from another app: projects and tasks from a file, sent in batches, and taken back.
// Run with: npm run test:moving
import assert from "node:assert/strict";
import { test } from "node:test";
import { admin, ana, api, ben, person, rpc, ws } from "./kit.mjs";

const good = (r) => (assert.ok(r.ok, JSON.stringify(r.data)), r.data);
const bad = (r, why) => { assert.equal(r.ok, false, JSON.stringify(r.data)); if (why) assert.match(r.data?.message ?? "", why); };
const get = async (who, path) => good(await api(who, "GET", path));
const kim = await person("kim");
good(await rpc(kim, "invite_accept", { p_token: good(await rpc(ana, "invite_create", { p_ws: ws, p_email: kim.email, p_role: "member" })) }));
good(await api(admin, "PATCH", "mail_power?is_on=eq.false", { is_on: true }));
const STATES = [{ key: "todo", name: "To do", kind: "todo" }, { key: "busy", name: "With client", kind: "doing" }, { key: "done", name: "Complete", kind: "done" }];
const start = (who, id, projects, more = {}) => rpc(who, "import_start", { p_id: id, p_ws: ws, p_source: "clickup", p_file: "tasks.csv", p_projects: projects, ...more });
const send = (who, id, rows) => rpc(who, "import_tasks", { p_id: id, p_rows: rows });
const finish = (who, id, ties = []) => rpc(who, "import_finish", { p_id: id, p_ties: ties });

test("projects, columns, fields and tasks come in the way they were", async () => {
  const id = crypto.randomUUID();
  const [site] = good(await start(ana, id, [{ key: "L1", name: "Website", states: STATES, fields: [{ key: "Budget", name: "Budget", kind: "number" }, { key: "Kind", name: "Kind", kind: "choice", options: [{ id: "opt-0", name: "Design" }] }] }]));
  assert.deepEqual((await get(ana, `project_states?project_id=eq.${site}&order=position&select=name,kind`)), STATES.map(({ name, kind }) => ({ name, kind })));
  assert.equal(good(await send(ana, id, [
    { key: "a", project: "L1", state: "busy", title: "Header", description: "Blue one", priority: "high", assignees: [kim.id, ben.id, "00000000-0000-4000-8000-000000000000"], labels: ["Design", "design"], estimate: 2.5, start_on: "2026-01-02", due_at: "2026-01-09", created_at: "2025-12-01T10:00:00Z", fields: { Budget: 300, Kind: "opt-0", Gone: "x" }, links: [{ url: "https://example.com/a.png", title: "a.png" }, { url: "javascript:alert(1)" }], comments: [{ text: "Looks good", by: kim.id, at: "2025-12-02T10:00:00Z" }, { text: "Dana wrote: hi" }, { text: " " }] },
    { key: "b", project: "L1", up: "a", state: "done", title: "Logo", done_at: "2025-12-20T10:00:00Z", created_at: "2025-12-02T10:00:00Z", start_on: "2026-02-02", due_at: "2026-01-09" },
    { key: "c", project: "L1", state: "nowhere", title: "x".repeat(400), estimate: -1 },
  ])), 3);
  const [c, a, b] = await get(ana, `tasks?project_id=eq.${site}&select=*,project_states(name)&order=priority.desc,title.desc`).then((all) => [all.find((t) => t.title.startsWith("xx")), all.find((t) => t.title === "Header"), all.find((t) => t.title === "Logo")]);
  assert.deepEqual([a.project_states.name, a.priority, a.assignees, a.labels, Number(a.estimate), a.start_on, a.due_at, a.created_at.slice(0, 10), a.done_at, a.number], ["With client", "high", [kim.id], ["Design"], 2.5, "2026-01-02", "2026-01-09", "2025-12-01", null, 1]);
  assert.deepEqual(Object.values(a.fields).sort(), [300, "opt-0"]);
  assert.deepEqual([b.parent_id, b.done_at.slice(0, 10), b.start_on, b.due_at], [a.id, "2025-12-20", null, "2026-01-09"]);
  assert.deepEqual([c.title.length, c.project_states.name, c.estimate], [300, "To do", null]);
  assert.deepEqual((await get(ana, `task_links?task_id=eq.${a.id}&select=url`)).map((l) => l.url), ["https://example.com/a.png"]);
  const said = await get(ana, `task_comments?task_id=eq.${a.id}&order=created_at&select=body,author_id,created_at`);
  assert.deepEqual(said.map((x) => [x.body, x.author_id]), [["Looks good", kim.id], ["Dana wrote: hi", null]]);
  assert.equal(good(await finish(ana, id, [["a", "c"], ["c", "gone"], ["b", "c"], ["c", "b"]])), 3);
  assert.deepEqual(await get(admin, `task_relations?a=eq.${a.id}&select=b,kind`), [{ b: c.id, kind: "blocks" }]);
  assert.equal((await get(admin, `task_relations?or=(a.eq.${b.id},b.eq.${b.id})&select=a`)).length, 0, "two that wait for each other don't");

  // Nobody is told, and only those whose task it is follow it.
  assert.equal((await get(admin, `notices?workspace_id=eq.${ws}&select=id`)).length, 0);
  assert.equal((await get(admin, `emails?workspace_id=eq.${ws}&kind=in.(team_task,team_mention)&select=id`)).length, 0);
  assert.deepEqual((await get(admin, `task_followers?task_id=in.(${a.id},${c.id})&select=user_id`)).map((f) => f.user_id), [kim.id]);
  // The next one is news again.
  const t = good(await api(ana, "POST", "tasks?select=id", { workspace_id: ws, project_id: site, title: "New", assignees: [kim.id] }))[0];
  assert.equal((await get(admin, `emails?workspace_id=eq.${ws}&kind=eq.team_task&select=id`)).length, 1);
  assert.equal((await get(admin, `task_followers?task_id=eq.${t.id}&select=user_id`)).length, 2);
});

test("a batch that comes twice is added once", async () => {
  const id = crypto.randomUUID(), projects = [{ key: "p", name: "Twice", states: STATES }];
  const [one, two] = await Promise.all([start(ana, id, projects), start(ana, id, projects)]);
  assert.deepEqual(good(one), good(two));
  const rows = Array.from({ length: 50 }, (_, i) => ({ key: `k${i}`, project: "p", state: "todo", title: `Task ${i}` }));
  const answers = await Promise.all([send(ana, id, rows), send(ana, id, rows), send(ana, id, rows.slice(0, 10))]);
  answers.forEach(good);
  assert.equal(good(await finish(ana, id)), 50);
  assert.equal((await get(ana, `tasks?project_id=eq.${good(one)[0]}&select=id`)).length, 50);
  // Finished is finished.
  assert.equal(good(await send(ana, id, [{ key: "late", project: "p", title: "Late" }])), 50);
});

test("only owners and admins, and only their own agency", async () => {
  const id = crypto.randomUUID(), projects = [{ key: "p", name: "Mine", states: STATES }];
  bad(await start(kim, id, projects), /Only owners and admins/);
  bad(await start(ben, id, projects), /Only owners and admins/);
  good(await start(ana, id, projects));
  for (const who of [kim, ben]) {
    bad(await send(who, id, []), /not found/); bad(await finish(who, id), /not found/); bad(await rpc(who, "import_undo", { p_id: id }), /not found/);
    assert.deepEqual(await get(who, "imports?select=id"), []);
  }
  assert.ok((await get(ana, "imports?select=id,file,tasks")).length >= 1);
  bad(await api(ana, "GET", "imports?select=refs")); bad(await api(ana, "GET", "import_rows?select=key"));
  bad(await start(ana, crypto.randomUUID(), [{ key: "p", name: "X", states: STATES.slice(0, 2) }]), /one for finished/);
  bad(await start(ana, crypto.randomUUID(), []), /1 to 200/);
  bad(await send(ana, id, Array.from({ length: 201 }, (_, i) => ({ key: `${i}`, project: "p", title: "x" }))), /200 tasks/);
});

test("a private project takes in the people of its tasks", async () => {
  const id = crypto.randomUUID();
  const [p] = good(await start(ana, id, [{ key: "p", name: "Hush", states: STATES, people: [kim.id, ben.id] }], { p_private: true }));
  good(await send(ana, id, [{ key: "a", project: "p", state: "todo", title: "Secret", assignees: [kim.id] }]));
  assert.equal((await get(kim, `tasks?project_id=eq.${p}&select=assignees`))[0].assignees[0], kim.id);
  assert.deepEqual((await get(ana, `project_members?project_id=eq.${p}&select=user_id`)).map((m) => m.user_id).sort(), [ana.id, kim.id].sort());
});

test("undo takes the projects away, unless time was logged", async () => {
  const id = crypto.randomUUID();
  const [p, q] = good(await start(ana, id, [{ key: "p", name: "Oops", states: STATES }, { key: "q", name: "Oops too", states: STATES }]));
  good(await send(ana, id, [{ key: "a", project: "p", state: "todo", title: "One" }, { key: "b", project: "p", up: "a", state: "done", title: "Two", comments: [{ text: "x" }] }]));
  good(await finish(ana, id));
  const [t] = await get(ana, `tasks?project_id=eq.${p}&title=eq.One&select=id`);
  good(await api(ana, "PATCH", `projects?id=eq.${p}&select=id`, { parts: ["time"] }));
  const [e] = good(await api(ana, "POST", "time_entries?select=id", { workspace_id: ws, task_id: t.id, day: "2026-01-05", minutes: 30 }));
  bad(await rpc(ana, "import_undo", { p_id: id }), /Time was logged/);
  good(await api(ana, "DELETE", `time_entries?id=eq.${e.id}`));
  good(await rpc(ana, "import_undo", { p_id: id })); good(await rpc(ana, "import_undo", { p_id: id }));
  assert.deepEqual(await get(admin, `projects?id=in.(${p},${q})&select=id`), []);
  assert.deepEqual(await get(admin, `tasks?project_id=eq.${p}&select=id`), []);
  bad(await send(ana, id, [{ key: "z", project: "p", title: "x" }]), /undone/);
});

test("an import that stopped goes on from another tab, and nothing comes twice", async () => {
  const id = crypto.randomUUID(), projects = [{ key: "p", name: "Stopped", states: STATES }], plan = { on: ["Stopped"], projects: { p: { on: true, name: "Stopped", company: null } } }, mark = "a".repeat(64);
  const [p] = good(await start(ana, id, projects, { p_plan: plan, p_mark: mark }));
  const rows = Array.from({ length: 30 }, (_, i) => ({ key: `k${i}`, project: "p", state: "todo", title: `Task ${i}` }));
  good(await send(ana, id, rows.slice(0, 12)));
  const half = () => get(ana, `imports?mark=eq.${mark}&finished_at=is.null&undone_at=is.null&select=id,plan,tasks`);
  assert.deepEqual(await half(), [{ id, plan, tasks: 12 }]);
  assert.deepEqual(await get(kim, `imports?mark=eq.${mark}&select=id`), []);
  assert.deepEqual(good(await start(ana, id, projects, { p_plan: plan, p_mark: mark })), [p], "the same projects");
  good(await send(ana, id, rows));
  assert.equal(good(await finish(ana, id)), 30);
  assert.equal((await get(ana, `tasks?project_id=eq.${p}&select=id`)).length, 30);
  assert.deepEqual(await half(), []);
  assert.equal((await get(ana, `imports?id=eq.${id}&select=plan`))[0].plan, null);
});
