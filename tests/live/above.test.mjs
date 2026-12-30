// Above projects: stages, priority and labels, teams and what they open, goals, releases.
// Run with: npm run test:above
import assert from "node:assert/strict";
import { test } from "node:test";
import { admin, ana, api, ben, person, rpc, ws } from "./kit.mjs";

const good = (r) => (assert.ok(r.ok, JSON.stringify(r.data)), r.data);
const bad = (r, why) => { assert.equal(r.ok, false, JSON.stringify(r.data)); if (why) assert.match(r.data?.message ?? "", why); };
const get = async (who, path) => good(await api(who, "GET", path));
const join = async (name, role = "member") => {
  const p = await person(name);
  good(await rpc(p, "invite_accept", { p_token: good(await rpc(ana, "invite_create", { p_ws: ws, p_email: p.email, p_role: role })) }));
  return p;
};
const kim = await join("kim"), lee = await join("lee"), max = await join("max");
const project = async (who, name, closed = false) => good(await rpc(who, "project_make", { p_ws: ws, p_name: name, p_company: null, p_private: closed, p_template: null, p_copy: null, p_start: null, p_tasks: false }));
const task = async (who, project_id, title, more = {}) => good(await api(who, "POST", "tasks?select=id", { workspace_id: ws, project_id, title, ...more }))[0].id;
const put = (who, p_type, p_id, p_key, p_value) => rpc(who, "update_record", { p_type, p_id, p_key, p_value });
const one = async (who, table, id, what = "*") => (await get(who, `${table}?id=eq.${id}&select=${what}`))[0];
const make = async (who, table, row) => good(await api(who, "POST", `${table}?select=id`, { workspace_id: ws, ...row }))[0].id;
const link = (who, table, row) => api(who, "POST", table, { workspace_id: ws, ...row });
const cut = async (who, path) => good(await api(who, "DELETE", `${path}&select=workspace_id`)).length;
const team = async (name, people = [], lead_id = null) => {
  const id = await make(ana, "teams", { name, lead_id });
  for (const p of people) if (p.id !== lead_id) good(await link(ana, "team_members", { team_id: id, user_id: p.id }));
  return id;
};
const stages = async () => get(ana, `project_stages?workspace_id=eq.${ws}&order=position&select=id,name,kind`);
const text = (t) => ({ type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: t }] }] });

test("stages follow the status, and the status follows the stage", async () => {
  const p = await project(ana, "Stage one"), q = await project(ana, "Stage two");
  assert.deepEqual(await one(ana, "projects", p, "stage_id,status"), { stage_id: null, status: "active" });
  good(await put(ana, "project", q, "status", "done"));
  const mine = [{ name: "Pitch", kind: "planned" }, { name: "Design", kind: "active" }, { name: "Build", kind: "active" }, { name: "Live", kind: "done" }];
  bad(await rpc(kim, "project_stages_save", { p_ws: ws, p_stages: mine, p_was: [] }), /owners and admins/);
  bad(await rpc(ana, "project_stages_save", { p_ws: ws, p_stages: mine.slice(0, 3), p_was: [] }), /completed/);
  bad(await rpc(ana, "project_stages_save", { p_ws: ws, p_stages: [...mine, { name: "design", kind: "active" }], p_was: [] }), /own name/);
  good(await rpc(ana, "project_stages_save", { p_ws: ws, p_stages: mine, p_was: [] }));
  const by = Object.fromEntries((await stages()).map((s) => [s.name, s]));
  assert.equal((await one(ana, "projects", p)).stage_id, by.Design.id);
  assert.equal((await one(ana, "projects", q)).stage_id, by.Live.id);
  good(await put(ana, "project", p, "stage_id", by.Build.id));
  assert.equal((await one(ana, "projects", p)).status, "active");
  good(await put(ana, "project", p, "stage_id", by.Pitch.id));
  assert.equal((await one(ana, "projects", p)).status, "planned");
  // No stage of this type: the project keeps the status, without a stage.
  good(await put(ana, "project", p, "status", "hold"));
  assert.deepEqual(await one(ana, "projects", p, "stage_id,status"), { stage_id: null, status: "hold" });
  good(await put(ana, "project", p, "status", "active"));
  assert.equal((await one(ana, "projects", p)).stage_id, by.Design.id);
  assert.equal((await one(ana, "projects", await project(ana, "Stage new"))).stage_id, by.Design.id);

  bad(await rpc(ana, "project_stages_save", { p_ws: ws, p_stages: mine, p_was: [] }), /changed the stages/);
  // Design goes, so its projects are in Build. Pitch is about paused ones from now on.
  const next = [by.Pitch, by.Build, by.Live].map((s) => (s.name === "Pitch" ? { ...s, name: "Waiting", kind: "hold" } : s));
  const r = await project(ana, "Stage wait");
  good(await put(ana, "project", r, "stage_id", by.Pitch.id));
  good(await rpc(ana, "project_stages_save", { p_ws: ws, p_stages: next, p_was: Object.values(by).map((s) => s.id) }));
  assert.equal((await one(ana, "projects", p)).stage_id, by.Build.id);
  assert.deepEqual(await one(ana, "projects", r, "stage_id,status"), { stage_id: by.Pitch.id, status: "hold" });
  assert.equal((await get(admin, `projects?workspace_id=eq.${ws}&stage_id=is.null&select=name`)).length, 0);
  bad(await put(ana, "project", p, "stage_id", crypto.randomUUID()), /not found/i);
  good(await rpc(ana, "project_stages_save", { p_ws: ws, p_stages: [], p_was: next.map((s) => s.id) }));
  assert.deepEqual(await one(ana, "projects", r, "stage_id,status"), { stage_id: null, status: "hold" });
});

test("a project has a priority and the agency's labels, set by who manages it", async () => {
  const p = await project(ana, "Labeled");
  good(await put(ana, "project", p, "labels", ["Retainer", "retainer", " Web "]));
  assert.deepEqual((await one(ana, "projects", p)).labels, ["Retainer", "Web"]);
  const q = await project(ana, "Labeled too");
  good(await put(ana, "project", q, "labels", ["WEB"]));
  assert.deepEqual((await one(ana, "projects", q)).labels, ["Web"]);
  good(await put(ana, "project", p, "priority", "high"));
  bad(await put(ana, "project", p, "priority", "huge"));
  bad(await put(kim, "project", p, "labels", ["Sneaky"]), /lead and admins/);
  const all = await get(kim, `project_labels?workspace_id=eq.${ws}&select=id,name`);
  assert.ok(!all.some((l) => l.name === "Sneaky"));
  const web = all.find((l) => l.name === "Web").id;
  bad(await rpc(kim, "project_label_save", { p_ws: ws, p_name: "X", p_id: web }), /owners and admins/);
  bad(await rpc(ana, "project_label_save", { p_ws: ws, p_name: "retainer", p_id: web }), /already used/);
  good(await rpc(ana, "project_label_save", { p_ws: ws, p_name: "Website", p_id: web, p_color: "pink" }));
  assert.deepEqual((await one(ana, "projects", p)).labels, ["Retainer", "Website"]);
  bad(await rpc(kim, "project_label_remove", { p_id: web }));
  good(await rpc(ana, "project_label_remove", { p_id: web }));
  assert.deepEqual((await one(ana, "projects", q)).labels, []);
});

test("a team opens its projects, and leaving takes that away again", async () => {
  const shut = await project(ana, "Secret launch", true), t = await team("Design", [kim], kim.id);
  const id = await task(ana, shut, "Hidden task");
  assert.equal(await one(kim, "projects", shut), undefined);
  // Its lead can't let the team into a private project they don't manage, or see that there is one.
  bad(await link(kim, "team_projects", { team_id: t, project_id: shut }));
  good(await link(ana, "team_projects", { team_id: t, project_id: shut }));
  assert.ok(await one(kim, "projects", shut));
  assert.ok(await one(kim, "tasks", id));
  assert.equal(await one(lee, "projects", shut), undefined);
  assert.deepEqual(await get(lee, `team_projects?team_id=eq.${t}&select=project_id`), []);
  good(await put(ana, "task", id, "assignees", [kim.id, ana.id]));
  good(await link(kim, "team_members", { team_id: t, user_id: lee.id }));
  bad(await link(lee, "team_members", { team_id: t, user_id: max.id }));
  assert.ok(await one(lee, "tasks", id));
  good(await put(lee, "task", id, "assignees", [kim.id, lee.id, ana.id]));
  // Lee leaves by themselves, and is off the task.
  assert.equal(await cut(lee, `team_members?team_id=eq.${t}&user_id=eq.${kim.id}`), 0);
  assert.equal(await cut(lee, `team_members?team_id=eq.${t}&user_id=eq.${lee.id}`), 1);
  assert.equal(await one(lee, "projects", shut), undefined);
  assert.deepEqual((await one(admin, "tasks", id)).assignees, [kim.id, ana.id]);
  // Unlinked by the lead of the team.
  assert.equal(await cut(kim, `team_projects?team_id=eq.${t}&project_id=eq.${shut}`), 1);
  assert.equal(await one(kim, "projects", shut), undefined);
  assert.deepEqual((await one(admin, "tasks", id)).assignees, [ana.id]);
  // Deleting the team does the same.
  good(await link(ana, "team_projects", { team_id: t, project_id: shut }));
  good(await put(ana, "task", id, "assignees", [kim.id, ana.id]));
  assert.equal(await cut(kim, `teams?id=eq.${t}`), 0);
  assert.equal(await cut(ana, `teams?id=eq.${t}`), 1);
  assert.equal(await one(kim, "projects", shut), undefined);
  assert.deepEqual((await one(admin, "tasks", id)).assignees, [ana.id]);
});

test("someone in two teams, or in the project itself, keeps what the other one gives", async () => {
  const shut = await project(ana, "Twice shut", true), a = await team("Twice A", [kim]), b = await team("Twice B", [kim]), id = await task(ana, shut, "Kept");
  for (const t of [a, b]) good(await link(ana, "team_projects", { team_id: t, project_id: shut }));
  good(await put(ana, "task", id, "assignees", [kim.id]));
  assert.equal(await cut(ana, `team_projects?team_id=eq.${a}&project_id=eq.${shut}`), 1);
  assert.deepEqual((await one(kim, "tasks", id)).assignees, [kim.id]);
  assert.equal(await cut(ana, `teams?id=eq.${b}`), 1);
  assert.equal(await one(kim, "tasks", id), undefined);
});

test("only owners and admins make and delete teams, and a lead who leaves the team doesn't lead it", async () => {
  bad(await link(kim, "teams", { name: "Own" }));
  const t = await team("Copy", [kim, lee], lee.id);
  bad(await link(ana, "teams", { name: " copy " }), /already used/);
  good(await api(lee, "PATCH", `teams?id=eq.${t}&select=id`, { about: "Words" }));
  assert.deepEqual(good(await api(kim, "PATCH", `teams?id=eq.${t}&select=id`, { about: "Mine" })), []);
  assert.equal(await cut(ana, `team_members?team_id=eq.${t}&user_id=eq.${lee.id}`), 1);
  assert.equal((await one(ana, "teams", t)).lead_id, null);
  assert.equal((await one(max, "teams", t)).name, "Copy");
});

test("a team's pages are only for the team, also through search, links, moving and the trash", async () => {
  const t = await team("Paper", [kim], kim.id), [{ id: c }] = await get(kim, `page_collections?team_id=eq.${t}&select=id`);
  const add = async (who, more) => good(await rpc(who, "page_add", { p_ws: ws, ...more }));
  const own = await add(kim, { p_collection: c, p_title: "Rates we ask" }), inside = await add(kim, { p_parent: own, p_title: "Rates below" });
  assert.deepEqual(await get(lee, `page_collections?team_id=eq.${t}&select=id`), []);
  for (const p of [own, inside]) assert.deepEqual([!!(await one(kim, "pages", p, "id")), !!(await one(ana, "pages", p, "id")), !!(await one(lee, "pages", p, "id")), !!(await one(ben, "pages", p, "id"))], [true, true, false, false]);
  assert.equal(good(await rpc(lee, "search_all", { p_ws: ws, p_words: "rates" })).length, 0);
  assert.equal(good(await rpc(kim, "search_all", { p_ws: ws, p_words: "rates" }))[0].sub, "Paper");
  bad(await rpc(lee, "page_add", { p_ws: ws, p_collection: c }), /not found/);
  bad(await rpc(lee, "page_add", { p_ws: ws, p_parent: own }));
  const open = await add(lee, { p_title: "Open to all" });
  bad(await rpc(lee, "page_move", { p_page: open, p_collection: c }), /not found/);
  // Not even an admin turns its place into a collection for everyone.
  assert.equal(await cut(ana, `page_collections?id=eq.${c}`), 0);
  assert.deepEqual(good(await api(ana, "PATCH", `page_collections?id=eq.${c}&select=id`, { name: "Ours" })), []);
  // The lead of the team manages its pages.
  const other = await add(ana, { p_collection: c, p_title: "Fees" });
  good(await rpc(kim, "page_set", { p_page: other, d: { locked: true } }));
  bad(await api(ana, "DELETE", `teams?id=eq.${t}`), /pages of this team/);
  good(await rpc(kim, "page_trash", { p_page: own }));
  assert.equal(good(await rpc(lee, "page_trash_list", { p_ws: ws })).filter((x) => x.id === own).length, 0);
  assert.equal(good(await rpc(kim, "page_trash_list", { p_ws: ws })).find((x) => x.id === own).place, "Paper");
  good(await rpc(kim, "page_set", { p_page: other, d: { locked: false } }));
  good(await rpc(ana, "page_move", { p_page: other }));
  assert.ok(await one(lee, "pages", other, "id"));
  assert.equal(await cut(ana, `teams?id=eq.${t}`), 1);
  assert.deepEqual(await get(admin, `pages?id=in.(${own},${inside})&select=id`), []);
});

test("a team's views are for the team", async () => {
  const t = await team("Lookers", [kim]), row = { object: "team_task", name: "Late", config: {}, team_id: t };
  const id = await make(kim, "views", row);
  bad(await link(lee, "views", row));
  bad(await link(kim, "views", { ...row, object: "all_task" }));
  assert.deepEqual([!!(await one(kim, "views", id)), !!(await one(ana, "views", id)), !!(await one(lee, "views", id))], [true, true, false]);
});

test("a goal counts each task once, and only what the one looking can open", async () => {
  const open = await project(ana, "Goal open"), shut = await project(ana, "Goal shut", true);
  const a = await task(ana, open, "A"), b = await task(ana, open, "B", { due_at: "2020-01-01" }), hid = await task(ana, shut, "Hid");
  await task(ana, open, "Under", { parent_id: a });
  good(await put(ana, "task", a, "done_at", new Date().toISOString()));
  const g = await make(kim, "goals", { name: " Grow ", doc: text("Twice as many clients"), due_on: "2027-06-01" });
  assert.equal((await one(lee, "goals", g)).name, "Grow");
  for (const p of [open, shut]) good(await link(ana, "goal_projects", { goal_id: g, project_id: p }));
  // Already counted through its project.
  good(await link(lee, "goal_tasks", { goal_id: g, task_id: b }));
  bad(await link(lee, "goal_tasks", { goal_id: g, task_id: hid }));
  good(await link(ana, "goal_tasks", { goal_id: g, task_id: hid }));
  const sum = async (who) => good(await rpc(who, "above_progress", { p_ws: ws })).find((x) => x.id === g), left = async (who) => good(await rpc(who, "above_hidden", { p_ws: ws })).find((x) => x.id === g);
  assert.deepEqual(await sum(ana), { kind: "goal", id: g, total: 3, done: 1, late: 1 });
  assert.deepEqual(await sum(kim), { kind: "goal", id: g, total: 2, done: 1, late: 1 });
  assert.deepEqual(await left(kim), { id: g, projects: 1, tasks: 1 });
  assert.equal(await left(ana), undefined);
  assert.equal(good(await rpc(ben, "above_hidden", { p_ws: ws })).length, 0);
  assert.equal((await get(kim, `goal_projects?goal_id=eq.${g}&select=project_id`)).length, 1);
  assert.equal((await get(kim, `goal_tasks?goal_id=eq.${g}&select=task_id`)).length, 1);
  assert.equal((await get(kim, `task_events?task_id=eq.${b}&field=eq.goal&select=now`))[0].now, "Grow");
  // Who changes it: its maker, its lead, and admins.
  assert.deepEqual(good(await api(lee, "PATCH", `goals?id=eq.${g}&select=id`, { state: "active" })), []);
  good(await api(kim, "PATCH", `goals?id=eq.${g}&select=id`, { lead_id: lee.id }));
  assert.equal(good(await api(lee, "PATCH", `goals?id=eq.${g}&select=id`, { state: "reached" })).length, 1);
  assert.ok((await one(kim, "goals", g)).closed_at);
  bad(await api(kim, "PATCH", `goals?id=eq.${g}&select=id`, { start_on: "2028-01-01" }), /before the start/);
  bad(await link(max, "goal_projects", { goal_id: g, project_id: await project(ana, "Not max") }));
  good(await link(max, "goal_projects", { goal_id: g, project_id: await project(max, "Max leads") }));
  assert.equal(good(await rpc(kim, "search_all", { p_ws: ws, p_words: "twice clients" }))[0].kind, "goal");
  assert.equal(await cut(max, `goals?id=eq.${g}`), 0);
  assert.equal(await cut(kim, `goals?id=eq.${g}`), 1);
  assert.ok(await one(ana, "tasks", b));
});

test("a release goes out, and its open tasks go to the next one or stay", async () => {
  const p = await project(ana, "Shipping"), shut = await project(ana, "Shipping shut", true);
  const r = await make(kim, "releases", { name: "Spring", notes: text("Notes") }), next = await make(kim, "releases", { name: "Summer" });
  bad(await link(lee, "releases", { name: "spring" }), /already used/);
  const [a, b, c] = [await task(ana, p, "Done one"), await task(ana, p, "Open one"), await task(ana, shut, "Shut one")];
  for (const id of [a, b]) good(await put(lee, "task", id, "release_id", r));
  good(await put(ana, "task", c, "release_id", r));
  good(await put(ana, "task", a, "done_at", new Date().toISOString()));
  const sum = async (who, id) => good(await rpc(who, "above_progress", { p_ws: ws })).find((x) => x.id === id);
  assert.deepEqual([await sum(ana, r), await sum(kim, r)].map((x) => [x.kind, x.total, x.done]), [["release", 3, 1], ["release", 2, 1]]);
  assert.deepEqual(good(await rpc(kim, "above_hidden", { p_ws: ws })).find((x) => x.id === r), { id: r, projects: 0, tasks: 1 });
  bad(await rpc(lee, "release_out", { p_release: r, p_to: next }), /admins/);
  bad(await rpc(kim, "release_out", { p_release: r, p_to: r }), /isn't out/);
  good(await rpc(kim, "release_out", { p_release: r, p_to: next }));
  assert.ok((await one(kim, "releases", r)).out_at);
  assert.deepEqual([(await one(admin, "tasks", a)).release_id, (await one(admin, "tasks", b)).release_id, (await one(admin, "tasks", c)).release_id], [r, next, next]);
  bad(await rpc(kim, "release_out", { p_release: r }), /already out/);
  bad(await rpc(kim, "release_out", { p_release: next, p_to: r }), /isn't out/);
  assert.deepEqual((await get(lee, `task_events?task_id=eq.${b}&field=eq.release&order=id&select=was,now`)), [{ was: null, now: "Spring" }, { was: "Spring", now: "Summer" }]);
  // It moves along to another project, and stays in its release.
  good(await put(ana, "task", b, "project_id", shut));
  assert.equal((await one(admin, "tasks", b)).release_id, next);
  assert.equal(await cut(kim, `releases?id=eq.${next}`), 1);
  assert.equal((await one(admin, "tasks", b)).release_id, null);
});

test("what's turned on is for owners and admins to say", async () => {
  assert.deepEqual(good(await api(kim, "PATCH", `workspaces?id=eq.${ws}&select=id`, { above: ["goals"] })), []);
  good(await api(ana, "PATCH", `workspaces?id=eq.${ws}&select=id`, { above: ["goals", "teams"] }));
  bad(await api(ana, "PATCH", `workspaces?id=eq.${ws}&select=id`, { above: ["else"] }));
});

test("leaving a team lets go of everything that came with it", async () => {
  const kids = await join("sam"), t = await team("Leavers", [kids]), p = await project(ana, "Hush leavers", true);
  good(await link(ana, "team_projects", { team_id: t, project_id: p }));
  good(await put(ana, "project", p, "default_assignee", kids.id));
  // Their own private page among the team's.
  const [c] = await get(ana, `page_collections?team_id=eq.${t}&select=id`);
  const page = good(await rpc(kids, "page_add", { p_ws: ws, p_title: "Mine", p_collection: c.id, p_private: true }));
  const open = await project(ana, "Open for now");
  good(await link(ana, "team_projects", { team_id: t, project_id: open }));
  await task(ana, open, "Theirs", { assignees: [kids.id] });
  good(await api(ana, "PATCH", `projects?id=eq.${open}&select=id`, { private: true }));
  assert.equal((await get(kids, `projects?id=eq.${open}&select=id`)).length, 1);
  assert.equal(await cut(ana, `team_members?team_id=eq.${t}&user_id=eq.${kids.id}`), 1);
  assert.deepEqual(await get(kids, `projects?id=in.(${p},${open})&select=id`), []);
  assert.equal((await one(admin, "projects", p, "default_assignee")).default_assignee, null);
  assert.deepEqual((await get(admin, `tasks?project_id=eq.${open}&select=assignees`))[0].assignees, []);
  assert.equal((await one(kids, "pages", typeof page === "string" ? page : page.id, "id,collection_id")).collection_id, null, "it's theirs, in the wiki");
  assert.equal(await cut(ana, `teams?id=eq.${t}`), 1);
});
