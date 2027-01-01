// Projects on the real database: who sees a private one, and what follows when tasks, columns, clients and people move or go.
// Needs npm run db:reset first, and .env.local. Run with: npm run test:projects
import assert from "node:assert/strict";
import { before, test } from "node:test";

const { AUTH_URL, REST_URL, SUPABASE_PUBLISHABLE_KEY: KEY, SUPABASE_SECRET_KEY: SECRET } = process.env;
const run = `${process.pid}${Date.now().toString(36)}`;
async function person(name) {
  const res = await fetch(`${AUTH_URL}/signup`, { method: "POST", headers: { "Content-Type": "application/json", apikey: KEY }, body: JSON.stringify({ email: `${name}-pr-${run}@example.test`, password: "long-enough-password" }) });
  const d = await res.json();
  return { id: d.user.id, email: d.user.email, token: d.access_token };
}
async function api(who, method, path, body) {
  const res = await fetch(`${REST_URL}/${path}`, { method, headers: { "Content-Type": "application/json", apikey: KEY, Authorization: `Bearer ${who.token}`, Prefer: "return=representation" }, body: body === undefined ? undefined : JSON.stringify(body) });
  const text = await res.text();
  return { ok: res.ok, data: text ? JSON.parse(text) : null };
}
const rpc = (who, fn, body) => api(who, "POST", `rpc/${fn}`, body);
const admin = { token: SECRET };
const good = (r) => (assert.ok(r.ok, JSON.stringify(r.data)), r.data);
const bad = (r, why) => (assert.equal(r.ok, false, "should be refused"), why && assert.match(r.data.message, why));
const cell = (who, id, key, value, type = "task") => rpc(who, "update_record", { p_type: type, p_id: id, p_key: key, p_value: value });

// Ana owns the agency. Max and Mia are members. Zed has an agency of his own.
let ana, max, mia, zed, ws, wsZ, client;
const join = async (who, role = "member") => good(await rpc(who, "invite_accept", { p_token: good(await rpc(ana, "invite_create", { p_ws: ws, p_email: who.email, p_role: role })) }));
const project = async (who, name, more = {}) => good(await rpc(who, "project_create", { p_ws: ws, p_name: name, ...more }));
const states = async (p) => good(await api(ana, "GET", `project_states?project_id=eq.${p}&select=id,name,kind&order=position`));
const add = async (who, more) => good(await api(who, "POST", "tasks?select=id,number,state_id,done_at,assignees,parent_id", { workspace_id: ws, title: "Task", ...more }))[0];
const task = async (id) => good(await api(ana, "GET", `tasks?id=eq.${id}&select=*,project_states(name,kind)`))[0];

before(async () => {
  [ana, max, mia, zed] = await Promise.all(["ana", "max", "mia", "zed"].map(person));
  ws = good(await rpc(ana, "create_workspace", { p_name: "Agency A" }));
  wsZ = good(await rpc(zed, "create_workspace", { p_name: "Agency Z" }));
  await join(max);
  await join(mia);
  client = good(await rpc(ana, "record_new", { p_ws: ws, p_type: "company", p_values: { name: "Northwind Dental" } })).id;
});

test("any teammate makes as many as they like, for one client or for none", async () => {
  const made = [await project(max, "SEO", { p_company: client }), await project(max, "Website rebuild", { p_company: client }), await project(mia, "Website refresh", { p_company: client }), await project(ana, "Hiring")];
  const rows = good(await api(ana, "GET", `projects?id=in.(${made})&select=key,company_id,lead_id&order=created_at`));
  assert.deepEqual(rows.map((r) => r.key), ["SEO", "WR", "WR2", "HIR"]);
  assert.deepEqual(rows.map((r) => r.company_id), [client, client, client, null]);
  assert.equal(rows[0].lead_id, max.id);
  assert.deepEqual((await states(made[0])).map((s) => s.name), ["Backlog", "To do", "In progress", "Review", "Done"]);
  bad(await rpc(zed, "project_create", { p_ws: ws, p_name: "Planted" }), /Not a member/);
  bad(await rpc(zed, "project_create", { p_ws: wsZ, p_name: "Spy", p_company: client }));
  // A name without Latin letters still gets a key.
  assert.equal(good(await api(ana, "GET", `projects?id=eq.${await project(ana, "Ремонт")}&select=key`))[0].key, "PRJ");
});

test("another agency reads and changes nothing", async () => {
  const p = await project(ana, "Closed off");
  const t = await add(ana, { project_id: p });
  good(await api(ana, "POST", "task_comments", { workspace_id: ws, task_id: t.id, body: "Hello" }));
  good(await api(ana, "POST", "task_files", { workspace_id: ws, task_id: t.id, name: "a.txt", data: "aGVsbG8=" }));
  for (const x of ["projects", "project_members", "project_states", "tasks", "task_comments", "task_files", "task_events"]) assert.deepEqual(good(await api(zed, "GET", `${x}?select=*`)), [], x);
  for (const x of ["projects", "project_members", "project_states", "tasks", "task_comments", "task_files", "task_events", "task_mail"]) assert.equal((await api({ token: KEY }, "GET", `${x}?select=*`)).ok, false, `${x} signed out`);
  bad(await cell(zed, t.id, "title", "Taken"));
  bad(await cell(zed, p, "name", "Taken", "project"));
  bad(await rpc(zed, "project_states_save", { p_project: p, p_states: [{ name: "a", kind: "todo" }, { name: "b", kind: "done" }] }));
  bad(await api(zed, "POST", "tasks", { workspace_id: wsZ, project_id: p, title: "In" }));
  bad(await api(zed, "POST", "tasks", { workspace_id: ws, project_id: p, title: "In" }));
  bad(await api(zed, "POST", "task_comments", { workspace_id: ws, task_id: t.id, body: "In" }));
  bad(await api(zed, "POST", "task_comments", { workspace_id: wsZ, task_id: t.id, body: "In" }));
  bad(await api(zed, "POST", "task_files", { workspace_id: ws, task_id: t.id, name: "x", data: "aGVsbG8=" }));
  assert.equal(good(await rpc(zed, "delete_records", { p_type: "project", p_ids: [p] })), 0);
  assert.deepEqual(good(await rpc(zed, "project_progress", { p_ws: ws })), []);
});

test("a private project is closed to teammates who aren't in it", async () => {
  const p = await project(max, "Acquisition", { p_private: true });
  const t = await add(max, { project_id: p, title: "Secret" });
  good(await api(max, "POST", "task_comments", { workspace_id: ws, task_id: t.id, body: "Quiet" }));
  good(await api(max, "POST", "task_files", { workspace_id: ws, task_id: t.id, name: "a.txt", data: "aGVsbG8=" }));
  good(await api(max, "POST", "views", { workspace_id: ws, object: "task", name: "Mine", project_id: p }));
  const sees = async (who) => [
    ...(await Promise.all([`projects?id=eq.${p}`, `project_members?project_id=eq.${p}`, `project_states?project_id=eq.${p}`, `tasks?id=eq.${t.id}`, `views?project_id=eq.${p}`].map((x) => api(who, "GET", x)))),
    ...(await Promise.all(["task_comments", "task_files", "task_events"].map((x) => api(who, "GET", `${x}?task_id=eq.${t.id}`)))),
  ].map((r) => good(r).length > 0);
  assert.deepEqual(new Set(await sees(mia)), new Set([false]), "a teammate");
  assert.deepEqual(new Set(await sees(max)), new Set([true]), "its lead");
  assert.deepEqual(new Set(await sees(ana)), new Set([true]), "the owner");
  bad(await cell(mia, t.id, "title", "Taken"));
  bad(await api(mia, "POST", "tasks", { workspace_id: ws, project_id: p, title: "In" }));
  bad(await api(mia, "POST", "project_members", { workspace_id: ws, project_id: p, user_id: mia.id }));
  assert.ok(!good(await rpc(mia, "project_progress", { p_ws: ws })).some((x) => x.project_id === p));
  // Nobody outside it gets a task they can't open, or hears about one.
  bad(await cell(max, t.id, "assignees", [mia.id]), /Add this person to the project first/);
  const said = good(await api(max, "POST", "task_comments?select=mentions", { workspace_id: ws, task_id: t.id, body: "@Mia", mentions: [mia.id, zed.id] }))[0];
  assert.deepEqual(said.mentions, []);
  // Moving a task out of Mia's sight takes her off it.
  const open = await add(mia, { project_id: await project(mia, "Open one"), assignees: [mia.id, max.id] });
  good(await cell(ana, open.id, "project_id", p));
  assert.deepEqual((await task(open.id)).assignees, [max.id]);
  // In, she sees it. Out again, she's off its tasks.
  good(await api(max, "POST", "project_members", { workspace_id: ws, project_id: p, user_id: mia.id }));
  assert.deepEqual(new Set(await sees(mia)), new Set([true]));
  good(await cell(max, t.id, "assignees", [mia.id]));
  good(await api(max, "DELETE", `project_members?project_id=eq.${p}&user_id=eq.${mia.id}`));
  assert.deepEqual((await task(t.id)).assignees, []);
});

test("made private, a project keeps who works in it", async () => {
  const p = await project(max, "Turning private");
  await add(max, { project_id: p, assignees: [mia.id] });
  good(await cell(max, p, "private", true, "project"));
  assert.equal(good(await api(mia, "GET", `projects?id=eq.${p}`)).length, 1);
});

test("only the lead and admins change a project itself", async () => {
  const p = await project(max, "Led by Max");
  bad(await cell(mia, p, "name", "Mine", "project"), /lead and admins/);
  bad(await rpc(mia, "project_states_save", { p_project: p, p_states: [] }), /lead and admins/);
  assert.equal(good(await rpc(mia, "delete_records", { p_type: "project", p_ids: [p] })), 0);
  bad(await api(max, "PATCH", `projects?id=eq.${p}`, { last_number: 50 }));
  good(await cell(max, p, "status", "hold", "project"));
  good(await cell(ana, p, "name", "Renamed", "project"));
  // Working in it is for everyone.
  const t = await add(mia, { project_id: p });
  good(await cell(mia, t.id, "priority", "high"));
});

test("done and the column always agree", async () => {
  const p = await project(ana, "Agree");
  const [, todo, doing, , done] = await states(p);
  const t = await add(ana, { project_id: p });
  assert.equal(t.number, 1);
  assert.equal(t.state_id, todo.id);
  good(await cell(ana, t.id, "state_id", done.id));
  assert.ok((await task(t.id)).done_at);
  good(await cell(ana, t.id, "done_at", null));
  assert.equal((await task(t.id)).project_states.kind, "todo");
  good(await api(ana, "PATCH", `tasks?id=eq.${t.id}`, { done_at: new Date().toISOString() }));
  assert.equal((await task(t.id)).state_id, done.id);
  good(await api(ana, "PATCH", `tasks?id=eq.${t.id}`, { state_id: doing.id, number: 99 }));
  const now = await task(t.id);
  assert.equal(now.done_at, null);
  assert.equal(now.number, 1, "a number is never picked by hand");
});

test("removing or changing a column keeps every task, and done stays right", async () => {
  const p = await project(ana, "Columns");
  const all = await states(p);
  const [backlog, todo, doing, review, done] = all;
  const a = await add(ana, { project_id: p, state_id: review.id });
  const b = await add(ana, { project_id: p, state_id: doing.id });
  const save = (list) => rpc(ana, "project_states_save", { p_project: p, p_states: list });
  bad(await save([backlog, todo]), /done tasks/);
  bad(await save([done]), /2 to 20/);
  bad(await save([{ ...todo, name: "done" }, done]), /own name/);
  good(await save([todo, doing, { name: "Client check", kind: "doing" }, done]));
  assert.equal((await task(a.id)).state_id, doing.id, "to the first of the same kind");
  good(await save([todo, { ...doing, kind: "cancelled", name: "Dropped" }, done]));
  assert.ok((await task(b.id)).done_at, "its column closes tasks now");
  assert.deepEqual((await states(p)).map((s) => s.name), ["To do", "Dropped", "Done"]);
  const [x] = good(await rpc(ana, "project_progress", { p_ws: ws })).filter((r) => r.project_id === p);
  assert.equal(x, undefined, "cancelled tasks don't count");
});

test("a task moves with its subtasks, and gets the next number there", async () => {
  const [p, q] = [await project(ana, "From"), await project(ana, "To")];
  await add(ana, { project_id: q });
  const t = await add(ana, { project_id: p, title: "Whole" });
  const sub = await add(ana, { project_id: p, title: "Part", parent_id: t.id });
  bad(await cell(ana, t.id, "parent_id", sub.id), /inside itself/);
  good(await cell(ana, t.id, "project_id", q));
  const [t2, sub2] = [await task(t.id), await task(sub.id)];
  assert.equal(t2.number, 2);
  assert.deepEqual([sub2.project_id, sub2.parent_id, sub2.number], [q, t.id, 3]);
  // On its own, a subtask goes there and still belongs to its task.
  good(await cell(ana, sub.id, "project_id", p));
  assert.deepEqual([(await task(sub.id)).project_id, (await task(sub.id)).parent_id], [p, t.id]);
});

test("a client's own task goes into a project and back", async () => {
  const p = await project(ana, "For the client", { p_company: client });
  const t = await add(max, { company_id: client, title: "Call them" });
  assert.deepEqual(t.assignees, [max.id], "it's whoever wrote it");
  good(await cell(ana, t.id, "project_id", p));
  assert.equal((await task(t.id)).company_id, null);
  good(await cell(ana, t.id, "project_id", null));
  const back = await task(t.id);
  assert.deepEqual([back.company_id, back.state_id, back.number], [client, null, null]);
});

test("the history says who changed what", async () => {
  const p = await project(ana, "History");
  const t = await add(max, { project_id: p, title: "First" });
  good(await cell(mia, t.id, "title", "Second"));
  good(await cell(mia, t.id, "assignees", [max.id]));
  const rows = good(await api(ana, "GET", `task_events?task_id=eq.${t.id}&select=field,was,now,actor_id&order=id`));
  assert.deepEqual(rows.map((r) => [r.field, r.actor_id]), [["created", max.id], ["title", mia.id], ["assignees", mia.id]]);
  assert.deepEqual([rows[1].was, rows[1].now], ["First", "Second"]);
  bad(await api(mia, "POST", "task_events", { workspace_id: ws, task_id: t.id, field: "title" }));
});

test("comments belong to who wrote them", async () => {
  const t = await add(ana, { project_id: await project(ana, "Talk") });
  const c = good(await api(max, "POST", "task_comments?select=id,author_id,edited_at", { workspace_id: ws, task_id: t.id, body: "Mine" }))[0];
  assert.deepEqual([c.author_id, c.edited_at], [max.id, null]);
  assert.deepEqual(good(await api(mia, "PATCH", `task_comments?id=eq.${c.id}`, { body: "Changed" })), []);
  assert.deepEqual(good(await api(mia, "DELETE", `task_comments?id=eq.${c.id}`)), []);
  assert.ok(good(await api(max, "PATCH", `task_comments?id=eq.${c.id}&select=edited_at`, { body: "Better" }))[0].edited_at);
  assert.equal(good(await api(ana, "DELETE", `task_comments?id=eq.${c.id}`)).length, 1);
});

test("values are checked", async () => {
  const p = await project(ana, "Checks");
  const t = await add(ana, { project_id: p });
  bad(await cell(ana, t.id, "assignees", [zed.id]), /on your team/);
  bad(await cell(ana, t.id, "title", " "));
  bad(await cell(ana, t.id, "priority", "asap"));
  bad(await cell(ana, t.id, "number", 4), /Unknown field/);
  bad(await api(ana, "PATCH", `tasks?id=eq.${t.id}`, { start_on: "2027-02-02", due_at: "2027-02-01" }));
  bad(await rpc(ana, "record_new", { p_ws: ws, p_type: "task", p_values: { name: "As a deal" } }), /Unknown record type/);
  good(await cell(ana, t.id, "labels", [" Design ", "Design", ""]));
  assert.deepEqual((await task(t.id)).labels, ["Design"]);
  good(await cell(ana, t.id, "description", null));
  assert.equal((await task(t.id)).description, "");
  // Many at once, with what each one had, for Undo.
  const old = good(await rpc(ana, "bulk_update", { p_type: "task", p_ids: [t.id], p_key: "assignees", p_value: [mia.id] }));
  assert.deepEqual(old, [{ id: t.id, old_value: [] }]);
});

test("task emails: grouped, only to others, and off when switched off", async () => {
  good(await api(admin, "PATCH", "mail_power?is_on=eq.false", { is_on: true }));
  const p = await project(ana, "Emails");
  const mails = async (who) => good(await api(admin, "GET", `emails?to_email=eq.${encodeURIComponent(who.email)}&kind=in.(team_task,team_mention)&select=kind,data&order=created_at`)).filter((x) => x.data.project === "Emails");
  await add(ana, { project_id: p, title: "One", assignees: [max.id, ana.id] });
  await add(ana, { project_id: p, title: "Two", assignees: [max.id] });
  const [m, ...more] = await mails(max);
  assert.deepEqual([m.kind, m.data.count, m.data.tasks.map((t) => t.title), more.length], ["team_task", 2, ["One", "Two"], 0]);
  assert.deepEqual(await mails(ana), [], "nobody is told what they did");
  good(await api(mia, "POST", "task_mail", { workspace_id: ws, assigned: false }));
  const t = await add(ana, { project_id: p, title: "Three", assignees: [mia.id] });
  assert.deepEqual(await mails(mia), []);
  good(await api(ana, "POST", "task_comments", { workspace_id: ws, task_id: t.id, body: "@Mia look", mentions: [mia.id] }));
  assert.deepEqual((await mails(mia)).map((x) => [x.kind, x.data.text]), [["team_mention", "@Mia look"]]);
  assert.deepEqual(good(await api(max, "GET", "task_mail?select=user_id")), [], "someone else's switches");
});

test("deleting a client keeps its projects", async () => {
  const c = good(await rpc(ana, "record_new", { p_ws: ws, p_type: "company", p_values: { name: "Leaving" } })).id;
  const p = await project(max, "Still here", { p_company: c });
  const t = await add(max, { project_id: p });
  assert.equal(good(await rpc(mia, "delete_records", { p_type: "company", p_ids: [c] })), 1);
  assert.equal((await task(t.id)).project_id, p);
  assert.equal(good(await api(ana, "GET", `projects?id=eq.${p}&select=company_id`))[0].company_id, null);
});

test("a project is deleted with everything in it", async () => {
  const p = await project(ana, "Short");
  const t = await add(ana, { project_id: p });
  await add(ana, { project_id: p, parent_id: t.id });
  assert.equal(good(await rpc(ana, "delete_records", { p_type: "project", p_ids: [p] })), 1);
  assert.equal(await task(t.id), undefined);
});

test("impossible dates and estimates say what's wrong", async () => {
  const p = await project(ana, "Limits");
  const t = await add(ana, { project_id: p, start_on: "2027-02-10" });
  bad(await cell(ana, t.id, "due_at", "2027-02-01"), /^The due date is before the start date$/);
  for (const n of [0, -1, 0.001, 1e6]) bad(await cell(ana, t.id, "estimate", n), /^An estimate is between/);
  good(await cell(ana, t.id, "estimate", 1.255));
  assert.equal((await task(t.id)).estimate, 1.26);
  good(await cell(ana, p, "start_on", "2027-02-10", "project"));
  bad(await cell(ana, p, "due_on", "2027-02-01", "project"), /^The due date is before the start date$/);
});

test("a column someone else added isn't removed by an older list", async () => {
  const p = await project(ana, "Two people");
  const seen = await states(p);
  good(await rpc(ana, "project_states_save", { p_project: p, p_states: [...seen, { name: "QA", kind: "doing" }], p_was: seen.map((s) => s.id) }));
  bad(await rpc(ana, "project_states_save", { p_project: p, p_states: seen, p_was: seen.map((s) => s.id) }), /Someone added a column/);
  assert.equal((await states(p)).length, 6);
});

test("whoever can't open a private project any more comes off its tasks", async () => {
  const ivy = await person("ivy");
  await join(ivy, "admin");
  const p = await project(ana, "Quiet", { p_private: true });
  good(await cell(ana, p, "lead_id", max.id, "project"));
  good(await api(ana, "DELETE", `project_members?project_id=eq.${p}&user_id=eq.${max.id}`));
  const t = await add(ana, { project_id: p, assignees: [max.id, ivy.id, ana.id] });
  good(await cell(ana, p, "lead_id", ana.id, "project"));
  assert.deepEqual((await task(t.id)).assignees, [ivy.id, ana.id], "the lead before");
  good(await api(admin, "PATCH", `workspace_members?workspace_id=eq.${ws}&user_id=eq.${ivy.id}`, { role: "member" }));
  assert.deepEqual((await task(t.id)).assignees, [ana.id], "an admin who became a member");
});

test("tasks pasted together keep their order", async () => {
  const p = await project(ana, "Pasted");
  const titles = Array.from({ length: 12 }, (_, i) => `Step ${i + 1}`);
  good(await api(ana, "POST", "tasks", titles.map((title) => ({ workspace_id: ws, project_id: p, title }))));
  assert.deepEqual(good(await api(ana, "GET", `tasks?project_id=eq.${p}&select=title&order=number`)).map((t) => t.title), titles);
});

test("the client's billing fields still save", async () => {
  for (const [key, value] of [["bill_name", "Northwind LLC"], ["bill_address", "1 Main St"], ["bill_tax", "US-1"]]) good(await cell(ana, client, key, value, "company"));
});

const closed = async (ids) => good(await api(ana, "GET", `tasks?id=in.(${ids})&select=id,done_at,archived_at&order=number`)).map((t) => [t.done_at, t.archived_at]);
test("a column's type changed by mistake and back again gives its tasks their finish dates and archive back", async () => {
  const p = await project(ana, "Type and back"), all = await states(p), done = all.find((s) => s.kind === "done"), todo = all.find((s) => s.kind === "todo");
  const save = (kind) => rpc(ana, "project_states_save", { p_project: p, p_states: [...all.filter((s) => s.id !== done.id), { ...done, kind }, { ...(extra ?? { name: "Shipped" }), kind: "done" }] });
  let extra = null;
  good(await save("done"));
  extra = (await states(p)).find((s) => s.name === "Shipped");
  const ids = [];
  for (const title of ["Old", "Archived", "Moved since"]) ids.push((await add(ana, { project_id: p, title, state_id: done.id })).id);
  const long = "2026-01-05T10:00:00+00:00", away = "2026-02-05T10:00:00+00:00";
  good(await api(admin, "PATCH", `tasks?id=in.(${ids})&select=id`, { done_at: long }));
  good(await rpc(ana, "task_archive", { p_ids: [ids[1]], p_on: true }));
  const kept = (await closed(ids))[1][1];
  assert.ok(kept);
  good(await save("doing"));
  assert.deepEqual(await closed(ids), [[null, null], [null, null], [null, null]]);
  good(await cell(ana, ids[2], "state_id", todo.id));
  good(await cell(ana, ids[2], "state_id", done.id));
  const fresh = (await add(ana, { project_id: p, title: "New", state_id: done.id })).id;
  good(await save("done"));
  const now = await closed([...ids, fresh]);
  assert.deepEqual(now.slice(0, 2), [[long, null], [long, kept]]);
  for (const [at] of now.slice(2)) assert.ok(at > away, "what moved or came since is finished now");
  for (const who of [ana, max]) assert.equal((await api(who, "GET", "task_closings?select=task_id")).ok, false, "nobody reads it");
});

test("cancelled and then done is finished when it's done", async () => {
  const p = await project(ana, "Picked up again"), all = await states(p), of = (kind) => all.find((s) => s.kind === kind) ?? all.at(-1);
  let list = all;
  if (!all.some((s) => s.kind === "cancelled")) { good(await rpc(ana, "project_states_save", { p_project: p, p_states: [...all, { name: "Dropped", kind: "cancelled" }] })); list = await states(p); }
  const dropped = list.find((s) => s.kind === "cancelled"), done = of("done"), long = "2026-01-05T10:00:00+00:00";
  const [a, b] = [await add(ana, { project_id: p, state_id: dropped.id }), await add(ana, { project_id: p, state_id: dropped.id })];
  good(await api(admin, "PATCH", `tasks?project_id=eq.${p}&select=id`, { done_at: long }));
  good(await cell(ana, a.id, "state_id", done.id));
  assert.ok((await task(a.id)).done_at > "2026-06", "finished today");
  // Only its column went: nobody finished anything.
  good(await rpc(ana, "project_states_save", { p_project: p, p_states: list.filter((s) => s.id !== dropped.id) }));
  const t = await task(b.id);
  assert.deepEqual([t.project_states.kind, t.done_at], ["done", long]);
});

const placed = async (p) => good(await api(ana, "GET", `tasks?project_id=eq.${p}&board_position=not.is.null&select=title,board_position&order=board_position`)).map((t) => t.title).join("");
const drop = (who, id, above, below, over = [], more = {}) => rpc(who, "board_place", { p_ws: ws, p_object: "task", p_id: id, p_above: above, p_below: below, p_over: over, ...more });
test("two people sorting one column both get what they did", async () => {
  const p = await project(ana, "Sorted"), t = {};
  for (const title of ["A", "B", "C", "D", "E"]) t[title] = (await add(ana, { project_id: p, title })).id;
  // Both opened the board before anyone dragged: ABCDE. Ana puts E on top, Max puts B last, from what he still sees.
  good(await drop(ana, t.E, null, t.A));
  const back = good(await drop(max, t.B, t.E, null, [t.A, t.C, t.D, t.E]));
  assert.equal(await placed(p), "EACDB");
  assert.deepEqual(back.map((c) => c.id).sort(), Object.values(t).sort(), "the places he now has to show");
  good(await drop(ana, t.D, t.E, t.A));
  assert.equal(await placed(p), "EDACB");
  // The card above is gone by now, so the one below says where.
  good(await drop(ana, t.B, crypto.randomUUID(), t.A));
  assert.equal(await placed(p), "EDBAC");
  // No room between two: everything is numbered again, and nothing changes order.
  good(await api(ana, "PATCH", `tasks?id=eq.${t.D}&select=id`, { board_position: 5 }));
  good(await api(ana, "PATCH", `tasks?id=eq.${t.B}&select=id`, { board_position: 5 }));
  assert.equal(good(await drop(ana, t.C, t.D, t.B)).length, 5);
  assert.match(await placed(p), /DCB/);
  const no = await drop(zed, t.A, null, t.B);
  assert.equal(no.ok, false, "another agency moves nothing");
});

test("many cards dropped at the same moment all land where they were put", async () => {
  const p = await project(ana, "Crowd"), t = [];
  for (let i = 0; i < 12; i++) t.push((await add(ana, { project_id: p, title: String.fromCharCode(65 + i) })).id);
  // A to L, none with a place. Everyone drops another card right under A, and right above L, at once.
  const over = (n) => t.slice(0, n);
  const jobs = [1, 2, 3, 4, 5].map((i) => drop([ana, max, mia][i % 3], t[i], t[0], t[i === 1 ? 2 : 1], [t[0]])).concat([6, 7, 8, 9].map((i) => drop([ana, max, mia][i % 3], t[i], t[10], t[11], over(11).filter((x) => x !== t[i]))));
  (await Promise.all(jobs)).forEach(good);
  const rows = good(await api(ana, "GET", `tasks?project_id=eq.${p}&select=title,board_position&order=board_position.asc.nullslast`));
  const at = rows.filter((r) => r.board_position !== null).map((r) => r.title).join("");
  assert.equal(new Set(rows.map((r) => r.board_position)).size, rows.length, "every place is taken once");
  assert.equal(at[0], "A");
  assert.equal(rows.at(-1).title, "L");
  assert.deepEqual([...at].slice(-5).filter((x) => "GHIJ".includes(x)).length, 4, at);
});

test("someone who leaves is off every task, and an agency can be deleted", async () => {
  const lee = await person("lee");
  await join(lee);
  const p = await project(lee, "Led by Lee", { p_private: true });
  const t = await add(lee, { project_id: p, assignees: [lee.id] });
  good(await rpc(ana, "member_remove", { p_ws: ws, p_user: lee.id }));
  assert.deepEqual((await task(t.id)).assignees, []);
  assert.equal(good(await api(ana, "GET", `projects?id=eq.${p}&select=lead_id`))[0].lead_id, null);
  assert.deepEqual(good(await api(lee, "GET", "projects?select=id")), []);
  good(await api(admin, "DELETE", `workspaces?id=eq.${ws}`));
  assert.deepEqual(good(await api(admin, "GET", `tasks?workspace_id=eq.${ws}`)), []);
});
