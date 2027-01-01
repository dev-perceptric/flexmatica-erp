// Views, favorites, recent items, notes, links on a timeline, moving dates and search (docs/logic.md, section 36), on the real database.
import assert from "node:assert/strict";
import { test } from "node:test";
import { ana, api, ben, client, person, rpc, ws } from "./kit.mjs";

const good = (r) => (assert.ok(r.ok, JSON.stringify(r.data)), r.data);
const bad = (r, why) => { assert.equal(r.ok, false, JSON.stringify(r.data)); if (why) assert.match(r.data.message, why); };
const join = async (name, role = "member") => {
  const p = await person(name);
  good(await rpc(p, "invite_accept", { p_token: good(await rpc(ana, "invite_create", { p_ws: ws, p_email: p.email, p_role: role })) }));
  return p;
};
const [max, mia, boss] = await Promise.all([join("max"), join("mia"), join("boss", "admin")]);
const project = async (who, name, more = {}) => good(await rpc(who, "project_create", { p_ws: ws, p_name: name, ...more }));
const add = async (who, more) => good(await api(who, "POST", "tasks?select=*", { workspace_id: ws, title: "Task", ...more }))[0];
const view = async (who, more = {}) => good(await api(who, "POST", "views?select=*", { workspace_id: ws, object: "company", name: "Mine", config: { filters: [] }, ...more }))[0];
const sees = async (who, id) => good(await api(who, "GET", `views?id=eq.${id}&select=id`)).length === 1;
const change = async (who, id, body) => { const r = await api(who, "PATCH", `views?id=eq.${id}&select=id`, body); return r.ok ? r.data.length : r.data.message; };
const find = async (who, words, most) => good(await rpc(who, "search_all", { p_ws: ws, p_words: words, ...(most ? { p_most: most } : {}) }));
const kinds = (rows) => rows.map((r) => `${r.kind}:${r.title}`);

test("a view is the team's until its owner makes it private, and then not even an admin sees it", async () => {
  const v = await view(max);
  assert.deepEqual(await Promise.all([max, mia, boss, ana].map((w) => sees(w, v.id))), [true, true, true, true]);
  assert.match(await change(boss, v.id, { private: true }), /Only the person who made/);
  assert.equal(await change(boss, v.id, { name: "Team's" }), 1);
  good(await rpc(max, "view_share", { p_id: v.id, p_private: true, p_people: [] }));
  assert.deepEqual(await Promise.all([max, mia, boss, ana].map((w) => sees(w, v.id))), [true, false, false, false]);
  assert.equal(await change(boss, v.id, { name: "Taken" }), 0);
  assert.equal(good(await api(boss, "DELETE", `views?id=eq.${v.id}&select=id`)).length, 0);
  bad(await rpc(boss, "view_share", { p_id: v.id, p_private: false, p_people: [] }), /Only the person who made/);
});

test("sharing says who sees a view and who changes it", async () => {
  const v = await view(max);
  bad(await rpc(max, "view_share", { p_id: v.id, p_private: true, p_people: [{ id: ben.id }] }), /on your team/);
  good(await rpc(max, "view_share", { p_id: v.id, p_private: true, p_people: [{ id: mia.id }] }));
  assert.equal(await sees(mia, v.id), true);
  assert.equal(await change(mia, v.id, { name: "Hers" }), 0);
  good(await rpc(max, "view_share", { p_id: v.id, p_private: true, p_people: [{ id: mia.id, edit: true }] }));
  assert.equal(await change(mia, v.id, { config: { filters: [], layout: "list" } }), 1);
  assert.match(await change(mia, v.id, { private: false }), /Only the person who made/);
  assert.match(await change(mia, v.id, { locked: true }), /or an admin/);
  assert.match(await change(mia, v.id, { owner_id: mia.id }), /stays with its list/);
  assert.equal(good(await api(mia, "DELETE", `views?id=eq.${v.id}&select=id`)).length, 0);
  assert.equal(good(await api(boss, "GET", `view_people?view_id=eq.${v.id}`)).length, 0);
  bad(await api(mia, "POST", "view_people", { view_id: v.id, workspace_id: ws, user_id: mia.id, can_edit: true }));
  good(await rpc(max, "view_share", { p_id: v.id, p_private: true, p_people: [] }));
  assert.equal(await sees(mia, v.id), false);
});

test("a view shared with someone outside its private project stays shut", async () => {
  const p = await project(max, "Shut views", { p_private: true });
  const v = await view(max, { object: "task", project_id: p });
  good(await rpc(max, "view_share", { p_id: v.id, p_private: false, p_people: [{ id: mia.id, edit: true }] }));
  assert.equal(await sees(mia, v.id), false);
  bad(await api(mia, "POST", "favorites", { workspace_id: ws, view_id: v.id }));
  bad(await api(mia, "POST", "favorites", { workspace_id: ws, project_id: p }));
  assert.equal((await find(mia, "Shut views")).length, 0);
});

test("a locked view changes only after it's unlocked", async () => {
  const v = await view(max);
  assert.equal(await change(max, v.id, { locked: true }), 1);
  for (const who of [max, ana]) assert.match(await change(who, v.id, { name: "New" }), /Unlock this view/);
  assert.equal(await change(ana, v.id, { locked: false }), 1);
  assert.equal(await change(max, v.id, { name: "New" }), 1);
});

test("favorites, recent items and notes are each person's own", async () => {
  const p = await project(ana, "Favorite one");
  good(await api(max, "POST", "favorites", { workspace_id: ws, project_id: p }));
  bad(await api(max, "POST", "favorites", { workspace_id: ws, project_id: p }));
  bad(await api(max, "POST", "favorites", { workspace_id: ws, project_id: p, user_id: mia.id }));
  assert.equal(good(await api(max, "GET", "favorites?select=id")).length, 1);
  assert.equal(good(await api(ana, "GET", "favorites?select=id")).length, 0);

  const doc = { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "Call Sam", marks: [{ type: "bold" }] }, { type: "evil", content: [] }] }] };
  const n = good(await api(max, "POST", "stickies?select=*", { workspace_id: ws, doc, color: "pink" }))[0];
  assert.equal(n.body, "Call Sam");
  assert.ok(!JSON.stringify(n.doc).includes("evil"));
  assert.equal(good(await api(ana, "GET", "stickies?select=id")).length, 0);
  assert.equal(good(await api(ana, "PATCH", `stickies?id=eq.${n.id}&select=id`, { color: "red" })).length, 0);
  bad(await api(max, "PATCH", `stickies?id=eq.${n.id}`, { user_id: ana.id }));
  bad(await api(max, "POST", "stickies", { workspace_id: ws, user_id: ana.id }));

  const shut = await project(ana, "Closing soon");
  const t = await add(ana, { project_id: shut, title: "Seen once" });
  for (const [kind, id] of [["project", shut], ["task", t.id], ["project", p]]) good(await rpc(max, "recent_add", { p_ws: ws, p_kind: kind, p_id: id }));
  const recent = async (who) => good(await rpc(who, "recent_list", { p_ws: ws }));
  assert.deepEqual(kinds(await recent(max)), ["project:Favorite one", "task:Seen once", "project:Closing soon"]);
  assert.deepEqual(await recent(mia), []);
  // It turns private: gone from the list, title and all. The same for something that was never his to open.
  good(await api(ana, "PATCH", `projects?id=eq.${shut}`, { private: true }));
  assert.deepEqual(kinds(await recent(max)), ["project:Favorite one"]);
  const never = await add(ana, { project_id: shut, title: "Never his" });
  good(await rpc(max, "recent_add", { p_ws: ws, p_kind: "task", p_id: never.id }));
  assert.deepEqual(kinds(await recent(max)), ["project:Favorite one"]);
  assert.deepEqual(good(await rpc(ben, "recent_list", { p_ws: ws })), []);
});

test("only the last 30 opened are kept", async () => {
  const p = await project(ana, "Many");
  const made = good(await api(ana, "POST", "tasks?select=id", Array.from({ length: 35 }, (_, i) => ({ workspace_id: ws, project_id: p, title: `T${i}` }))));
  for (const t of made) good(await rpc(mia, "recent_add", { p_ws: ws, p_kind: "task", p_id: t.id }));
  const list = good(await rpc(mia, "recent_list", { p_ws: ws }));
  assert.equal(list.length, 12);
  assert.equal(list[0].id, made.at(-1).id);
});

test("links on a timeline: three kinds, one per pair, and none to a private task", async () => {
  const p = await project(ana, "Line");
  const shut = await project(ana, "Line shut", { p_private: true });
  const [a, b, c] = [await add(ana, { project_id: p, title: "A" }), await add(ana, { project_id: p, title: "B" }), await add(ana, { project_id: shut, title: "C" })];
  const tie = (who, x, y, kind) => rpc(who, "task_tie", { p_a: x.id, p_b: y.id, p_kind: kind });
  good(await tie(max, a, b, "starts"));
  bad(await tie(max, b, a, "finishes"), /already linked/);
  bad(await tie(max, a, c, "blocks"), /not found/);
  bad(await tie(ana, a, a, "blocks"));
  bad(await tie(ana, a, b, "related"), /kind of link/);
  good(await tie(ana, b, c, "blocks"));
  const ties = async (who, project = p) => good(await rpc(who, "task_ties", { p_ws: ws, p_project: project })).map((x) => x.kind).sort();
  assert.deepEqual([await ties(max), await ties(ana), await ties(max, shut), await ties(ben)], [["starts"], ["blocks", "starts"], [], []]);
  assert.ok((await ties(ana, null)).length >= 2);
  const around = async (id) => good(await rpc(max, "task_around", { p_task: id })).relations.map((r) => [r.kind, r.task?.title ?? null]);
  assert.deepEqual(await around(a.id), [["starts", "B"]]);
  assert.deepEqual(await around(b.id), [["started", "A"], ["blocks", null]]);
  // From the task itself, a new kind takes the old one's place.
  good(await rpc(max, "task_relate", { p_task: a.id, p_other: b.id, p_kind: "finished", p_replace: true }));
  assert.deepEqual(await around(a.id), [["finished", "B"]]);
  assert.deepEqual(await around(b.id), [["finishes", "A"], ["blocks", null]]);
});

test("dates move together or not at all, and what they were comes back", async () => {
  const p = await project(ana, "Dates");
  const shut = await project(ana, "Dates shut", { p_private: true });
  const [a, b] = [await add(ana, { project_id: p, start_on: "2027-01-04", due_at: "2027-01-06" }), await add(ana, { project_id: p, due_at: "2027-01-08" })];
  const c = await add(ana, { project_id: shut, due_at: "2027-01-08" });
  const at = async () => good(await api(ana, "GET", `tasks?id=in.(${a.id},${b.id},${c.id})&select=start_on,due_at&order=number,created_at`)).map((t) => `${t.start_on ?? ""}>${t.due_at}`).sort();
  const before = await at();
  const to = [{ id: a.id, start_on: "2027-01-05", due_at: "2027-01-07" }, { id: b.id, start_on: null, due_at: "2027-01-09" }];
  bad(await rpc(max, "tasks_move", { p_items: [...to, { id: c.id, start_on: null, due_at: "2027-02-01" }] }), /moved or deleted/);
  bad(await rpc(max, "tasks_move", { p_items: [to[0], { id: b.id, start_on: "2027-03-01", due_at: "2027-01-09" }] }), /before the start/);
  assert.deepEqual(await at(), before);
  bad(await rpc(max, "tasks_move", { p_items: to.map((x) => ({ ...x, from: { start_on: "2020-01-01", due_at: null } })) }), /changed these dates/);
  const was = good(await rpc(max, "tasks_move", { p_items: to }));
  good(await rpc(max, "tasks_move", { p_items: to.map((x) => ({ ...x, from: { start_on: "2020-01-01", due_at: null } })) }));
  assert.ok((await at()).includes("2027-01-05>2027-01-07"));
  good(await rpc(max, "tasks_move", { p_items: was }));
  assert.deepEqual(await at(), before);
  assert.ok(good(await api(ana, "GET", `task_events?task_id=eq.${a.id}&field=eq.due_at&select=id`)).length >= 2, "each move is in the history");
});

test("search finds every kind of thing, and nothing someone can't open", async () => {
  const c = await client();
  const p = await project(ana, "Zebra rebrand");
  const shut = await project(ana, "Zebra secret", { p_private: true });
  const t = await add(ana, { project_id: p, title: "Zebra logo" });
  const deep = await add(ana, { project_id: p, title: "Brief", description: `${"x ".repeat(80)}the zebra has stripes and\nnothing else matters here` });
  const hid = await add(ana, { project_id: shut, title: "Zebra payroll" });
  good(await api(ana, "POST", "task_comments", { workspace_id: ws, task_id: t.id, body: "More zebra please" }));
  good(await api(ana, "POST", "task_comments", { workspace_id: ws, task_id: hid.id, body: "zebra salaries" }));
  const open = await view(ana, { name: "Zebra view" });
  const own = await view(ana, { name: "Zebra private" });
  good(await rpc(ana, "view_share", { p_id: own.id, p_private: true, p_people: [] }));
  good(await api(ana, "POST", "deals", { workspace_id: ws, company_id: c.id, name: "Zebra retainer", pipeline_id: good(await api(ana, "GET", "pipelines?select=id&limit=1"))[0].id, stage: "lead" }));
  assert.deepEqual(kinds(await find(max, "zebra")).sort(), ["comment:Zebra logo", "deal:Zebra retainer", "project:Zebra rebrand", "task:Brief", "task:Zebra logo", "view:Zebra view"]);
  assert.equal((await find(ana, "zebra")).length, 10);
  assert.deepEqual(await find(ben, "zebra"), []);
  assert.deepEqual(good(await rpc(ben, "search_all", { p_ws: ws, p_words: "zebra" })), []);
  const row = (await find(max, "stripes zebra")).find((x) => x.id === deep.id);
  assert.match(row.near, /^….*zebra has stripes and nothing else/);
  const code = good(await api(ana, "GET", `projects?id=eq.${p}&select=key`))[0].key;
  assert.equal((await find(max, `${code}-${t.number}`))[0].id, t.id);
  assert.equal((await find(max, "client")).some((x) => x.kind === "client"), true);
  assert.equal((await find(max, "zebra", 1)).filter((x) => x.kind === "task").length, 1);
  for (const odd of ["", "   ", "%", "_", "'", "\\", "a".repeat(5000)]) assert.ok(Array.isArray(await find(max, odd)));
  assert.equal((await find(max, "%")).length, 0);
  assert.equal((await find(max, view.name && open.name)).at(-1).near, "company", "a view says which list it's on");
});

test("counts for a card: subtasks, files, links and comments", async () => {
  const p = await project(ana, "Counted");
  const t = await add(ana, { project_id: p });
  await add(ana, { project_id: p, parent_id: t.id });
  good(await api(ana, "POST", "task_comments", { workspace_id: ws, task_id: t.id, body: "One" }));
  good(await api(ana, "POST", "task_links", { workspace_id: ws, task_id: t.id, url: "https://example.com" }));
  good(await api(ana, "POST", "task_files", { workspace_id: ws, task_id: t.id, name: "a.txt", data: "aGk=" }));
  const count = async (body) => good(await rpc(ana, "task_counts", { p_ws: ws, ...body })).find((x) => x.task_id === t.id);
  const want = { task_id: t.id, subs: 1, done: 0, blocked: false, files: 1, links: 1, comments: 1 };
  assert.deepEqual([await count({ p_project: p }), await count({ p_all: true }), await count({ p_project: null })], [want, want, undefined]);
});
