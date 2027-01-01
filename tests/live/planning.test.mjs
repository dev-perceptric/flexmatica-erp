// Cycles, modules, milestones, repeating tasks, templates and updates (docs/logic.md, section 37), on the real database.
import assert from "node:assert/strict";
import { test } from "node:test";
import { admin, ana, api, ben, client, person, rpc, ws } from "./kit.mjs";

const good = (r) => (assert.ok(r.ok, JSON.stringify(r.data)), r.data);
const bad = (r, why) => { assert.equal(r.ok, false, JSON.stringify(r.data)); if (why) assert.match(r.data.message, why); };
const join = async (name, role = "member") => {
  const p = await person(name);
  good(await rpc(p, "invite_accept", { p_token: good(await rpc(ana, "invite_create", { p_ws: ws, p_email: p.email, p_role: role })) }));
  return p;
};
const [max, mia] = await Promise.all([join("max"), join("mia")]);
const project = async (who, name, more = {}) => good(await rpc(who, "project_create", { p_ws: ws, p_name: name, ...more }));
const put = async (who, table, body) => good(await api(who, "POST", `${table}?select=*`, { workspace_id: ws, ...body }))[0];
const add = (who, more) => put(who, "tasks", { title: "Task", ...more });
const all = async (who, path) => good(await api(who, "GET", path));
const one = async (who, path) => (await all(who, path))[0];
const set = async (who, type, id, key, value) => rpc(who, "update_record", { p_type: type, p_id: id, p_key: key, p_value: value });
const states = (p) => all(ana, `project_states?project_id=eq.${p}&select=id,name,kind&order=position`);
// The agency is in New York.
const today = new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York" }).format(new Date());
const day = (n, from = today) => new Date(Date.parse(`${from}T12:00:00Z`) + n * 864e5).toISOString().slice(0, 10);
/** Runs the job as if it were this day, in the middle of it. */
const tick = async (on) => good(await rpc(admin, "plan_tick", { p_now: `${on}T17:00:00Z` }));

test("cycles never overlap, also when two are saved at once, and name themselves", async () => {
  const p = await project(max, "Overlap");
  const a = await put(max, "cycles", { project_id: p, start_on: today, end_on: day(6) });
  assert.equal(a.name, "Cycle 1");
  bad(await api(max, "POST", "cycles", { workspace_id: ws, project_id: p, start_on: day(6), end_on: day(9) }), /overlap with Cycle 1/);
  bad(await api(max, "POST", "cycles", { workspace_id: ws, project_id: p, start_on: day(9), end_on: day(8) }), /before the first day/);
  bad(await api(max, "POST", "cycles", { workspace_id: ws, project_id: p, start_on: day(-9), end_on: day(-3) }), /today or later/);
  const two = await Promise.all([0, 1].map(() => api(max, "POST", "cycles", { workspace_id: ws, project_id: p, start_on: day(10), end_on: day(12) })));
  assert.equal(two.filter((r) => r.ok).length, 1);
  bad(await api(max, "POST", "cycles", { workspace_id: ws, project_id: p, name: "cycle 1", start_on: day(20), end_on: day(22) }), /already used/);
  bad(await api(max, "PATCH", `cycles?id=eq.${a.id}`, { ended_at: "2027-01-01" }));
});

test("a project makes its own cycles, ends them, keeps the result and moves on what's unfinished", async () => {
  const p = await project(max, "Rhythm");
  good(await set(max, "project", p, "cycle_from", today));
  good(await set(max, "project", p, "cycle_every", "week"));
  assert.equal((await all(max, `cycles?project_id=eq.${p}`)).length, 0, "not before the part is on");
  good(await set(max, "project", p, "parts", ["cycles"]));
  const [a, b] = await all(max, `cycles?project_id=eq.${p}&order=start_on`);
  assert.deepEqual([a.start_on, a.end_on, b.start_on, b.end_on], [today, day(6), day(7), day(13)]);
  const st = await states(p);
  const [open, done, gone] = [await add(max, { project_id: p, cycle_id: a.id, estimate: 3 }), await add(max, { project_id: p, cycle_id: a.id, estimate: 2 }), await add(max, { project_id: p, cycle_id: a.id })];
  await tick(day(1));
  good(await set(max, "task", done.id, "done_at", new Date().toISOString()));
  await tick(day(2));
  await tick(day(2));
  assert.deepEqual((await all(max, `cycle_days?cycle_id=eq.${a.id}&order=day`)).map((d) => [d.day, d.total, d.done, d.work, d.worked]), [[today, 3, 0, 5, 0], [day(1), 3, 1, 5, 2]]);
  good(await rpc(max, "task_trash", { p_ids: [gone.id] }));
  await tick(day(7));
  const ended = await one(max, `cycles?id=eq.${a.id}`);
  assert.deepEqual(ended.result, { total: 2, done: 1, work: 5, worked: 2, moved: 1 });
  assert.ok(ended.ended_at);
  assert.equal((await one(max, `tasks?id=eq.${open.id}`)).cycle_id, b.id);
  assert.equal((await one(max, `tasks?id=eq.${done.id}`)).cycle_id, a.id);
  assert.equal((await all(max, `cycles?project_id=eq.${p}`)).length, 3, "the one after next is there");
  bad(await set(max, "task", open.id, "cycle_id", a.id), /has ended/);
  bad(await api(max, "PATCH", `cycles?id=eq.${a.id}`, { end_on: day(8) }), /has ended/);
  const seen = await all(max, `task_events?task_id=eq.${open.id}&field=eq.cycle&select=was,now`);
  assert.deepEqual(seen, [{ was: "Cycle 1", now: "Cycle 2" }]);
  // A month without the job: one cycle for that day and the next, nothing made up for.
  await tick(day(40));
  const later = await all(max, `cycles?project_id=eq.${p}&order=start_on`);
  assert.equal(later.filter((c) => c.start_on <= day(40) && c.end_on >= day(40)).length, 1);
  assert.equal(later.length, 5);
  assert.ok(st.length);
});

test("ended by hand, a cycle stops today and its tasks go where someone says, or stay", async () => {
  const p = await project(max, "By hand");
  const a = await put(max, "cycles", { project_id: p, start_on: today, end_on: day(6), name: "One" });
  const b = await put(max, "cycles", { project_id: p, start_on: day(7), end_on: day(9), name: "Two" });
  const t = await add(max, { project_id: p, cycle_id: a.id });
  bad(await rpc(max, "cycle_end", { p_cycle: b.id }), /hasn't started/);
  bad(await rpc(max, "cycle_end", { p_cycle: a.id, p_to: a.id }), /hasn't ended/);
  assert.equal(good(await rpc(max, "cycle_end", { p_cycle: a.id })), 0);
  assert.equal((await one(max, `cycles?id=eq.${a.id}`)).end_on, today);
  assert.equal(good(await rpc(max, "cycle_end", { p_cycle: a.id, p_to: b.id })), 1);
  assert.equal((await one(max, `tasks?id=eq.${t.id}`)).cycle_id, b.id);
  assert.equal((await one(max, `cycles?id=eq.${a.id}`)).result.moved, 1);
  good(await api(max, "DELETE", `cycles?id=eq.${b.id}`));
  assert.equal((await one(max, `tasks?id=eq.${t.id}`)).cycle_id, null);
});

test("modules and milestones: progress, names, and what happens when a task moves or they're deleted", async () => {
  const p = await project(max, "Parts");
  const q = await project(max, "Elsewhere");
  const m = await put(max, "modules", { project_id: p, name: "Checkout", lead_id: mia.id });
  const n = await put(max, "modules", { project_id: p, name: "Search" });
  const far = await put(max, "modules", { project_id: q, name: "Checkout" });
  bad(await api(max, "POST", "modules", { workspace_id: ws, project_id: p, name: " checkout " }), /already used/);
  const s = await put(max, "milestones", { project_id: p, name: "Beta", due_on: day(5) });
  const st = await states(p);
  const a = await add(max, { project_id: p, modules: [m.id, n.id, far.id], milestone_id: s.id, estimate: 5 });
  assert.deepEqual(a.modules, [m.id, n.id], "another project's module is left out");
  const b = await add(max, { project_id: p, modules: [m.id], milestone_id: s.id, state_id: st.at(-1).id });
  const count = async (id) => { const r = good(await rpc(max, "plan_progress", { p_ws: ws, p_project: p })).find((x) => x.id === id); return r && [r.kind, r.total, r.done, r.work]; };
  assert.deepEqual([await count(m.id), await count(n.id), await count(s.id)], [["module", 2, 1, 5], ["module", 1, 0, 5], ["milestone", 2, 1, 5]]);
  good(await api(max, "DELETE", `modules?id=eq.${n.id}`));
  assert.deepEqual((await one(max, `tasks?id=eq.${a.id}`)).modules, [m.id]);
  good(await set(max, "task", a.id, "project_id", q));
  const moved = await one(max, `tasks?id=eq.${a.id}`);
  assert.deepEqual([moved.modules, moved.milestone_id], [[], null]);
  const copy = good(await rpc(max, "task_copy", { p_task: b.id }));
  assert.deepEqual((({ modules, milestone_id }) => [modules, milestone_id])(await one(max, `tasks?id=eq.${copy}`)), [[m.id], s.id]);
  good(await api(max, "DELETE", `projects?id=eq.${p}`));
});

const seed = { title: "Send the report", priority: "high", labels: ["Monthly"], due_in: 2, subs: [{ title: "Collect numbers" }, { title: "Write it" }] };
test("a repeating task comes on its days, once, with its subtasks", async () => {
  const p = await project(max, "Again");
  const r = await put(max, "task_repeats", { project_id: p, every: "day", step: 2, start_on: today, data: { ...seed, assignees: [mia.id, ben.id], modules: ["nonsense"] } });
  assert.equal(r.next_on, today);
  assert.equal(r.data.modules.length, 0);
  await tick(today); await Promise.all([tick(today), tick(today)]);
  const made = await all(max, `tasks?project_id=eq.${p}&order=number`);
  assert.deepEqual(made.map((t) => [t.title, t.parent_id === null, t.due_at]), [["Send the report", true, day(2)], ["Collect numbers", false, null], ["Write it", false, null]]);
  assert.deepEqual([made[0].assignees, made[0].labels, made[0].owner_id, made[0].repeat_on], [[mia.id], ["Monthly"], max.id, today]);
  assert.equal((await all(mia, `notices?task_id=eq.${made[0].id}`))[0].kind, "assigned");
  await tick(day(1));
  assert.equal((await all(max, `tasks?project_id=eq.${p}&parent_id=is.null`)).length, 1);
  // Nine days without the job: one task, for the latest day.
  await tick(day(9));
  const last = await all(max, `tasks?project_id=eq.${p}&parent_id=is.null&order=number.desc`);
  assert.deepEqual([last.length, last[0].repeat_on], [2, day(8)]);
  assert.equal((await one(max, `task_repeats?id=eq.${r.id}`)).next_on, day(10));
  good(await api(max, "PATCH", `task_repeats?id=eq.${r.id}`, { paused_at: new Date().toISOString() }));
  await tick(day(20));
  assert.equal((await all(max, `tasks?project_id=eq.${p}&parent_id=is.null`)).length, 2);
  good(await api(max, "PATCH", `task_repeats?id=eq.${r.id}`, { paused_at: null }));
  assert.ok((await one(max, `task_repeats?id=eq.${r.id}`)).next_on > day(8));
  bad(await api(max, "PATCH", `tasks?id=eq.${last[0].id}`, { repeat_id: r.id, repeat_on: "2020-01-01", start_on: "2030-01-01" }), /before the start/);
  good(await api(max, "PATCH", `tasks?id=eq.${last[0].id}`, { repeat_on: "2020-01-01" }));
  assert.equal((await one(max, `tasks?id=eq.${last[0].id}`)).repeat_on, day(8));
});

test("weeks, months and cycles", async () => {
  const p = await project(max, "Calendar");
  const next = async (body) => (await put(max, "task_repeats", { project_id: p, data: { title: "x" }, ...body })).next_on;
  const wd = (d) => new Date(`${d}T12:00:00Z`).getUTCDay();
  // Far enough ahead that nothing here depends on today. 4 January 2100 is a Monday.
  assert.equal(await next({ every: "week", start_on: "2100-01-05", days: [1, 3] }), "2100-01-06");
  assert.equal(wd("2100-01-04"), 1);
  const walk = async (every, step, days, start, n) => {
    const r = await put(max, "task_repeats", { project_id: p, every, step, days, start_on: start, data: { title: "Walk" } });
    const out = [r.next_on];
    for (let i = 1; i < n; i++) out.push((await good(await rpc(admin, "repeat_next", { r, p_after: out.at(-1) }))));
    good(await api(max, "DELETE", `task_repeats?id=eq.${r.id}`));
    return out;
  };
  assert.deepEqual(await walk("week", 2, [1, 5], "2100-01-04", 4), ["2100-01-04", "2100-01-08", "2100-01-18", "2100-01-22"]);
  assert.deepEqual(await walk("month", 1, [], "2100-01-31", 4), ["2100-01-31", "2100-02-28", "2100-03-31", "2100-04-30"]);
  assert.deepEqual(await walk("month", 3, [], "2100-01-15", 3), ["2100-01-15", "2100-04-15", "2100-07-15"]);
  const [a, b] = [await put(max, "cycles", { project_id: p, start_on: today, end_on: day(2) }), await put(max, "cycles", { project_id: p, start_on: day(3), end_on: day(5) })];
  await put(max, "task_repeats", { project_id: p, every: "cycle", start_on: today, data: { title: "Plan the cycle" } });
  await tick(day(1));
  assert.equal((await all(max, `tasks?project_id=eq.${p}&title=eq.Plan%20the%20cycle`)).length, 0, "the running one started without it");
  await tick(day(3)); await tick(day(4));
  assert.deepEqual((await all(max, `tasks?project_id=eq.${p}&title=eq.Plan%20the%20cycle&select=cycle_id`)).map((t) => t.cycle_id), [b.id]);
  assert.ok(a.id);
});

test("task templates: the agency's are for admins to change, a project's for whoever works in it", async () => {
  const p = await project(max, "Templated", { p_private: true });
  bad(await api(max, "POST", "task_templates", { workspace_id: ws, name: "Onboarding", data: seed }));
  const own = await put(ana, "task_templates", { name: "Onboarding", data: seed });
  const inside = await put(max, "task_templates", { project_id: p, name: "Inside", data: { ...seed, title: "Hidden" } });
  assert.deepEqual((await all(mia, "task_templates?select=name")).map((t) => t.name), ["Onboarding"]);
  bad(await api(ana, "POST", "task_templates", { workspace_id: ws, name: "Broken", data: { doc: {} } }), /name is needed/);
  const { id } = await add(max, { project_id: p });
  good(await rpc(max, "task_add_subs", { p_task: id, p_subs: own.data.subs }));
  assert.equal((await all(max, `tasks?parent_id=eq.${id}`)).length, 2);
  bad(await rpc(mia, "task_add_subs", { p_task: id, p_subs: own.data.subs }), /Task not found/);
  assert.ok(inside.id);
  assert.deepEqual(good(await rpc(max, "project_activity", { p_project: p })).map((e) => [e.field, e.title]).at(-1), ["created", "Task"]);
  assert.deepEqual(good(await rpc(mia, "project_activity", { p_project: p })), []);
});

test("a project becomes a template, and a template a project with fresh dates", async () => {
  const c = await client();
  const p = await project(max, "Site build", { p_private: true });
  for (const [k, v] of [["start_on", "2027-03-01"], ["due_on", "2027-03-31"], ["estimate_in", "points"], ["parts", ["modules", "milestones"]], ["description", "How we build sites"]]) good(await set(max, "project", p, k, v));
  const st = await states(p);
  good(await rpc(max, "project_states_save", { p_project: p, p_states: [...st, { name: "Live", kind: "done" }] }));
  const m = await put(max, "modules", { project_id: p, name: "Design", start_on: "2027-03-02" });
  const s = await put(max, "milestones", { project_id: p, name: "Launch", due_on: "2027-03-30" });
  const f = crypto.randomUUID();
  const a = await add(max, { project_id: p, title: "Home page", modules: [m.id], milestone_id: s.id, start_on: "2027-03-03", due_at: "2027-03-05", assignees: [max.id], labels: ["Web"], doc: { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "See" }] }, { type: "picture", attrs: { file: f, alt: "x" } }] } });
  await put(max, "task_files", { id: f, task_id: a.id, name: "p.png", data: "aGk=", inline: true });
  const b = await add(max, { project_id: p, title: "Header", parent_id: a.id, state_id: st.at(-1).id });
  const d = await add(max, { project_id: p, title: "Launch it" });
  good(await rpc(max, "task_relate", { p_task: a.id, p_other: d.id, p_kind: "blocks" }));
  await put(max, "task_repeats", { project_id: p, every: "week", start_on: day(3), data: { title: "Weekly call", modules: [m.id] } });
  bad(await rpc(mia, "project_template_save", { p_project: p, p_name: "Stolen" }), /Only the project lead/);
  const tpl = good(await rpc(max, "project_template_save", { p_project: p, p_name: "Website" }));
  bad(await rpc(max, "project_template_save", { p_project: p, p_name: "website" }), /has this name/);
  assert.ok(!JSON.stringify((await one(mia, `project_templates?id=eq.${tpl}`)).data).includes('"picture"'));

  const made = good(await rpc(mia, "project_make", { p_ws: ws, p_name: "Acme site", p_company: c.id, p_template: tpl, p_start: "2027-06-01" }));
  const now = await one(mia, `projects?id=eq.${made}`);
  assert.deepEqual([now.start_on, now.due_on, now.estimate_in, now.parts, now.description, now.lead_id, now.private, now.company_id], ["2027-06-01", "2027-07-01", "points", ["modules", "milestones"], "How we build sites", mia.id, false, c.id]);
  assert.deepEqual((await states(made)).map((x) => x.name), [...st.map((x) => x.name), "Live"]);
  const tasks = await all(mia, `tasks?project_id=eq.${made}&order=number`);
  const by = (t) => tasks.find((x) => x.title === t);
  const [m2, s2] = [await one(mia, `modules?project_id=eq.${made}`), await one(mia, `milestones?project_id=eq.${made}`)];
  assert.deepEqual([tasks.length, by("Home page").start_on, by("Home page").due_at, by("Home page").modules, by("Home page").milestone_id, by("Home page").assignees, by("Home page").labels], [3, "2027-06-03", "2027-06-05", [m2.id], s2.id, [max.id], ["Web"]]);
  assert.deepEqual([by("Header").parent_id, by("Header").done_at, s2.due_on, m2.start_on], [by("Home page").id, null, "2027-06-30", "2027-06-02"]);
  assert.equal(good(await rpc(mia, "task_ties", { p_ws: ws, p_project: made })).length, 1);
  assert.deepEqual((await one(mia, `task_repeats?project_id=eq.${made}`)).data.modules, [m2.id]);
  assert.equal((await one(mia, `task_repeats?project_id=eq.${made}`)).until_on, null, "without an end it stays without one");
  assert.equal((await all(max, `notices?user_id=eq.${max.id}&task_id=eq.${by("Home page").id}`)).length, 0);

  // A copy keeps pictures and members. Someone who can't open the project can't copy it.
  bad(await rpc(mia, "project_make", { p_ws: ws, p_name: "Copy", p_copy: p }), /Project not found/);
  const copy = good(await rpc(max, "project_make", { p_ws: ws, p_name: "Copy", p_copy: p, p_private: true }));
  const home = await one(max, `tasks?project_id=eq.${copy}&title=eq.Home%20page`);
  const pic = home.doc.content[1].attrs.file;
  assert.notEqual(pic, f);
  assert.equal((await all(max, `task_files?id=eq.${pic}&task_id=eq.${home.id}`)).length, 1);
  assert.equal((await all(mia, `projects?id=eq.${copy}`)).length, 0);
  assert.equal(good(await api(mia, "DELETE", `project_templates?id=eq.${tpl}`)).length, 0);
  bad(await rpc(ben, "project_make", { p_ws: ws, p_name: "Spy", p_template: tpl }), /Not a member/);
  assert.ok(b.id);
});

test("updates keep the progress of their moment and reach who follows the project", async () => {
  const p = await project(max, "Updated");
  good(await api(mia, "POST", "project_followers", { workspace_id: ws, project_id: p }));
  await add(max, { project_id: p });
  const doc = { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "Waiting for copy" }] }] };
  const u = await put(max, "project_updates", { project_id: p, health: "at_risk", doc });
  assert.deepEqual([u.progress, u.body], [{ total: 1, done: 0, late: 0 }, "Waiting for copy"]);
  const n = await all(mia, `notices?project_id=eq.${p}&select=kind,data,actor_id`);
  assert.deepEqual(n, [{ kind: "update", data: { health: "at_risk", text: "Waiting for copy" }, actor_id: max.id }]);
  assert.equal((await all(max, `notices?project_id=eq.${p}`)).length, 0);
  assert.deepEqual(good(await rpc(mia, "project_health", { p_ws: ws })).find((x) => x.project_id === p).health, "at_risk");
  assert.equal(good(await api(mia, "PATCH", `project_updates?id=eq.${u.id}`, { health: "on_track" })).length, 0);
  assert.equal(good(await api(max, "PATCH", `project_updates?id=eq.${u.id}`, { health: "on_track" }))[0].progress.total, 1);
  bad(await api(max, "POST", "project_updates", { workspace_id: ws, project_id: p, health: "on_track", progress: { total: 99 } }));
  good(await set(ana, "project", p, "private", true));
  assert.equal((await all(mia, `notices?project_id=eq.${p}`)).length, 0);
});

test("a private project's plans are closed to everyone else", async () => {
  const p = await project(max, "Closed plans", { p_private: true });
  const c = await put(max, "cycles", { project_id: p, start_on: today, end_on: day(3) });
  await tick(day(1));
  const rows = { modules: { name: "M" }, milestones: { name: "S" }, task_repeats: { every: "day", start_on: today, data: { title: "x" } }, project_updates: { health: "on_track" }, project_links: { url: "https://example.com" }, project_files: { name: "a.txt", data: "aGk=" }, task_templates: { name: "T", data: { title: "x" } } };
  for (const [t, body] of Object.entries(rows)) {
    await put(max, t, { project_id: p, ...body });
    for (const who of [mia, ben]) {
      assert.deepEqual(await all(who, `${t}?project_id=eq.${p}&select=id`), [], t);
      bad(await api(who, "POST", t, { workspace_id: ws, project_id: p, ...body, ...(body.name ? { name: "Other" } : {}) }));
    }
    assert.equal((await all(ana, `${t}?project_id=eq.${p}&select=id`)).length, 1, t);
  }
  assert.deepEqual([await all(mia, `cycles?id=eq.${c.id}`), await all(mia, `cycle_days?cycle_id=eq.${c.id}`)], [[], []]);
  assert.equal((await all(max, `cycle_days?cycle_id=eq.${c.id}`)).length, 1);
  bad(await rpc(mia, "cycle_end", { p_cycle: c.id }), /not found/);
  assert.deepEqual(good(await rpc(mia, "plan_progress", { p_ws: ws, p_project: p })), []);
  for (const [fn, body] of [["plan_tick", { p_now: new Date().toISOString() }], ["project_picture", { p_project: p, p_tasks: true, p_pictures: true }], ["seed_task", { p_project: p, s: { title: "x" }, p_day: today }], ["project_fill", { p_project: p, d: {}, p_start: today }]]) bad(await rpc(mia, fn, body));
});

test("nothing one agency saves can stop the planning job for the others", async () => {
  const p = await project(ana, "Stuck");
  for (const on of ["-infinity", "0002-01-01", "9999-01-01"]) bad(await set(ana, "project", p, "cycle_from", on));
  bad(await api(ana, "PATCH", `workspaces?id=eq.${ws}`, { timezone: "Nope/Nope" }), /time zone/);
  good(await api(ana, "PATCH", `workspaces?id=eq.${ws}`, { timezone: "America/New_York" }));
  bad(await api(ana, "POST", "task_repeats", { workspace_id: ws, project_id: p, every: "day", start_on: "0002-01-01", data: { title: "Old" } }));
  // A first day long ago is quick too.
  good(await set(ana, "project", p, "parts", ["cycles"]));
  good(await set(ana, "project", p, "cycle_from", "2000-01-03"));
  good(await set(ana, "project", p, "cycle_every", "week"));
  const made = await all(ana, `cycles?project_id=eq.${p}&select=start_on,end_on&order=start_on`);
  assert.equal(made.length, 2);
  assert.ok(made[0].start_on <= today && made[0].end_on >= today && made[1].start_on === day(1, made[0].end_on));
  assert.equal(new Date(`${made[0].start_on}T12:00:00Z`).getUTCDay(), 1);
});

test("the days before a cycle added by hand are filled, up to it", async () => {
  const p = await project(ana, "Gap");
  await put(ana, "cycles", { project_id: p, name: "Launch", start_on: day(10), end_on: day(20) });
  good(await set(ana, "project", p, "parts", ["cycles"]));
  good(await set(ana, "project", p, "cycle_from", today));
  good(await set(ana, "project", p, "cycle_every", "week"));
  const list = () => all(ana, `cycles?project_id=eq.${p}&select=start_on,end_on&order=start_on`);
  assert.deepEqual(await list(), [[0, 6], [7, 9], [10, 20]].map(([a, b]) => ({ start_on: day(a), end_on: day(b) })));
  await tick(day(11));
  assert.deepEqual((await list()).at(-1), { start_on: day(21), end_on: day(27) });
  // On hold makes none, and starting again does at once.
  const q = await project(ana, "Held");
  good(await set(ana, "project", q, "status", "hold"));
  good(await set(ana, "project", q, "parts", ["cycles"]));
  good(await set(ana, "project", q, "cycle_from", today));
  good(await set(ana, "project", q, "cycle_every", "week"));
  assert.equal((await all(ana, `cycles?project_id=eq.${q}&select=id`)).length, 0);
  good(await set(ana, "project", q, "status", "active"));
  assert.equal((await all(ana, `cycles?project_id=eq.${q}&select=id`)).length, 2);
});

test("names in a private project don't show in what's refused", async () => {
  const p = good(await rpc(ana, "project_create", { p_ws: ws, p_name: "Hidden plans", p_private: true }));
  await put(ana, "cycles", { project_id: p, name: "Fire Bob", start_on: today, end_on: day(6) });
  await put(ana, "modules", { project_id: p, name: "Secret" });
  await put(ana, "milestones", { project_id: p, name: "Secret", due_on: day(6) });
  for (const who of [mia, ben]) {
    bad(await api(who, "POST", "cycles", { workspace_id: ws, project_id: p, start_on: today, end_on: day(2) }), /^Project not found$/);
    bad(await api(who, "POST", "modules", { workspace_id: ws, project_id: p, name: "Secret" }), /^Project not found$/);
    bad(await api(who, "POST", "milestones", { workspace_id: ws, project_id: p, name: "Secret", due_on: day(6) }), /^Project not found$/);
  }
});

test("a task for each cycle is made once, also when the cycle's first day moves, and not for one on hold", async () => {
  const p = await project(ana, "Each");
  const r = await put(ana, "task_repeats", { project_id: p, every: "cycle", start_on: today, data: { title: "Plan" } });
  const c = await put(ana, "cycles", { project_id: p, start_on: day(1), end_on: day(9) });
  const made = () => all(ana, `tasks?project_id=eq.${p}&select=id`).then((l) => l.length);
  await tick(day(1));
  assert.equal(await made(), 1);
  good(await api(ana, "PATCH", `cycles?id=eq.${c.id}`, { start_on: day(2) }));
  await tick(day(3));
  assert.equal(await made(), 1);
  await put(ana, "cycles", { project_id: p, start_on: day(10), end_on: day(12) });
  good(await set(ana, "project", p, "status", "hold"));
  await tick(day(10));
  good(await set(ana, "project", p, "status", "active"));
  await tick(day(11));
  assert.equal(await made(), 1);
  assert.equal((await one(ana, `task_repeats?id=eq.${r.id}&select=problem`)).problem, null);
});

test("a copy keeps the last day of a repeat and places on the board, leaves out cancelled tasks, and works with a due date that's past", async () => {
  const p = await project(ana, "Original");
  good(await set(ana, "project", p, "due_on", day(-1)));
  const [a, b] = [await add(ana, { project_id: p, title: "Kept" }), await add(ana, { project_id: p, title: "Dropped" })];
  const child = await add(ana, { project_id: p, title: "Child", parent_id: b.id });
  good(await rpc(ana, "project_states_save", { p_project: p, p_states: [...(await states(p)), { name: "Cancelled", kind: "cancelled" }] }));
  const cancelled = (await states(p)).find((s) => s.kind === "cancelled");
  good(await set(ana, "task", b.id, "state_id", cancelled.id));
  good(await rpc(ana, "set_board_positions", { p_ws: ws, p_object: "task", p_items: [{ id: a.id, position: 42 }] }));
  await put(ana, "task_repeats", { project_id: p, every: "day", start_on: day(1), until_on: day(5), data: { title: "Daily" } });
  const copy = good(await rpc(ana, "project_make", { p_ws: ws, p_name: "Again", p_copy: p, p_start: day(10) }));
  const tasks = await all(ana, `tasks?project_id=eq.${copy}&select=title,parent_id,board_position&order=title`);
  assert.deepEqual(tasks.map((t) => [t.title, t.parent_id]), [["Child", null], ["Kept", null]]);
  assert.equal(tasks[1].board_position, 42);
  const r = await one(ana, `task_repeats?project_id=eq.${copy}&select=start_on,until_on`);
  assert.deepEqual([r.start_on, r.until_on], [day(12), day(16)]);
  assert.ok(child);
});

test("repeating work for someone who left goes to whoever takes new tasks, then the lead, and the lead hears of it", async () => {
  const gus = await join("gus"), p = await project(max, "Handed on");
  const plain = await put(max, "task_repeats", { project_id: p, every: "day", start_on: day(1), data: { title: "Report", assignees: [gus.id], subs: [{ title: "Numbers", assignees: [gus.id] }, { title: "Nobody's" }] } });
  await put(max, "task_repeats", { project_id: p, every: "day", start_on: day(1), data: { title: "Shared", assignees: [gus.id, mia.id] } });
  await put(max, "task_repeats", { project_id: p, every: "day", start_on: day(1), data: { title: "Open to all" } });
  good(await rpc(ana, "member_remove", { p_ws: ws, p_user: gus.id }));
  const [n] = await all(max, `notices?project_id=eq.${p}&kind=eq.repeat&select=data`);
  assert.deepEqual(n.data, { gone: gus.email, n: 2, text: "Report" });
  await tick(day(1));
  const who = async () => Object.fromEntries((await all(ana, `tasks?project_id=eq.${p}&repeat_on=eq.${on}&select=title,assignees`)).map((t) => [t.title, t.assignees]));
  let on = day(1);
  const lead = (await one(ana, `projects?id=eq.${p}&select=lead_id`)).lead_id;
  assert.deepEqual(await who(), { Report: [lead], Shared: [mia.id], "Open to all": [] });
  assert.deepEqual((await one(ana, `tasks?project_id=eq.${p}&title=eq.Numbers&select=assignees`)).assignees, [lead]);
  assert.deepEqual((await one(ana, `tasks?project_id=eq.${p}&title=eq.Nobody's&select=assignees`)).assignees, []);
  good(await set(ana, "project", p, "default_assignee", mia.id));
  on = day(2);
  await tick(on);
  assert.deepEqual((await who()).Report, [mia.id]);
  assert.ok(plain.id);
});

test("a repeating task that couldn't be made tells its lead and its maker, and can be made after all", async () => {
  const p = await project(ana, "Stuck"), lead = (await one(ana, `projects?id=eq.${p}&select=lead_id`)).lead_id;
  const r = await put(mia, "task_repeats", { project_id: p, every: "day", start_on: day(1), data: { title: "Weekly mail", labels: ["One too many"] } });
  assert.equal(good(await rpc(mia, "repeat_make", { p_id: r.id })), null, "nothing was missed");
  // Full up with labels, so the one it brings can't be made.
  good(await api(admin, "POST", "task_labels", Array.from({ length: 300 }, (_, i) => ({ workspace_id: ws, project_id: p, name: `L${i}`, color: "sky", position: i }))));
  await tick(day(1));
  assert.match((await one(mia, `task_repeats?id=eq.${r.id}`)).problem, /300 labels/);
  for (const who of [{ id: lead, token: ana.token }, mia]) assert.deepEqual((await all(who, `notices?project_id=eq.${p}&kind=eq.repeat&user_id=eq.${who.id}&select=data`)).map((n) => n.data.title), ["Weekly mail"]);
  bad(await rpc(mia, "repeat_make", { p_id: r.id }), /300 labels/);
  bad(await rpc(ben, "repeat_make", { p_id: r.id }), /gone/);
  good(await api(admin, "DELETE", `task_labels?project_id=eq.${p}&name=eq.L1`));
  const made = await Promise.all([0, 1].map(() => rpc(mia, "repeat_make", { p_id: r.id })));
  made.forEach(good);
  const t = await all(mia, `tasks?project_id=eq.${p}&select=id,repeat_on`);
  assert.deepEqual(t.map((x) => x.repeat_on), [day(1)], "once, for the day it was meant for");
  assert.equal((await one(mia, `task_repeats?id=eq.${r.id}`)).problem, null);
});

test("saved numbers of a cycle and an update leave hidden tasks out", async () => {
  const p = await project(ana, "Numbers");
  const [a, b] = [await put(ana, "cycles", { project_id: p, start_on: today, end_on: day(6) }), await put(ana, "cycles", { project_id: p, start_on: day(7), end_on: day(9) })];
  await add(ana, { project_id: p, cycle_id: a.id, estimate: 2 });
  const secret = await add(ana, { project_id: p, cycle_id: a.id, estimate: 5 });
  good(await api(ana, "PATCH", `tasks?id=eq.${secret.id}&select=id`, { private: true }));
  const u = await put(ana, "project_updates", { project_id: p, health: "on_track", doc: { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "Fine" }] }] } });
  assert.equal(u.progress.total, 1);
  assert.equal(good(await rpc(ana, "cycle_end", { p_cycle: a.id, p_to: b.id })), 1, "the number doesn't tell of it either");
  const { result } = await one(max, `cycles?id=eq.${a.id}`);
  assert.deepEqual([result.total, result.work, result.moved], [1, 2, 1]);
  assert.deepEqual((await all(max, `cycle_days?cycle_id=eq.${a.id}&select=total,work`)).at(-1), { total: 1, work: 2 });
  assert.equal((await one(ana, `tasks?id=eq.${secret.id}`)).cycle_id, b.id, "it still goes along");
});

test("a template counts only the tasks it keeps", async () => {
  const p = await project(ana, "Long past"), st = await states(p);
  let gone = st.find((s) => s.kind === "cancelled");
  if (!gone) { good(await rpc(ana, "project_states_save", { p_project: p, p_states: [...st, { name: "Dropped", kind: "cancelled" }] })); gone = (await states(p)).find((s) => s.kind === "cancelled"); }
  await add(ana, { project_id: p, title: "Kept" });
  for (let i = 0; i < 2; i++) good(await api(ana, "POST", "tasks?select=id", Array.from({ length: 500 }, (_, n) => ({ workspace_id: ws, project_id: p, title: `No ${i}-${n}`, state_id: gone.id }))));
  good(await rpc(ana, "project_template_save", { p_project: p, p_name: "From a long past" }));
  const copy = good(await rpc(ana, "project_make", { p_ws: ws, p_name: "Fresh", p_copy: p }));
  assert.deepEqual((await all(ana, `tasks?project_id=eq.${copy}&select=title`)).map((t) => t.title), ["Kept"]);
});
