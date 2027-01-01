// Types, fields, allowed moves, approvals, automations and a project's Slack channel.
// Run with: npm run test:rules
import assert from "node:assert/strict";
import { test } from "node:test";
import { admin, ana, api, ben, client, person, rpc, ws } from "./kit.mjs";

const good = (r) => (assert.ok(r.ok, JSON.stringify(r.data)), r.data);
const bad = (r, why) => { assert.equal(r.ok, false, JSON.stringify(r.data)); if (why) assert.match(r.data?.message ?? "", why); };
const get = async (who, path) => good(await api(who, "GET", path));
const set = (type, id, key, value, who = ana) => rpc(who, "update_record", { p_type: type, p_id: id, p_key: key, p_value: value });
const join = async (name, role = "member") => {
  const p = await person(name);
  good(await rpc(p, "invite_accept", { p_token: good(await rpc(ana, "invite_create", { p_ws: ws, p_email: p.email, p_role: role })) }));
  return p;
};
// max leads the projects here and isn't an admin. joe is a teammate.
const max = await join("max"), joe = await join("joe");
const project = async (name, parts = ["types", "flow", "rules"], more = {}) => {
  const id = good(await rpc(max, "project_create", { p_ws: ws, p_name: name, ...more }));
  good(await set("project", id, "parts", parts, max));
  const states = Object.fromEntries((await get(max, `project_states?project_id=eq.${id}&select=id,name,kind`)).map((s) => [s.kind, s.id]));
  const types = Object.fromEntries((await get(max, `task_types?project_id=eq.${id}&select=id,name`)).map((t) => [t.name, t.id]));
  return { id, ...states, types };
};
const add = (p, title, more = {}, who = max) => api(who, "POST", "tasks?select=*", { workspace_id: ws, project_id: p.id, title, ...more });
const made = async (...a) => good(await add(...a))[0];
const task = async (id) => (await get(admin, `tasks?id=eq.${id}&select=*`))[0];
const field = async (p, name, kind, more = {}, who = max) => good(await api(who, "POST", "task_fields?select=*", { workspace_id: ws, project_id: p.id, name, kind, ...more }))[0];
const rule = async (p, trigger, actions, more = {}, who = max) => good(await api(who, "POST", "task_rules?select=*", { workspace_id: ws, project_id: p.id, name: "Rule", trigger, actions, ...more }))[0];
const runs = (r) => get(max, `rule_runs?rule_id=eq.${r.id}&select=task_id,problem&order=id`);
const flow = (state, d, who = max) => rpc(who, "state_rules_save", { p_state: state, d });
const move = (id, state, who = max) => set("task", id, "state_id", state, who);
const events = (id, f) => get(max, `task_events?task_id=eq.${id}${f ? `&field=eq.${f}` : ""}&select=field,was,now,actor_id,by_rule&order=id`);

test("a project without the parts works as before", async () => {
  const p = await project("Plain", []);
  assert.deepEqual(p.types, {});
  const t = await made(p, "One");
  assert.equal(t.type_id, null);
  assert.deepEqual(t.fields, {});
  good(await move(t.id, p.done));
});

test("types: the usual one is given, levels decide what goes inside what, and a deleted one hands over its tasks", async () => {
  const p = await project("Types");
  assert.deepEqual(Object.keys(p.types).sort(), ["Epic", "Task"]);
  const t = await made(p, "Task"), e = await made(p, "Epic", { type_id: p.types.Epic });
  assert.equal(t.type_id, p.types.Task);
  good(await set("task", t.id, "parent_id", e.id, max));
  bad(await set("task", e.id, "parent_id", (await made(p, "Other")).id, max), /can't be inside/);
  bad(await set("task", e.id, "type_id", p.types.Task, joe).then(async (r) => (r.ok ? set("task", t.id, "type_id", p.types.Epic, max) : r)), /can't be inside/);
  const s = await made(p, "Sub", { parent_id: t.id });
  assert.equal(s.parent_id, t.id, "tasks still go inside tasks");
  bad(await api(joe, "POST", "task_types", { workspace_id: ws, project_id: p.id, name: "Bug" }));
  const bug = good(await api(max, "POST", "task_types?select=*", { workspace_id: ws, project_id: p.id, name: " Bug ", color: "red" }))[0];
  assert.equal(bug.name, "Bug");
  bad(await api(max, "POST", "task_types", { workspace_id: ws, project_id: p.id, name: "bug" }), /already used/);
  const b = await made(p, "Broken", { type_id: bug.id });
  const only = await field(p, "Browser", "text", { type_ids: [bug.id] });
  bad(await api(max, "DELETE", `task_types?id=eq.${p.types.Task}`), /Pick another one/);
  good(await rpc(max, "type_default", { p_type: p.types.Epic }));
  bad(await rpc(joe, "type_default", { p_type: p.types.Task }), /lead and admins/);
  good(await rpc(max, "type_default", { p_type: p.types.Task }));
  good(await api(max, "DELETE", `task_types?id=eq.${bug.id}`));
  assert.equal((await task(b.id)).type_id, p.types.Task);
  assert.deepEqual((await get(max, `task_fields?id=eq.${only.id}&select=type_ids,is_off`))[0], { type_ids: [], is_off: true }, "its own field doesn't turn up on every task");
  const other = await project("Types 2");
  assert.equal((await made(other, "x", { type_id: p.types.Epic })).type_id, other.types.Task, "another project's type isn't taken");
});

test("fields: every kind is checked, and what isn't in the project is left out", async () => {
  const p = await project("Fields");
  const o = [{ name: "Red", color: "red" }, { name: "Blue" }];
  const f = {};
  for (const [name, kind, more] of [["Note", "text"], ["Budget", "number"], ["Color", "choice", { options: o }], ["Tags", "choices", { options: o }], ["Paid", "yes"], ["Launch", "date"], ["Owner", "people"], ["Link", "link"], ["Stars", "rating"], ["Risk", "slider"], ["Sum", "formula", { formula: "1 + 1" }]]) f[name] = await field(p, name, kind, more);
  bad(await api(joe, "POST", "task_fields", { workspace_id: ws, project_id: p.id, name: "x", kind: "text" }));
  bad(await api(max, "POST", "task_fields", { workspace_id: ws, project_id: p.id, name: "x", kind: "choice", options: [] }), /1 to 100 choices/);
  bad(await api(max, "POST", "task_fields", { workspace_id: ws, project_id: p.id, name: "a{b}", kind: "text" }), /can't have/);
  bad(await api(max, "PATCH", `task_fields?id=eq.${f.Note.id}`, { kind: "number" }));
  const red = f.Color.options[0].id, blue = f.Color.options[1].id, t1 = f.Tags.options[0].id;
  const t = await made(p, "All", { fields: { [f.Note.id]: " hi ", [f.Budget.id]: "12.5", [f.Color.id]: red, [f.Tags.id]: [t1, "nope"], [f.Paid.id]: true, [f.Launch.id]: "2030-02-03", [f.Owner.id]: [joe.id, joe.id], [f.Link.id]: "example.com/a", [f.Stars.id]: 4, [f.Risk.id]: 0, [f.Sum.id]: 9, nonsense: 1 } });
  assert.deepEqual(t.fields, { [f.Note.id]: "hi", [f.Budget.id]: 12.5, [f.Color.id]: red, [f.Tags.id]: [t1], [f.Paid.id]: true, [f.Launch.id]: "2030-02-03", [f.Owner.id]: [joe.id], [f.Link.id]: "https://example.com/a", [f.Stars.id]: 4, [f.Risk.id]: 0 });
  for (const [name, v, why] of [["Budget", "lots", /needs a number/], ["Budget", "NaN", /needs a number/], ["Color", "gone", /is gone/], ["Launch", "2030-02-31", /needs a date/], ["Link", "javascript:alert(1)", /needs a web address/], ["Stars", 6, /goes from 1 to 5/], ["Risk", 11, /goes from 0 to 10/], ["Owner", [ben.id], /Add this person/]]) bad(await set("task", t.id, f[name].id, v, joe), why);
  good(await set("task", t.id, f.Color.id, blue, joe));
  good(await set("task", t.id, f.Note.id, null, joe));
  const now = await task(t.id);
  assert.equal(now.fields[f.Color.id], blue);
  assert.ok(!(f.Note.id in now.fields));
  const said = await events(t.id, "field");
  assert.deepEqual(said.map((e) => [e.was?.value ?? null, e.now?.value ?? null]), [["Red", "Blue"], ["hi", null]]);
  // A choice that's taken off goes from the tasks, and so does a whole field.
  good(await api(max, "PATCH", `task_fields?id=eq.${f.Color.id}`, { options: [f.Color.options[0]] }));
  assert.ok(!(f.Color.id in (await task(t.id)).fields));
  good(await api(max, "DELETE", `task_fields?id=eq.${f.Tags.id}`));
  assert.ok(!(f.Tags.id in (await task(t.id)).fields));
  bad(await set("task", t.id, crypto.randomUUID(), "x", joe), /Unknown field/);
});

test("a required field is asked when someone adds a task, and only then", async () => {
  const p = await project("Required");
  const f = await field(p, "Budget", "number", { required: true });
  bad(await add(p, "x"), /Budget is required/);
  const t = await made(p, "x", { fields: { [f.id]: 5 } });
  bad(await set("task", t.id, f.id, null, max), /can't be empty/);
  const copy = good(await rpc(max, "task_copy", { p_task: t.id }));
  assert.equal((await task(copy)).fields[f.id], 5);
  good(await set("project", p.id, "parts", ["types", "requests"], max));
  const r = good(await rpc(max, "request_add", { p_project: p.id, d: { title: "From a client", once: crypto.randomUUID() } }));
  good(await rpc(max, "request_answer", { p_id: r, p_state: "accepted", d: {} }));
  bad(await api(max, "POST", "task_fields", { workspace_id: ws, project_id: p.id, name: "y", kind: "yes", required: true }));
});

test("moving to another project keeps what has the same name there, and says what's lost", async () => {
  const a = await project("From"), b = await project("To");
  const opt = [{ name: "Red" }, { name: "Blue" }];
  const [fa, la, fb] = [await field(a, "Color", "choice", { options: opt }), await field(a, "Lost", "text"), await field(b, "color", "choice", { options: [{ name: "blue" }] })];
  const t = await made(a, "Goes", { type_id: a.types.Epic, fields: { [fa.id]: fa.options[1].id, [la.id]: "secret plan" } });
  good(await set("task", t.id, "project_id", b.id, max));
  const now = await task(t.id);
  assert.equal(now.type_id, b.types.Epic);
  assert.deepEqual(now.fields, { [fb.id]: fb.options[0].id });
  assert.deepEqual((await events(t.id, "field")).map((e) => e.was), [{ kind: "text", name: "Lost", value: "secret plan" }]);
});

test("a column says where its tasks go, who may move them, and whether they start there", async () => {
  const p = await project("Flow");
  bad(await flow(p.todo, { moves: [{ to: p.doing, by: [] }] }, joe), /lead and admins/);
  good(await flow(p.todo, { moves: [{ to: p.doing, by: [joe.id] }, { to: p.doing, by: [] }, { to: crypto.randomUUID() }] }));
  assert.deepEqual((await get(max, `project_states?id=eq.${p.todo}&select=moves`))[0].moves, [{ to: p.doing, by: [joe.id] }]);
  const eve = await join("eve"), t = await made(p, "Moves");
  bad(await move(t.id, p.done, joe), /can't go from To do to Done/);
  bad(await set("task", t.id, "done_at", new Date().toISOString(), joe), /can't go from/);
  bad(await rpc(joe, "bulk_update", { p_type: "task", p_ids: [t.id], p_key: "state_id", p_value: p.done }), /can't go from/);
  bad(await move(t.id, p.doing, eve), /You can't move tasks/);
  good(await move(t.id, p.doing, joe));
  good(await move(t.id, p.todo, eve));
  good(await move(t.id, p.doing, max));
  bad(await flow(p.todo, { moves: [{ to: p.doing, by: [crypto.randomUUID()] }] }), /Add this person/);
  // Not a place to start.
  good(await flow(p.todo, { no_new: true }));
  bad(await add(p, "x", { state_id: p.todo }), /can't start in/);
  assert.equal((await made(p, "x")).state_id, p.backlog);
  good(await flow(p.backlog, { no_new: true }));
  for (const s of await get(max, `project_states?project_id=eq.${p.id}&kind=eq.doing&id=neq.${p.doing}&select=id`)) good(await flow(s.id, { no_new: true }));
  bad(await flow(p.doing, { no_new: true }), /Keep a column/);
  // With the part off nothing of it counts.
  good(await set("project", p.id, "parts", [], max));
  good(await add(p, "x", { state_id: p.todo }));
});

test("an approval column lets a task go only with an answer from its approvers", async () => {
  const p = await project("Approve"), q = await project("Elsewhere");
  bad(await flow(p.doing, { yes_to: p.done }), /each answer/);
  good(await flow(p.doing, { yes_to: p.done, no_to: p.todo, approvers: [joe.id] }));
  const eve = await join("eva"), t = await made(p, "Wait");
  good(await move(t.id, p.doing, eve));
  assert.equal((await get(joe, `notices?task_id=eq.${t.id}&kind=eq.approval&select=data`)).length, 1);
  for (const who of [eve, joe, max, ana]) bad(await move(t.id, p.done, who), /wait for an approval/);
  bad(await set("task", t.id, "done_at", new Date().toISOString(), eve), /wait for an approval/);
  bad(await set("task", t.id, "project_id", q.id, eve), /wait for an approval/);
  bad(await rpc(eve, "task_decide", { p_task: t.id, p_yes: true }), /Only its approvers/);
  bad(await rpc(ben, "task_decide", { p_task: t.id, p_yes: true }), /not found/);
  good(await rpc(joe, "task_decide", { p_task: t.id, p_yes: false, p_note: "The logo is old" }));
  assert.equal((await task(t.id)).state_id, p.todo);
  assert.equal((await get(max, `task_comments?task_id=eq.${t.id}&select=body`))[0].body, "The logo is old");
  bad(await rpc(joe, "task_decide", { p_task: t.id, p_yes: true }), /isn't waiting/);
  good(await move(t.id, p.doing, eve));
  good(await rpc(max, "task_decide", { p_task: t.id, p_yes: true }));
  assert.ok((await task(t.id)).done_at);
  assert.deepEqual((await events(t.id, "decision")).map((e) => e.now), [false, true]);
  // A column that an answer leads to can't be deleted, or the approval would be gone with it. Deleting the approval column itself still works.
  await made(p, "Still there", { state_id: p.doing });
  const all = (await get(max, `project_states?project_id=eq.${p.id}&select=id,name,kind&order=position`));
  good(await rpc(max, "project_states_save", { p_project: p.id, p_states: all.filter((s) => s.id !== p.doing), p_was: all.map((s) => s.id) }));
  const two = await project("Approve 2");
  good(await flow(two.doing, { yes_to: two.done, no_to: two.todo }));
  const cols = (await get(max, `project_states?project_id=eq.${two.id}&select=id,name,kind&order=position`));
  const without = (id) => rpc(max, "project_states_save", { p_project: two.id, p_states: cols.filter((s) => s.id !== id), p_was: cols.map((s) => s.id) });
  bad(await without(two.todo), /go to To do\. Change that/);
  good(await flow(two.doing, {}));
  good(await flow(two.doing, { moves: [{ to: two.todo }] }));
  bad(await without(two.todo), /go to To do/);
  good(await flow(two.doing, {}));
  good(await without(two.todo));
});

test("an automation runs once for a change, under its own name, and never sets off another", async () => {
  const p = await project("Auto");
  const r = await rule(p, "state", [{ do: "assign", people: [joe.id] }, { do: "priority", to: "high" }, { do: "labels", labels: ["Ready"] }, { do: "due", in: 3 }, { do: "comment", text: "{code} is in {status}" }], { name: "Start work", conditions: [{ field: "state", values: [p.doing] }] });
  const loop = await rule(p, "changed", [{ do: "state", to: p.todo }], { name: "Loop", conditions: [{ field: "assignee", values: [joe.id] }] });
  const t = await made(p, "Go");
  assert.equal((await runs(loop)).length, 0);
  good(await move(t.id, p.doing, max));
  const now = await task(t.id);
  assert.deepEqual([now.assignees, now.priority, now.labels], [[joe.id], "high", ["Ready"]]);
  assert.ok(now.due_at);
  assert.equal(now.state_id, p.todo, "the second one ran after it, for the same change");
  assert.deepEqual([(await runs(r)).length, (await runs(loop)).length], [1, 1]);
  const said = (await events(t.id)).filter((e) => e.by_rule);
  assert.ok(said.length >= 4);
  assert.ok(said.every((e) => e.actor_id === null && ["Start work", "Loop"].includes(e.by_rule)));
  const [c] = await get(max, `task_comments?task_id=eq.${t.id}&select=body,author_id,by_rule`);
  assert.match(c.body, /^AUTO?-1 is in /);
  assert.deepEqual([c.author_id, c.by_rule], [null, "Start work"]);
  const told = await get(admin, `notices?task_id=eq.${t.id}&select=kind,actor_id,data`);
  assert.ok(told.some((n) => n.data.rule === "Start work"), "a notice names the automation");
  assert.ok(told.every((n) => !n.data.rule || (n.actor_id === null && n.data.by == null)));
  assert.equal((await get(joe, `notices?task_id=eq.${t.id}&kind=eq.assigned&select=id`)).length, 1);
});

test("conditions: any or all, none of, nothing in it, and a project's own fields", async () => {
  const p = await project("When"), f = await field(p, "Size", "choice", { options: [{ name: "Big" }, { name: "Small" }] });
  const big = f.options[0].id;
  const all = await rule(p, "created", [{ do: "labels", labels: ["all"] }], { conditions: [{ field: "priority", values: ["high", "urgent"] }, { field: f.id, values: [big] }] });
  const any = await rule(p, "created", [{ do: "labels", labels: ["any"] }], { any_of: true, conditions: [{ field: "priority", values: ["high"] }, { field: f.id, values: [big] }] });
  const none = await rule(p, "created", [{ do: "labels", labels: ["none"] }], { conditions: [{ field: "assignee", values: [""] }, { field: "type", not: true, values: [p.types.Epic] }] });
  const labels = async (more) => (await task((await made(p, "x", more)).id)).labels.sort();
  assert.deepEqual(await labels({ priority: "high", fields: { [f.id]: big } }), ["all", "any", "none"]);
  assert.deepEqual(await labels({ priority: "high", assignees: [max.id] }), ["any"]);
  assert.deepEqual(await labels({ type_id: p.types.Epic }), []);
  assert.deepEqual([(await runs(all)).length, (await runs(any)).length, (await runs(none)).length], [1, 2, 1]);
});

test("a broken automation says so, and the change and the others go on", async () => {
  const p = await project("Broken"), gone = good(await api(max, "POST", "task_types?select=id", { workspace_id: ws, project_id: p.id, name: "Gone" }))[0].id;
  const r = await rule(p, "created", [{ do: "priority", to: "high" }, { do: "type", to: gone }]);
  const fine = await rule(p, "created", [{ do: "labels", labels: ["fine"] }]);
  good(await api(max, "DELETE", `task_types?id=eq.${gone}`));
  const t = await task((await made(p, "x")).id);
  assert.deepEqual([t.priority, t.labels], ["none", ["fine"]], "nothing of the broken one is done");
  assert.match((await runs(r))[0].problem, /type was deleted/);
  assert.equal((await runs(fine))[0].problem, null);
  good(await api(max, "PATCH", `task_rules?id=eq.${r.id}`, { is_on: false }));
  await made(p, "y");
  assert.equal((await runs(r)).length, 1);
  good(await set("project", p.id, "parts", [], max));
  await made(p, "z");
  assert.equal((await runs(fine)).length, 2);
});

test("only the lead and admins make automations, and only admins send tasks to another app", async () => {
  const p = await project("Who");
  const body = { workspace_id: ws, project_id: p.id, name: "x", trigger: "created", actions: [{ do: "archive" }] };
  bad(await api(joe, "POST", "task_rules", body));
  assert.deepEqual(await get(ben, `task_rules?project_id=eq.${p.id}`), []);
  bad(await api(max, "POST", "task_rules", { ...body, actions: [] }), /Pick what/);
  bad(await api(max, "POST", "task_rules", { ...body, actions: [{ do: "explode" }] }), /Pick what/);
  bad(await api(max, "POST", "task_rules", { ...body, actions: [{ do: "state" }] }), /still empty/);
  bad(await api(max, "POST", "task_rules", { ...body, conditions: [{ field: "password", values: ["x"] }] }), /Condition/);
  const [h] = good(await api(admin, "POST", "hooks?select=id", { workspace_id: ws, kind: "web", url: "https://hooks.test/x", secret: "whsec_dGVzdA==", types: ["client.added"], created_by: ana.id }));
  bad(await api(max, "POST", "task_rules", { ...body, actions: [{ do: "webhook", hook: h.id }] }), /Only owners and admins/);
  const r = await rule(p, "created", [{ do: "webhook", hook: h.id }], {}, ana);
  good(await api(max, "PATCH", `task_rules?id=eq.${r.id}`, { name: "Renamed by the lead" }));
  const t = await made(p, "Tell them");
  const sent = await get(admin, `deliveries?hook_id=eq.${h.id}&select=events(type,data)`);
  assert.equal(sent.length, 1);
  assert.equal(sent[0].events.data.task.title, "Tell them");
  assert.equal(sent[0].events.data.automation.name, "Renamed by the lead");
  good(await api(admin, "PATCH", `hooks?id=eq.${h.id}`, { active: false }));
  await made(p, "Again");
  assert.match((await runs(r))[1].problem, /turned off/);
  assert.ok(t);
});

test("due dates and old tasks are looked after by the server's own job", async () => {
  const p = await project("Dates"), day = (n) => new Date(Date.now() + n * 864e5).toISOString();
  const r = await rule(p, "due", [{ do: "priority", to: "urgent" }], { days: 2 });
  const t = await made(p, "Soon", { due_at: day(10).slice(0, 10) });
  const tick = async (n) => good(await rpc(admin, "rules_tick", { p_now: day(n).slice(0, 10) + "T20:00:00Z" }));
  await tick(7);
  assert.equal((await runs(r)).length, 0);
  await tick(8); await tick(8); await tick(9);
  assert.equal((await runs(r)).length, 1);
  assert.equal((await task(t.id)).priority, "urgent");
  // Closed for longer than three months goes to the archive, and what nobody touched is closed.
  const old = await made(p, "Old"), open = await made(p, "Open"), parent = await made(p, "Parent");
  await made(p, "Child", { parent_id: parent.id, due_at: day(400).slice(0, 10) });
  good(await move(old.id, p.done));
  good(await api(max, "PATCH", `projects?id=eq.${p.id}`, { archive_after: 3 }));
  await tick(80);
  assert.equal((await task(old.id)).archived_at, null);
  await tick(100);
  assert.ok((await task(old.id)).archived_at);
  assert.equal((await events(old.id, "archived"))[0].by_rule, "Old tasks");
  assert.equal((await task(open.id)).done_at, null);
  good(await api(max, "PATCH", `projects?id=eq.${p.id}`, { archive_after: null, close_after: 3 }));
  await tick(100);
  assert.equal((await task(open.id)).state_id, p.done);
  assert.equal((await task(parent.id)).done_at, null, "its subtask is still open");
  bad(await api(joe, "PATCH", `projects?id=eq.${p.id}`, { archive_after: 1 }), /lead and admins/);
});

test("a copy of a project and a template bring types, fields, moves and automations with the new ids", async () => {
  const p = await project("Original"), num = await field(p, "Hours", "number"), pick = await field(p, "Kind", "choice", { options: [{ name: "A" }] });
  await field(p, "Double", "formula", { formula: `{${num.id}} * 2`, type_ids: [p.types.Epic] });
  good(await flow(p.todo, { moves: [{ to: p.doing, by: [joe.id] }] }));
  good(await flow(p.doing, { yes_to: p.done, no_to: p.todo, approvers: [joe.id] }));
  await rule(p, "state", [{ do: "field", field: num.id, value: 3 }, { do: "state", to: p.todo }], { conditions: [{ field: "state", values: [p.doing] }, { field: pick.id, values: [pick.options[0].id] }] });
  await made(p, "Big one", { type_id: p.types.Epic, fields: { [num.id]: 4, [pick.id]: pick.options[0].id } });
  const id = good(await rpc(max, "project_make", { p_ws: ws, p_name: "Copied", p_company: null, p_private: false, p_copy: p.id, p_template: null, p_start: null, p_tasks: true }));
  const olds = [p.id, p.todo, p.doing, p.done, p.types.Epic, p.types.Task, num.id, pick.id];
  const all = await Promise.all(["task_types", "task_fields", "task_rules", "tasks", "project_states"].map((x) => get(max, `${x}?project_id=eq.${id}&select=*`)));
  const text = JSON.stringify(all);
  for (const o of olds) assert.ok(!text.includes(o), `still points at the first project: ${o}`);
  assert.deepEqual(all.map((x) => x.length), [2, 3, 1, 1, 5]);
  const [types, fields, rules, [t], states] = all, by = (list, name) => list.find((x) => x.name === name);
  assert.equal(t.type_id, by(types, "Epic").id);
  assert.equal(t.fields[by(fields, "Hours").id], 4);
  assert.equal(by(fields, "Double").formula, `{${by(fields, "Hours").id}} * 2`);
  assert.deepEqual(by(fields, "Double").type_ids, [by(types, "Epic").id]);
  const doing = states.find((s) => s.yes_to);
  assert.deepEqual([doing.yes_to, doing.approvers], [states.find((s) => s.kind === "done").id, [joe.id]]);
  assert.equal(rules[0].conditions[0].values[0], doing.id);
});

test("a project's Slack channel hears what was picked, and nothing goes out for the rest", async () => {
  const p = await project("Slacked", ["requests"]), secret = await project("Not slacked", []);
  await client();
  const [h] = good(await api(admin, "POST", "hooks?select=id", { workspace_id: ws, kind: "slack", account: "ca_test", team: "Agency", types: ["client.added"], created_by: ana.id }));
  const row = { workspace_id: ws, project_id: p.id, channel_id: "C0PROJECT", channel_name: "website", types: ["task.created", "task.done", "task.commented", "task.request"] };
  bad(await api(max, "POST", "project_slack", row));
  good(await api(ana, "POST", "project_slack", row));
  const t = await made(p, "Shout");
  await made(secret, "Hush");
  good(await move(t.id, p.doing));
  good(await move(t.id, p.done));
  good(await api(max, "POST", "task_comments", { workspace_id: ws, task_id: t.id, body: "Done!" }));
  good(await rpc(max, "request_add", { p_project: p.id, d: { title: "More", once: crypto.randomUUID() } }));
  const list = await get(admin, `deliveries?hook_id=eq.${h.id}&select=id,channel_id,events(type,data)&order=created_at`);
  assert.deepEqual(list.map((d) => d.events.type), ["task.created", "task.done", "task.commented", "task.request"]);
  assert.ok(list.every((d) => d.channel_id === "C0PROJECT"));
  assert.ok(!JSON.stringify(list).includes("Hush"));
  // Its channel is gone: only this project stops, and the agency's own Slack goes on.
  good(await rpc(admin, "delivery_failed", { p_ids: [list[0].id], p_how: "channel", p_answer: null, p_note: "Channel not available" }));
  assert.equal((await get(ana, `project_slack?project_id=eq.${p.id}&select=problem`))[0].problem, "channel");
  assert.equal((await get(admin, `hooks?id=eq.${h.id}&select=problem`))[0].problem, null);
  await made(p, "Into the void");
  assert.equal((await get(admin, `deliveries?hook_id=eq.${h.id}&select=id`)).length, 4);
});

test("there's no way around an answer by way of another project, or none", async () => {
  const p = await project("Guarded"), q = await project("Open", []);
  good(await flow(p.doing, { yes_to: p.done, no_to: p.todo, approvers: [max.id] }));
  const t = await made(p, "Wait", { state_id: p.doing }), up = await made(p, "Up"), sub = await made(p, "Sub", { parent_id: up.id, state_id: p.doing });
  assert.equal((await get(admin, `notices?task_id=eq.${(await made(p, "Told", { state_id: p.doing }, joe)).id}&kind=eq.approval&select=user_id`))[0].user_id, max.id, "also for one that's added there");
  bad(await set("task", t.id, "project_id", null, joe), /wait for an approval/);
  bad(await set("task", up.id, "project_id", null, joe), /wait for an approval/);
  bad(await set("task", up.id, "project_id", q.id, joe), /wait for an approval/);
  bad(await add(p, "Straight in", { state_id: p.done }, joe), /can't start in Done/);
  bad(await add(p, "Straight in", { done_at: new Date().toISOString() }, joe).then(async (r) => (r.ok && r.data[0].done_at === null ? { ok: false, data: {} } : r)));
  good(await add(p, "By the lead", { state_id: p.done }));
  // From elsewhere it starts at the beginning, with its subtasks.
  const out = await made(q, "From outside", {}, joe), inner = await made(q, "Inside", { parent_id: out.id }, joe);
  for (const x of [inner, out]) good(await set("task", x.id, "done_at", new Date().toISOString(), joe));
  good(await api(joe, "PATCH", `tasks?id=eq.${out.id}`, { project_id: p.id, state_id: p.done }));
  for (const x of [out, inner]) { const now = await task(x.id); assert.deepEqual([now.project_id, now.state_id, now.done_at], [p.id, p.todo, null]); }
  good(await set("task", up.id, "project_id", q.id, max));
  assert.equal((await task(sub.id)).project_id, q.id, "the lead can take it out");
  // An answer to a column it isn't in any more.
  bad(await rpc(max, "task_decide", { p_task: t.id, p_yes: true, p_state: p.todo }), /has moved since/);
  good(await rpc(max, "task_decide", { p_task: t.id, p_yes: true, p_state: p.doing }));
});

test("a change to many tasks never waits for automations, and the server does the rest", async () => {
  const p = await project("Many");
  const slow = [];
  for (let i = 0; i < 20; i++) slow.push(await rule(p, "changed", [{ do: "labels", labels: [`L${i}`] }]));
  const ids = good(await api(max, "POST", "tasks?select=id", Array.from({ length: 300 }, (_, i) => ({ workspace_id: ws, project_id: p.id, title: `T${i}` })))).map((t) => t.id);
  const at = Date.now();
  good(await api(max, "PATCH", `tasks?project_id=eq.${p.id}`, { priority: "high" }));
  const took = Date.now() - at;
  assert.ok(took < 8000, `took ${took} ms`);
  assert.ok((await get(admin, "rule_queue?select=id&limit=1")).length, "some were left");
  bad(await rpc(max, "rules_rest"));
  // The app's own job is at it too, and only one goes on at a time.
  for (let i = 0; i < 60 && (await get(admin, "rule_queue?select=id&limit=1")).length; i++) { good(await rpc(admin, "rules_rest")); await new Promise((r) => setTimeout(r, 100)); }
  const now = await get(max, `tasks?project_id=eq.${p.id}&select=labels`);
  assert.equal(now.length, ids.length);
  assert.ok(now.every((t) => t.labels.length === 20));
  // Another test clears the log of 60 days ago on a later day, so some can be gone.
  const ran = (await get(max, `rule_runs?rule_id=eq.${slow[0].id}&select=task_id`)).map((r) => r.task_id);
  assert.ok(ran.length && new Set(ran).size === ran.length, "each once");
});

test("older tasks get the usual type, and another usual type leaves them as they are", async () => {
  const p = await project("Older", []), t = await made(p, "Before"), sub = await made(p, "Under", { parent_id: t.id });
  good(await set("project", p.id, "parts", ["types", "rules"], max));
  const types = Object.fromEntries((await get(max, `task_types?project_id=eq.${p.id}&select=id,name`)).map((x) => [x.name, x.id]));
  assert.equal((await task(t.id)).type_id, types.Task);
  good(await rpc(max, "type_default", { p_type: types.Epic }));
  const now = await task(sub.id);
  assert.deepEqual([now.type_id, now.parent_id], [types.Task, t.id]);
  assert.equal((await made(p, "New")).type_id, types.Epic);
  assert.equal((await events(t.id, "type")).length, 0);
});

test("what a task had stays in its history when it leaves its project, and nobody is assigned when there is nobody", async () => {
  const p = await project("Leaves"), f = await field(p, "Budget", "number"), t = await made(p, "x", { fields: { [f.id]: 5 } });
  good(await set("task", t.id, "project_id", null, max));
  assert.equal((await events(t.id, "field"))[0].was.name, "Budget");
  const q = await project("No lead"), r = await rule(q, "state", [{ do: "assign", how: "only", people: ["lead"] }]);
  const u = await made(q, "y", { assignees: [joe.id] });
  good(await set("project", q.id, "lead_id", null, ana));
  good(await move(u.id, q.doing, ana));
  assert.deepEqual((await task(u.id)).assignees, [joe.id]);
  assert.match((await get(ana, `rule_runs?rule_id=eq.${r.id}&select=problem`))[0].problem, /nobody to assign/);
});

test("a copy doesn't run automations on what it brings, and a move for some people stays that", async () => {
  const p = await project("Source");
  await rule(p, "created", [{ do: "comment", text: "Hello" }]);
  good(await flow(p.todo, { moves: [{ to: p.doing, by: [joe.id] }] }));
  await made(p, "One"); await made(p, "Two");
  const id = good(await rpc(max, "project_make", { p_ws: ws, p_name: "Copy", p_copy: p.id, p_private: true }));
  const tasks = await get(max, `tasks?project_id=eq.${id}&select=id`);
  assert.equal(tasks.length, 2);
  assert.equal((await get(max, `task_comments?task_id=in.(${tasks.map((t) => t.id)})&select=id`)).length, 0);
  const [s] = await get(max, `project_states?project_id=eq.${id}&kind=eq.todo&select=moves`);
  assert.deepEqual(s.moves[0].by, [max.id], "for the lead, not for everyone");
});

test("a task that's taken out of the archive stays out, and a private project stops posting to Slack", async () => {
  const p = await project("Back"), t = await made(p, "Old");
  good(await move(t.id, p.done));
  good(await api(max, "PATCH", `projects?id=eq.${p.id}`, { archive_after: 1 }));
  good(await api(admin, "PATCH", `tasks?id=eq.${t.id}`, { done_at: new Date(Date.now() - 40 * 864e5).toISOString() }));
  good(await rpc(admin, "rules_tick", { p_now: new Date().toISOString() }));
  assert.ok((await task(t.id)).archived_at);
  good(await rpc(max, "task_archive", { p_ids: [t.id], p_on: false }));
  good(await rpc(admin, "rules_tick", { p_now: new Date().toISOString() }));
  assert.equal((await task(t.id)).archived_at, null);
  good(await api(admin, "POST", "project_slack", { workspace_id: ws, project_id: p.id, channel_id: "C0PRIVATE", channel_name: "x", types: ["task.created"] }));
  good(await set("project", p.id, "private", true, max));
  assert.equal((await get(admin, `project_slack?project_id=eq.${p.id}&select=problem`))[0].problem, "private");
});

const cancelled = async (p) => good(await api(admin, "POST", "project_states?select=id", { project_id: p.id, name: "Cancelled", kind: "cancelled", position: 99 }))[0].id;
test("an approval can't be gone around, except by whoever manages the project", async () => {
  const p = await project("Around"), t = await made(p, "Ad"), eve = await join("eve-around");
  assert.ok((await move(t.id, p.done, joe)).ok, "without an approval nothing changes");
  good(await move(t.id, p.todo, joe));
  p.cancelled = await cancelled(p);
  good(await flow(p.doing, { yes_to: p.done, no_to: p.todo, approvers: [max.id] }));
  const why = /with an approval in/;
  bad(await move(t.id, p.done, joe), why);
  bad(await set("task", t.id, "done_at", new Date().toISOString(), joe), why);
  bad(await api(joe, "PATCH", `tasks?id=eq.${t.id}&select=id`, { state_id: p.done }), why);
  bad(await add(p, "Born done", { state_id: p.done }, eve), /can't start in Done/);
  good(await move(t.id, p.cancelled, joe));
  good(await move(t.id, p.todo, joe));
  // On purpose, by the lead.
  good(await move(t.id, p.done));
  assert.equal((await task(t.id)).state_id, p.done);
  // A move that the column lists was meant.
  const two = await made(p, "Small one");
  good(await flow(p.todo, { moves: [{ to: p.done, by: [] }, { to: p.doing, by: [] }] }));
  good(await move(two.id, p.done, joe));
});

test("automations and old tasks never answer an approval, and its notice goes with it", async () => {
  const p = await project("Waits"), day = (n) => new Date(Date.now() + n * 864e5).toISOString();
  p.cancelled = await cancelled(p);
  good(await flow(p.doing, { yes_to: p.done, no_to: p.todo, approvers: [joe.id] }));
  const r = await rule(p, "comment", [{ do: "state", to: p.done }]);
  const waits = await made(p, "Waiting"), before = await made(p, "Before it");
  good(await move(waits.id, p.doing));
  for (const t of [waits, before]) good(await api(joe, "POST", "task_comments?select=id", { workspace_id: ws, task_id: t.id, body: "Ready" }));
  assert.deepEqual((await runs(r)).map((x) => x.problem.replace(/ in .+ first/, " first")).sort(), ["It needs an approval first", "It waits for an approval"]);
  assert.deepEqual([(await task(waits.id)).state_id, (await task(before.id)).state_id], [p.doing, p.todo]);
  // Nobody touched them for months.
  good(await api(max, "PATCH", `projects?id=eq.${p.id}`, { close_after: 1, close_to: p.done }));
  const tick = async (n) => good(await rpc(admin, "rules_tick", { p_now: day(n) }));
  await tick(100);
  assert.deepEqual([(await task(waits.id)).state_id, (await task(before.id)).state_id], [p.doing, p.todo]);
  good(await api(max, "PATCH", `projects?id=eq.${p.id}`, { close_to: p.cancelled }));
  await tick(100);
  assert.deepEqual([(await task(waits.id)).state_id, (await task(before.id)).state_id], [p.doing, p.cancelled], "it still waits for its answer");
  const open = () => get(joe, `notices?task_id=eq.${waits.id}&kind=eq.approval&archived_at=is.null&select=id`);
  assert.equal((await open()).length, 1);
  good(await rpc(joe, "task_decide", { p_task: waits.id, p_yes: true }));
  assert.equal((await open()).length, 0);
  assert.equal((await task(waits.id)).state_id, p.done);
});

test("an automation for a due date is tried again when it failed, and the lead hears it once a day", async () => {
  const p = await project("Again"), day = new Date(Date.now() + 20 * 864e5).toISOString().slice(0, 10), tick = async (h) => good(await rpc(admin, "rules_tick", { p_now: `${day}T${h}:00:00Z` }));
  const hook = await rule(p, "due", [{ do: "state", to: p.done }], { days: 0 });
  good(await flow(p.doing, { yes_to: p.done, no_to: p.todo, approvers: [joe.id] }));
  const t = await made(p, "Late", { due_at: day });
  await tick("18");
  assert.match((await runs(hook))[0].problem, /needs an approval/);
  const told = () => get(max, `notices?task_id=eq.${t.id}&kind=eq.failed&select=data`);
  assert.deepEqual((await told()).map((n) => [n.data.rule, /needs an approval/.test(n.data.text)]), [["Rule", true]]);
  const first = (await get(max, `rule_runs?rule_id=eq.${hook.id}&select=id`))[0].id;
  await tick("19");
  assert.equal((await told()).length, 1);
  assert.deepEqual([(await runs(hook)).length, (await get(max, `rule_runs?rule_id=eq.${hook.id}&select=id`))[0].id > first], [1, true], "one line, of the last try");
  good(await flow(p.doing, { yes_to: null, no_to: null, approvers: [] }));
  await tick("20");
  assert.equal((await task(t.id)).state_id, p.done);
  await tick("21");
  assert.deepEqual((await runs(hook)).map((x) => x.problem), [null], "done once");
});
