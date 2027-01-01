// Rules for the whole agency, the log of changes, and own scripts (db/052_control.sql).
// Needs the app, the test database and .env.local. Run with: npm run test:control
import assert from "node:assert/strict";
import { before, test } from "node:test";
import { admin, ana, api, APP, ben, person, post, rpc, settled, ws } from "./kit.mjs";

const good = (r) => { assert.ok(r.ok, JSON.stringify(r.data)); return r.data; };
const no = (r, about) => { assert.equal(r.ok, false, "it went through"); if (about) assert.match(r.data?.message ?? r.data?.error ?? "", about); };
const set = (more, who = ana) => rpc(who, "controls_set", { p_ws: ws, ...more });
const make = async (title, more = {}, who = ana) => good(await api(who, "POST", "tasks?select=id", { workspace_id: ws, project_id: project, title, ...more }))[0].id;
const task = async (id) => good(await api(ana, "GET", `tasks?id=eq.${id}&select=priority,labels,due_at,assignees,done_at,state_id,project_states(name)`))[0];
const log = async () => good(await api(ana, "GET", "changes?select=what,did,item,place,actor,was,now&order=id"));
const run = async () => { await fetch(`${APP}/api/jobs/scripts`, { method: "POST", headers: { Authorization: `Bearer ${process.env.JOB_SECRET}` } }); };
let max, kim, project;
before(async () => {
  [max, kim] = [await person("max"), await person("kim")];
  for (const [p, role] of [[max, "member"], [kim, "admin"]]) good(await rpc(p, "invite_accept", { p_token: good(await rpc(ana, "invite_create", { p_ws: ws, p_email: p.email, p_role: role })) }));
  project = good(await rpc(ana, "project_create", { p_ws: ws, p_name: "Website" }));
  good(await api(ana, "PATCH", `projects?id=eq.${project}&select=id`, { parts: ["rules"] }));
});

test("everything is off, and only an owner turns it on", async () => {
  for (const p of [kim, max, ben]) no(await set({ p_log: true }, p), /owner/i);
  assert.deepEqual(await log(), []);
  no(await api(kim, "POST", "scripts?select=id", { workspace_id: ws, name: "X", code: "1" }), /turn scripts on/);
  no(await api(max, "POST", "controls?select=scripts", { workspace_id: ws, scripts: true }));
});

test("what only owners and admins can do", async () => {
  const mine = await make("By Max", {}, max);
  good(await set({ p_admins_only: ["projects", "delete", "private", "share"] }));
  no(await rpc(max, "project_create", { p_ws: ws, p_name: "Mine" }), /start projects/);
  no(await rpc(max, "delete_records", { p_type: "task", p_ids: [mine] }), /delete/);
  no(await api(max, "PATCH", `tasks?id=eq.${mine}&select=id`, { private: true }), /hide/);
  no(await api(max, "PATCH", `projects?id=eq.${project}&select=id`, { private: true }));
  const client = good(await rpc(max, "record_new", { p_ws: ws, p_type: "company", p_values: { name: "Northwind" } })).id;
  no(await rpc(max, "delete_records", { p_type: "company", p_ids: [client] }), /delete/);
  const dash = good(await api(max, "POST", "dashboards?select=id", { workspace_id: ws, name: "Mine" }));
  no(await api(max, "PATCH", `dashboards?id=eq.${dash[0].id}&select=id`, { is_on: true }));
  // Their own to-do is theirs.
  const own = good(await api(max, "POST", "tasks?select=id", { workspace_id: ws, title: "Call home" }))[0].id;
  good(await rpc(max, "delete_records", { p_type: "task", p_ids: [own] }));
  good(await rpc(kim, "project_create", { p_ws: ws, p_name: "By an admin" }));
  good(await set({ p_admins_only: [] }));
  good(await rpc(max, "project_create", { p_ws: ws, p_name: "Free again" }));
  good(await rpc(max, "delete_records", { p_type: "company", p_ids: [client] }));
  assert.deepEqual(await log(), [], "nothing was logged while the log was off");
});

test("the log says who did what, without secrets, and nobody edits it", async () => {
  good(await set({ p_log: true }));
  const r = good(await api(ana, "POST", "roles?select=id", { workspace_id: ws, name: "Designer", can: { clients: "none", sales: "none", billing: "none", projects: "edit", wiki: "edit" } }))[0].id;
  good(await rpc(kim, "member_role", { p_ws: ws, p_user: max.id, p_role: r }));
  good(await rpc(ana, "member_role", { p_ws: ws, p_user: max.id, p_role: null }));
  good(await rpc(ana, "github_on", { p_ws: ws }));
  const id = await make("Old one");
  good(await rpc(max, "delete_records", { p_type: "task", p_ids: [id] }));
  await rpc(ana, "invite_create", { p_ws: ws, p_email: "x@example.test", p_role: "member" });
  const all = await log();
  assert.deepEqual([all[0].what, all[0].now.log], ["control", true], "turning it on is the first line");
  const given = all.find((c) => c.what === "member" && c.did === "changed");
  assert.deepEqual([given.actor, given.item, given.was, given.now], [kim.email, max.email, { role_id: null }, { role_id: "Designer" }]);
  assert.ok(all.some((c) => c.what === "task" && c.item === "Old one" && c.place === "Website" && c.actor === max.email));
  assert.ok(!/secret|token|hash/i.test(JSON.stringify(all)));
  for (const p of [max, ben]) assert.deepEqual(good(await api(p, "GET", "changes?select=id")), []);
  for (const p of [ana, kim]) { no(await api(p, "DELETE", "changes?id=gt.0&select=id")); no(await api(p, "PATCH", "changes?id=gt.0&select=id", { actor: "me" })); no(await api(p, "POST", "changes?select=id", { workspace_id: ws, what: "x", did: "added" })); }
  good(await set({ p_log: false }));
  assert.equal((await log()).at(-1).now.log, false, "so is turning it off");
  const n = (await log()).length;
  good(await rpc(ana, "project_create", { p_ws: ws, p_name: "Unseen" }));
  assert.equal((await log()).length, n);
});

const add = async (name, code) => good(await api(ana, "POST", "scripts?select=id", { workspace_id: ws, name, code }))[0].id;
const when = async (script, more = {}) => good(await api(ana, "POST", "task_rules?select=id", { workspace_id: ws, project_id: project, name: "Runs it", trigger: "created", actions: [{ do: "script", script }], ...more }))[0].id;
const attempt = async (code, id, who = ana) => post("/api/scripts", { ws, task: id, code }, who);

test("trying a script changes nothing, and only owners and admins can", async () => {
  good(await set({ p_scripts: true }));
  const id = await make("Fix the menu", { priority: "urgent" });
  const r = good(await attempt(`log(task.title, task.status, task.project); if (task.priority === "urgent") { set("due", addDays(today, 3)); set("labels", ["Hot"]); comment("Hurry"); }`, id));
  assert.equal(r.problem, null);
  assert.match(r.log[0], /^Fix the menu .+ Website$/);
  assert.equal(r.changes.length, 3);
  assert.equal((await task(id)).due_at, null);
  assert.match(good(await attempt(`\nset("status", "Nowhere")`, id)).problem, /There is no status/);
  assert.match(good(await attempt(`let a = 1;\nnothing()`, id)).problem, /not defined.*line 2/);
  assert.match(good(await attempt(`let (`, id)).problem, /./);
  assert.match(good(await attempt(`__asked.push(null)`, id)).problem, /unknown/);
  no(await attempt("1", id, max), /admin/i);
  no(await attempt("1", id, ben));
  no(await api(max, "POST", "scripts?select=id", { workspace_id: ws, name: "X", code: "1" }));
});

test("a script knows nothing of the server, and always ends", async () => {
  const id = await make("Guarded");
  const r = good(await attempt(`log(typeof require, typeof process, typeof fetch, typeof XMLHttpRequest, typeof std, typeof os, typeof import.meta)`.replace(", typeof import.meta", ""), id));
  assert.equal(r.log[0], "undefined undefined undefined undefined undefined undefined");
  assert.equal(good(await attempt(`log(log.constructor("return typeof process + typeof require")())`, id)).log[0], "undefinedundefined");
  // One person tries one at a time.
  const pair = await Promise.all([attempt(`while (true);`, id), attempt(`while (true);`, id)]);
  assert.equal(pair.filter((x) => x.ok).length, 1);
  assert.match(pair.find((x) => !x.ok).data.error, /still running/);
  const heavy = [[`while (true);`, /too long/], [`/^(a+)+$/.test("a".repeat(40) + "b")`, /./], [`let q = "x".repeat(1e6); for (;;) q.split("").join("")`, /./], [`const a = []; while (true) a.push(new Array(1000).fill(1))`, /./], [`(2n ** 2000000n) * (3n ** 1000000n)`, /./], [`function f() { f(); } f()`, /./],
    [`const a = []; while (true) a.push(new Uint8Array(4 << 20))`, /memory/], [`throw null`, /went wrong/], [`throw 0`, /^0/], [`throw { get message() { throw 1; } }`, /./], [`let a = []; for (let i = 0; i < 1e5; i++) a = [a]; set("due", a)`, /./], [`__log.push({})`, /unknown/]];
  for (const [c, why] of heavy) { const at = Date.now(); assert.match(good(await attempt(c, id)).problem ?? "nothing wrong with it", why, c); assert.ok(Date.now() - at < 5000, c); }
  assert.deepEqual(good(await attempt(`log("a\\0b \\ud83d"); comment("x".repeat(1999) + "\u{1F600}")`, id)).log, ["ab "]);
  assert.equal(good(await attempt(`log("fine")`, id)).problem, null, "and the next one runs");
});

test("an automation runs a script, in its own name", async () => {
  const s = await add("Triage", `log("saw " + task.title); if (/urgent/i.test(task.title)) { set("priority", "Urgent"); set("due", addDays(today, 3)); set("labels", ["Hot"]); set("assignees", ["${max.email}"]); comment("On it"); }`);
  await when(s);
  const id = await make("Urgent: menu"), calm = await make("Calm");
  const done = await settled(async () => { await run(); const t = await task(id); return t.priority === "urgent" ? t : null; }, "the script's changes");
  assert.deepEqual([done.labels, done.assignees], [["Hot"], [max.id]]);
  assert.ok(done.due_at);
  assert.deepEqual(good(await api(ana, "GET", `task_events?task_id=eq.${id}&field=eq.priority&select=actor_id,by_rule`)), [{ actor_id: null, by_rule: "Runs it" }]);
  assert.equal(good(await api(ana, "GET", `task_comments?task_id=eq.${id}&select=body`))[0].body, "On it");
  await settled(async () => good(await api(ana, "GET", `script_runs?task_id=eq.${calm}&state=eq.done&select=log`))[0]?.log === "saw Calm", "the second run");
  assert.deepEqual(good(await api(max, "GET", "script_runs?select=id")), []);
  no(await api(max, "GET", "scripts?select=code"));
  assert.equal(good(await rpc(max, "script_code", { p_id: s })), null);
  no(await api(ana, "DELETE", `scripts?id=eq.${s}&select=id`), /automation runs/);
});

test("a script that fails is said at the automation, and changes nothing", async () => {
  const s = await add("Broken", `set("priority", "High"); set("status", "Nowhere")`);
  const rule = await when(s, { name: "Breaks", trigger: "comment" });
  const id = await make("Leave me");
  good(await api(ana, "POST", "task_comments?select=id", { workspace_id: ws, task_id: id, body: "Go" }));
  await settled(async () => { await run(); return good(await api(ana, "GET", `rule_runs?rule_id=eq.${rule}&problem=not.is.null&select=problem`))[0]; }, "the problem");
  assert.match(good(await api(ana, "GET", `rule_runs?rule_id=eq.${rule}&problem=not.is.null&select=problem`))[0].problem, /Script: There is no status/);
  assert.equal((await task(id)).priority, "none");
  no(await api(max, "POST", "task_rules?select=id", { workspace_id: ws, project_id: project, name: "Mine", trigger: "created", actions: [{ do: "script", script: s }] }), /admins/);
  good(await set({ p_scripts: false }));
  const off = await make("After");
  assert.ok(good(await api(ana, "GET", `rule_runs?task_id=eq.${off}&problem=not.is.null&select=problem`)).every((r) => /turned off/.test(r.problem)));
  assert.equal(good(await api(ana, "GET", `script_runs?task_id=eq.${off}&select=id`)).length, 0);
});

test("one agency's long line doesn't hold up another, and strange text is kept", async () => {
  good(await set({ p_scripts: true }));
  const s = await add("Odd", `log("\\0half \\ud83d"); comment("\\0Fine \\ud83d")`), rule = await when(s, { name: "Odd one", trigger: "comment" });
  const id = await make("Odd task");
  good(await api(ana, "POST", "task_comments?select=id", { workspace_id: ws, task_id: id, body: "Go" }));
  await settled(async () => { await run(); return good(await api(ana, "GET", `script_runs?rule_id=eq.${rule}&state=eq.done&select=log`))[0]; }, "the run");
  assert.ok(good(await api(ana, "GET", `task_comments?task_id=eq.${id}&select=body`)).some((c) => c.body === "Fine"));
  // A deleted task keeps its runs in the list.
  good(await api(ana, "PATCH", `task_rules?id=eq.${rule}&select=id`, { is_on: false }));
  good(await api(admin, "DELETE", `tasks?id=eq.${id}&select=id`));
  assert.deepEqual(good(await api(ana, "GET", `script_runs?rule_id=eq.${rule}&select=state,task_id`)), [{ state: "done", task_id: null }]);
});

test("a script reads people by address, puts them back, and knows the agency's day", async () => {
  good(await set({ p_scripts: true }));
  const f = good(await api(ana, "POST", "task_fields?select=id", { workspace_id: ws, project_id: project, name: "Reviewers", kind: "people" }))[0].id;
  const id = await make("People", { fields: { [f]: [max.id] } });
  // 10 in the evening in New York is the next day in Greenwich.
  good(await api(admin, "PATCH", `tasks?id=eq.${id}&select=id`, { created_at: "2026-11-11T03:00:00Z" }));
  const r = good(await attempt(`log(task.fields.Reviewers.join(), task.created_on); set("Reviewers", task.fields.Reviewers)`, id));
  assert.deepEqual([r.problem, r.log], [null, [`${max.email} 2026-11-10`]]);
});

test("a script that waits runs to its end, and says what went wrong there", async () => {
  const id = await make("Later");
  const r = good(await attempt(`(async () => { await null; log("after"); set("priority", "High"); })()`, id));
  assert.deepEqual([r.problem, r.log, r.changes.length], [null, ["after"], 1]);
  assert.match(good(await attempt(`(async () => { await null; nothing(); })()`, id)).problem, /not defined/);
  assert.equal(good(await attempt(`log("ok"); globalThis`, id)).problem, null, "what it ends with doesn't matter");
});

test("a script adds to labels longer than we'd make now, and clears a milestone", async () => {
  const long = "A label that came from another app and is longer than forty letters";
  const m = good(await api(ana, "POST", "milestones?select=id", { workspace_id: ws, project_id: project, name: "Launch" }))[0].id;
  const s = await add("Tidy", `set("labels", task.labels.concat("New")); set("milestone", null)`);
  await when(s, { name: "Tidies", trigger: "comment" });
  const id = await make("Old one", { milestone_id: m });
  good(await api(admin, "PATCH", `tasks?id=eq.${id}&select=id`, { labels: [long] }));
  good(await api(ana, "POST", "task_comments?select=id", { workspace_id: ws, task_id: id, body: "Go" }));
  const now = async () => good(await api(ana, "GET", `tasks?id=eq.${id}&select=labels,milestone_id`))[0];
  await settled(async () => { await run(); return (await now()).labels.length === 2; }, "the label");
  assert.deepEqual(await now(), { labels: [long, "New"], milestone_id: null });
});
