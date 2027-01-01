// Reports on tasks, workload, dashboards and a dashboard's link.
// Run with: npm run test:analytics
import assert from "node:assert/strict";
import { test } from "node:test";
import { admin, ana, api, APP, ben, client, person, rpc, today, ws } from "./kit.mjs";

const good = (r) => (assert.ok(r.ok, JSON.stringify(r.data)), r.data);
const bad = (r, why) => { assert.equal(r.ok, false, JSON.stringify(r.data)); if (why) assert.match(r.data?.message ?? "", why); };
const get = async (who, path) => good(await api(who, "GET", path));
const join = async (name, role = "member") => {
  const p = await person(name);
  good(await rpc(p, "invite_accept", { p_token: good(await rpc(ana, "invite_create", { p_ws: ws, p_email: p.email, p_role: role })) }));
  return p;
};
const kim = await join("kim"), lee = await join("lee");
// The agency's own days: in the evening in New York it's tomorrow in UTC already.
const day = (n) => new Date(Date.parse(`${today()}T12:00:00Z`) + n * 864e5).toISOString();
const project = async (name, secret = false, who = kim) => {
  const id = good(await rpc(who, "project_create", { p_ws: ws, p_name: name, p_private: secret }));
  return { id, ...Object.fromEntries((await get(who, `project_states?project_id=eq.${id}&select=id,kind&order=position.desc`)).map((s) => [s.kind, s.id])) };
};
const made = async (p, title, more = {}, who = kim) => good(await api(who, "POST", "tasks?select=id", { workspace_id: ws, project_id: p.id, title, ...more }))[0].id;
const load = async (who, projects = [], since = day(-60).slice(0, 10)) => good(await rpc(who, "work_load", { p_ws: ws, p_projects: projects, p_since: since }));
const widget = (kind, more = {}) => ({ id: crypto.randomUUID(), kind, ...more });
const board = async (who, name, more = {}) => good(await api(who, "POST", "dashboards?select=id,edited_at", { workspace_id: ws, name, ...more }))[0];

const open = await project("Open work"), secret = await project("Secret work", true);
const one = await made(open, "Open task", { assignees: [kim.id], due_at: day(-3).slice(0, 10), estimate: 4 });
const old = await made(open, "Finished long ago", { state_id: open.done });
await made(secret, "Hush task");
good(await api(admin, "PATCH", `tasks?id=eq.${old}`, { created_at: day(-400), done_at: day(-300) }));

test("facts are of the projects someone can open, and of the days asked", async () => {
  const mine = await load(kim), hers = await load(lee), other = await rpc(ben, "work_load", { p_ws: ws });
  assert.ok(mine.tasks.some((t) => t.title === "Hush task"));
  assert.ok(hers.tasks.some((t) => t.id === one));
  assert.doesNotMatch(JSON.stringify(hers), /Hush task|Secret work/);
  assert.doesNotMatch(JSON.stringify(await load(lee, [secret.id])), /Hush task|Secret work/, "not by asking for it either");
  assert.ok(!mine.tasks.some((t) => t.id === old), "finished before");
  assert.ok((await load(kim, [], day(-500).slice(0, 10))).tasks.some((t) => t.id === old));
  bad(other, /Workspace not found/);
  bad(await rpc(client, "work_load", { p_ws: ws }));
  bad(await rpc(kim, "work_facts", { p_ws: ws, p_who: ana.id, p_projects: [], p_since: day(-9).slice(0, 10) }));
  const t = mine.tasks.find((x) => x.id === one);
  assert.deepEqual([t.state, t.kind, t.who, t.estimate, "done" in t, "labels" in t], ["To do", "todo", [kim.id], 4, false, false]);
  assert.equal(mine.people[kim.id], kim.email);
});

test("time logged on a task from long ago keeps its details, and the lists have what no task has", async () => {
  good(await api(admin, "PATCH", `projects?id=eq.${open.id}`, { parts: ["time"] }));
  good(await api(admin, "POST", "time_entries", { user_id: kim.id, workspace_id: ws, project_id: open.id, task_id: old, day: day(0).slice(0, 10), minutes: 60 }));
  const f = await load(kim, [open.id]), t = f.tasks.find((x) => x.id === old);
  assert.deepEqual([t.past, f.time.find((e) => e.task === old).minutes, lee.id in f.people], [true, 60, true]);
});

test("time in each column comes from the history of finished tasks", async () => {
  const p = await project("Waits"), t = await made(p, "Goes round");
  const go = async (state) => good(await rpc(kim, "update_record", { p_type: "task", p_id: t, p_key: "state_id", p_value: state }));
  await go(p.doing); await go(p.done);
  const moves = await get(admin, `task_events?task_id=eq.${t}&field=eq.state&select=id&order=id`);
  good(await api(admin, "PATCH", `tasks?id=eq.${t}`, { created_at: day(-10) }));
  good(await api(admin, "PATCH", `task_events?id=eq.${moves[0].id}`, { created_at: day(-6) }));
  good(await api(admin, "PATCH", `task_events?id=eq.${moves[1].id}`, { created_at: day(-1) }));
  good(await api(admin, "PATCH", `tasks?id=eq.${t}`, { done_at: day(-1) }));
  const waits = async (who, from = -5, to = 1) => rpc(who, "work_waits", { p_ws: ws, p_projects: [p.id], p_from: day(from).slice(0, 10), p_to: day(to).slice(0, 10) });
  const by = Object.fromEntries(good(await waits(lee)).map((w) => [w.state, [Math.round(w.days), w.tasks]]));
  assert.deepEqual([by["To do"], by["In progress"]], [[4, 1], [5, 1]]);
  assert.deepEqual(good(await waits(lee, -30, -20)), []);
  good(await api(admin, "PATCH", `project_states?id=eq.${p.doing}&select=id`, { name: "Building" }));
  assert.ok(good(await waits(lee)).some((w) => w.state === "Building" && Math.round(w.days) === 5), "the new name, with the time of before");
  bad(await waits(ben), /Workspace not found/);
});

test("columns that swap names keep their own history", async () => {
  const p = await project("Swapped"), t = await made(p, "Went on");
  for (const to of [p.doing, p.done]) good(await rpc(kim, "update_record", { p_type: "task", p_id: t, p_key: "state_id", p_value: to }));
  const story = async () => (await get(kim, `task_events?task_id=eq.${t}&field=eq.state&select=was,now&order=id`)).map((e) => `${e.was}>${e.now}`);
  const all = await get(kim, `project_states?project_id=eq.${p.id}&select=id,name,kind&order=position`), todo = all.find((s) => s.id === p.todo), done = all.find((s) => s.id === p.done), doing = all.find((s) => s.id === p.doing);
  assert.deepEqual(await story(), [`${todo.name}>${doing.name}`, `${doing.name}>${done.name}`]);
  good(await rpc(kim, "project_states_save", { p_project: p.id, p_states: all.map((s) => (s.id === todo.id ? { ...s, name: doing.name } : s.id === doing.id ? { ...s, name: todo.name } : s.id === done.id ? { ...s, name: "Shipped" } : s)) }));
  assert.deepEqual(await story(), [`${doing.name}>${todo.name}`, `${todo.name}>Shipped`]);
});

test("an open task with an estimate says how much was logged on it, also long ago", async () => {
  good(await api(admin, "PATCH", `projects?id=eq.${open.id}`, { parts: ["time"] }));
  good(await api(admin, "POST", "time_entries", [[-90, 60], [0, 30]].map(([n, minutes]) => ({ user_id: kim.id, workspace_id: ws, project_id: open.id, task_id: one, day: day(n).slice(0, 10), minutes }))));
  const f = await load(kim, [open.id], day(0).slice(0, 10)), t = f.tasks.find((x) => x.id === one);
  assert.deepEqual([t.estimate, t.logged], [4, 90]);
});

test("a dashboard is its maker's until the team gets it, and only its maker and admins change it", async () => {
  const d = await board(kim, " Mine ", { widgets: [widget("number", { measure: "open" })] });
  const see = (who) => get(who, `dashboards?id=eq.${d.id}&select=name`);
  assert.deepEqual([(await see(kim)).length, (await see(ana)).length, (await see(lee)).length], [1, 0, 0]);
  assert.equal((await see(kim))[0].name, "Mine");
  bad(await rpc(ana, "dashboard_link", { p_id: d.id, p_on: true }), /not found/);
  bad(await rpc(kim, "dashboard_link", { p_id: d.id, p_on: true }), /team first/);
  good(await api(kim, "PATCH", `dashboards?id=eq.${d.id}&select=id`, { team: true }));
  assert.deepEqual([(await see(ana)).length, (await see(lee)).length, (await see(ben)).length], [1, 1, 0]);
  assert.deepEqual(good(await api(lee, "PATCH", `dashboards?id=eq.${d.id}&select=id`, { name: "Hers" })), []);
  assert.deepEqual(good(await api(lee, "DELETE", `dashboards?id=eq.${d.id}&select=id`)), []);
  good(await api(ana, "PATCH", `dashboards?id=eq.${d.id}&select=id`, { name: "Ours" }));
  bad(await api(kim, "PATCH", `dashboards?id=eq.${d.id}&select=id`, { is_on: true }));
  bad(await api(kim, "PATCH", `dashboards?id=eq.${d.id}&select=id`, { owner_id: lee.id }));
  bad(await api(kim, "GET", `dashboards?id=eq.${d.id}&select=token`));
  bad(await api(ben, "POST", "dashboards", { workspace_id: ws, name: "x" }));
  // An admin stops sharing it, and it's its maker's alone again.
  bad(await rpc(lee, "dashboard_team", { p_id: d.id, p_on: false }), /not found/);
  good(await rpc(ana, "dashboard_team", { p_id: d.id, p_on: false }));
  assert.deepEqual([(await see(kim)).length, (await see(ana)).length], [1, 0]);
  bad(await rpc(ana, "dashboard_team", { p_id: d.id, p_on: true }), /not found/);
  good(await rpc(kim, "dashboard_team", { p_id: d.id, p_on: true }));
  // Changed by someone else in between: nothing is written over.
  assert.deepEqual(good(await api(kim, "PATCH", `dashboards?id=eq.${d.id}&edited_at=eq.${encodeURIComponent(d.edited_at)}&select=id`, { name: "Late" })), []);
  for (const [widgets, why] of [[{}, /Widgets/], [[{ kind: "number" }], /can't be saved/], [[widget("bomb")], /can't be saved/], [Array.from({ length: 31 }, () => widget("number")), /30 widgets/], [[widget("text", { text: "x".repeat(100001) })], /too long/]]) bad(await api(kim, "PATCH", `dashboards?id=eq.${d.id}&select=id`, { widgets }), why);
});

test("a link shows results and nothing behind them, for as long as it's on", async () => {
  const d = await board(kim, "For the client", { team: true, widgets: [widget("number", { measure: "open" }), widget("ranking", { by: "project" }), widget("tasks", { which: "late" }), widget("text", { text: "Hello there" })] });
  const token = good(await rpc(kim, "dashboard_link", { p_id: d.id, p_on: true }));
  assert.match(token, /^[0-9a-f]{64}$/);
  const page = async (t = token) => (await fetch(`${APP}/d/${t}`)).text();
  const gone = (html) => html.includes(`{\\"d\\":null}`);
  const html = await page();
  for (const text of ["For the client", "Hello there", "Open task", "Secret work"]) assert.ok(html.includes(text), text);
  for (const hidden of [one, kim.id, kim.email, open.id, "Hush task"]) assert.ok(!html.includes(hidden), `${hidden} isn't there`);
  bad(await rpc(kim, "dashboard_open", { p_token: token }));
  // A task hidden from the team is nobody's business outside, though its maker sees it.
  assert.ok(html.includes("Quokka late") === false);
  const quokka = good(await api(kim, "POST", "tasks?select=id", { workspace_id: ws, project_id: secret.id, title: "Quokka late", due_at: "2026-01-02" }))[0].id;
  assert.ok((await page()).includes("Quokka late"));
  good(await api(kim, "PATCH", `tasks?id=eq.${quokka}&select=id`, { private: true }));
  assert.ok(!(await page()).includes("Quokka"));
  good(await api(admin, "DELETE", `tasks?id=eq.${quokka}&select=id`));
  assert.equal(good(await rpc(lee, "dashboard_link", { p_id: d.id }).then((r) => (r.ok ? r : { ok: true, data: null }))), null, "a teammate doesn't get it");
  const next = good(await rpc(ana, "dashboard_link", { p_id: d.id, p_new: true }));
  assert.notEqual(next, token);
  assert.ok(gone(await page()));
  assert.ok((await page(next)).includes("Hello there"));
  // It shows what its maker sees now.
  good(await rpc(ana, "update_record", { p_type: "project", p_id: secret.id, p_key: "lead_id", p_value: ana.id }));
  good(await api(admin, "DELETE", `project_members?project_id=eq.${secret.id}&user_id=eq.${kim.id}`));
  assert.ok(!(await page(next)).includes("Secret work"));
  good(await api(kim, "PATCH", `dashboards?id=eq.${d.id}&select=id`, { team: false }));
  assert.ok(gone(await page(next)), "not shared any more, so no link either");
  good(await api(kim, "PATCH", `dashboards?id=eq.${d.id}&select=id`, { team: true }));
  assert.equal(good(await rpc(kim, "dashboard_link", { p_id: d.id })), null);
  good(await rpc(kim, "dashboard_link", { p_id: d.id, p_on: true }));
  assert.ok((await page(next)).includes("Hello there"));
  // Its maker leaves the agency.
  good(await api(admin, "DELETE", `workspace_members?workspace_id=eq.${ws}&user_id=eq.${kim.id}`));
  assert.ok(gone(await page(next)));
});
