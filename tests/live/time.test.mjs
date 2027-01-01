// Time: what people log, one timer each, who may change what, and that logged time never gets lost.
import assert from "node:assert/strict";
import { test } from "node:test";
import { admin, ana, api, ben, person, rpc, ws } from "./kit.mjs";

const good = (r) => (assert.ok(r.ok, JSON.stringify(r.data)), r.data);
const bad = (r, why) => { assert.equal(r.ok, false, JSON.stringify(r.data)); if (why) assert.match(r.data?.message ?? "", why); };
const join = async (name) => {
  const p = await person(name);
  good(await rpc(p, "invite_accept", { p_token: good(await rpc(ana, "invite_create", { p_ws: ws, p_email: p.email, p_role: "member" })) }));
  return p;
};
// It's about six in the evening where this agency is, so a timer of a few hours is all from today whenever this runs.
const ahead = ((18 - new Date().getUTCHours() + 36) % 24) - 12, zone = `Etc/GMT${ahead < 0 ? "+" : "-"}${Math.abs(ahead)}`;
good(await api(ana, "PATCH", `workspaces?id=eq.${ws}&select=id`, { timezone: zone }));
const today = () => new Intl.DateTimeFormat("en-CA", { timeZone: zone }).format(new Date());
const [max, mia] = await Promise.all([join("max"), join("mia")]);
const project = async (name, more = {}, time = true) => {
  const id = good(await rpc(ana, "project_create", { p_ws: ws, p_name: name, ...more }));
  if (time) good(await rpc(ana, "update_record", { p_type: "project", p_id: id, p_key: "parts", p_value: ["time"] }));
  return id;
};
const add = async (project_id, title = "Task") => good(await api(ana, "POST", "tasks?select=id", { workspace_id: ws, project_id, title }))[0].id;
const log = (who, task_id, more = {}) => api(who, "POST", "time_entries?select=*", { workspace_id: ws, task_id, day: today(), minutes: 30, ...more });
const entries = async (who, q = "") => good(await api(who, "GET", `time_entries?select=*&order=created_at${q}`));
const day = (n) => new Date(Date.parse(`${today()}T12:00:00Z`) + n * 864e5).toISOString().slice(0, 10);
/** As if the timer had been running since then. */
const ago = async (who, minutes) => good(await api(admin, "PATCH", `timers?user_id=eq.${who.id}&workspace_id=eq.${ws}&select=task_id`, { since: new Date(Date.now() - minutes * 6e4).toISOString() }));

test("time is logged by the person on it, in projects that use it, up to today", async () => {
  const [p, off] = [await project("Site"), await project("No time", {}, false)];
  const t = await add(p, "Home page");
  const [e] = good(await log(max, t, { note: "  Header  " }));
  assert.deepEqual([e.user_id, e.project_id, e.title, e.note, e.billable, e.person], [max.id, p, "Home page", "Header", true, max.email]);
  bad(await log(max, await add(off)), /Time is off/);
  bad(await log(max, t, { day: day(1) }), /day to come/);
  for (const minutes of [0, 1441]) bad(await log(max, t, { minutes }));
  bad(await log(max, t, { user_id: mia.id }));
  bad(await log(max, t, { project_id: off }));
  const loose = good(await api(max, "POST", "tasks?select=id", { workspace_id: ws, title: "Mine" }))[0].id;
  bad(await log(max, loose), /in a project/);
  const seen = good(await api(max, "GET", `task_events?task_id=eq.${t}&field=eq.time&select=now,actor_id`));
  assert.deepEqual(seen, [{ now: 30, actor_id: max.id }]);
  assert.deepEqual(good(await rpc(max, "time_by_task", { p_ws: ws, p_project: p })), [{ task_id: t, minutes: 30 }]);
});

test("people change their own entries, admins everyone's, and an archived project stays as it is", async () => {
  const p = await project("Rights"), t = await add(p);
  const [e] = good(await log(max, t));
  assert.deepEqual(good(await api(mia, "PATCH", `time_entries?id=eq.${e.id}&select=id`, { minutes: 5 })), []);
  assert.deepEqual(good(await api(mia, "DELETE", `time_entries?id=eq.${e.id}&select=id`)), []);
  assert.equal(good(await api(max, "PATCH", `time_entries?id=eq.${e.id}&select=*`, { minutes: 45, billable: false }))[0].minutes, 45);
  assert.equal(good(await api(ana, "PATCH", `time_entries?id=eq.${e.id}&select=*`, { minutes: 50 }))[0].user_id, max.id);
  bad(await api(max, "PATCH", `time_entries?id=eq.${e.id}`, { user_id: mia.id }));
  bad(await api(max, "PATCH", `time_entries?id=eq.${e.id}`, { day: day(2) }), /day to come/);
  good(await rpc(ana, "update_record", { p_type: "project", p_id: p, p_key: "archived_at", p_value: new Date().toISOString() }));
  bad(await api(max, "PATCH", `time_entries?id=eq.${e.id}`, { minutes: 10 }), /archived/);
  bad(await api(max, "DELETE", `time_entries?id=eq.${e.id}`), /archived/);
  bad(await log(max, t), /archived/);
  bad(await rpc(max, "timer_start", { p_task: t }), /archived/);
});

test("a private project's time is for its members, and nothing reaches another agency", async () => {
  const p = await project("Secret", { p_private: true }), t = await add(p);
  good(await log(ana, t));
  for (const who of [max, ben]) {
    assert.deepEqual(await entries(who, `&project_id=eq.${p}`), []);
    bad(await log(who, t));
    bad(await rpc(who, "timer_start", { p_task: t }));
    assert.deepEqual(good(await rpc(who, "time_sums", { p_ws: ws, p_from: day(-1), p_to: day(1), p_project: p })), []);
  }
  bad(await api(ben, "POST", "timers", { workspace_id: ws, task_id: t, day: today() }));
  bad(await rpc(ben, "timer_start", { p_task: t }));
  assert.equal(good(await rpc(ben, "timer_now", { p_ws: ws })), null);
});

test("one timer runs for each person: it pauses, goes on, and the next one logs the last", async () => {
  const p = await project("Timer"), [a, b] = [await add(p, "First"), await add(p, "Second")];
  assert.equal(good(await rpc(max, "timer_start", { p_task: a })), null);
  await ago(max, 10);
  good(await rpc(max, "timer_pause", { p_ws: ws }));
  let now = good(await rpc(max, "timer_now", { p_ws: ws }));
  assert.deepEqual([now.title, now.running, now.key, Math.round(now.seconds / 60)], ["First", false, "TIM", 10]);
  good(await rpc(max, "timer_start", { p_task: a }));
  await ago(max, 5);
  now = good(await rpc(max, "timer_now", { p_ws: ws }));
  assert.deepEqual([now.running, Math.round(now.seconds / 60)], [true, 15]);
  // Another person times the same task without touching this one.
  good(await rpc(mia, "timer_start", { p_task: a }));
  assert.equal(good(await rpc(max, "timer_start", { p_task: b })), 15);
  assert.deepEqual((await entries(max, `&project_id=eq.${p}`)).map((e) => [e.title, e.minutes, e.user_id]), [["First", 15, max.id]]);
  assert.equal(good(await rpc(max, "timer_log", { p_ws: ws, p_minutes: 25, p_note: "Fixed by hand", p_billable: false })), 25);
  assert.equal(good(await rpc(max, "timer_log", { p_ws: ws, p_minutes: 25, p_note: null, p_billable: null })), null, "logged once");
  const last = (await entries(max, `&project_id=eq.${p}`)).at(-1);
  assert.deepEqual([last.title, last.minutes, last.note, last.billable], ["Second", 25, "Fixed by hand", false]);
  // Under a minute leaves nothing behind.
  assert.equal(good(await rpc(mia, "timer_log", { p_ws: ws, p_minutes: null, p_note: null, p_billable: null })), 0);
  assert.equal(good(await rpc(mia, "timer_now", { p_ws: ws })), null);
  good(await rpc(mia, "timer_start", { p_task: b }));
  good(await rpc(mia, "timer_discard", { p_ws: ws }));
  assert.equal((await entries(mia, `&user_id=eq.${mia.id}`)).length, 0);
});

test("two timers started at once leave one, and no time is lost", async () => {
  const p = await project("Race"), tasks = await Promise.all([1, 2, 3, 4].map((n) => add(p, `Race ${n}`)));
  good(await rpc(max, "timer_start", { p_task: tasks[0] }));
  await ago(max, 20);
  const got = await Promise.all(tasks.slice(1).map((t) => rpc(max, "timer_start", { p_task: t })));
  got.forEach(good);
  assert.deepEqual((await entries(max, `&project_id=eq.${p}`)).map((e) => e.minutes), [20]);
  assert.equal(good(await api(max, "GET", "timers?select=task_id")).length, 1);
  await ago(max, 30);
  const logged = await Promise.all([0, 1, 2].map(() => rpc(max, "timer_log", { p_ws: ws, p_minutes: null, p_note: null, p_billable: null })));
  assert.deepEqual(logged.map((r) => good(r)).filter((n) => n != null), [30]);
});

test("a timer keeps what it counted when the task was archived or the part turned off", async () => {
  const p = await project("Kept"), t = await add(p);
  good(await rpc(max, "timer_start", { p_task: t }));
  await ago(max, 12);
  good(await rpc(ana, "update_record", { p_type: "project", p_id: p, p_key: "parts", p_value: [] }));
  assert.equal(good(await rpc(max, "timer_log", { p_ws: ws, p_minutes: null, p_note: null, p_billable: null })), 12);
});

test("time moves with its task, outlives it, and keeps its project from being deleted", async () => {
  const [p, q] = [await project("From"), await project("To")], t = await add(p, "Moves");
  good(await log(max, t));
  good(await rpc(ana, "update_record", { p_type: "task", p_id: t, p_key: "project_id", p_value: q }));
  assert.equal((await entries(ana, `&task_id=eq.${t}`))[0].project_id, q);
  good(await api(ana, "DELETE", `projects?id=eq.${p}`));
  bad(await api(ana, "DELETE", `projects?id=eq.${q}`), /only be archived/);
  bad(await rpc(ana, "delete_records", { p_type: "project", p_ids: [q] }), /only be archived/);
  good(await rpc(ana, "delete_records", { p_type: "task", p_ids: [t] }));
  good(await api(admin, "DELETE", `tasks?id=eq.${t}`));
  const [e] = await entries(ana, `&project_id=eq.${q}`);
  assert.deepEqual([e.task_id, e.title, e.minutes], [null, "Moves", 30]);
  // It can still be put right.
  assert.equal(good(await api(max, "PATCH", `time_entries?id=eq.${e.id}&select=minutes`, { minutes: 40 }))[0].minutes, 40);
});

test("a period adds up every entry, also with more than a thousand", async () => {
  const p = await project("Many"), t = await add(p);
  const rows = Array.from({ length: 1200 }, (_, i) => ({ workspace_id: ws, task_id: t, day: day(-(i % 3)), minutes: 10, billable: i % 2 === 0 }));
  good(await api(max, "POST", "time_entries", rows));
  const sums = good(await rpc(ana, "time_sums", { p_ws: ws, p_from: day(-2), p_to: today(), p_project: p }));
  assert.equal(sums.length, 3);
  assert.equal(sums.reduce((n, s) => n + s.minutes, 0), 12000);
  assert.equal(sums.reduce((n, s) => n + s.billable, 0), 6000);
  assert.equal(good(await rpc(ana, "time_sums", { p_ws: ws, p_from: today(), p_to: today(), p_project: p }))[0].minutes, 4000);
});

test("someone who leaves keeps their name on what they logged, and the timer they left running is logged first", async () => {
  const [leo, kim, lou] = await Promise.all([join("leo"), join("kim"), join("lou")]), p = await project("Left"), t = await add(p);
  const of = async (who) => (await entries(ana, `&project_id=eq.${p}&user_id=eq.${who.id}`)).map((e) => [e.minutes, e.day, e.person, e.billable]);
  good(await log(leo, t));
  good(await rpc(leo, "timer_start", { p_task: t }));
  await ago(leo, 300);
  good(await rpc(ana, "member_remove", { p_ws: ws, p_user: leo.id }));
  assert.deepEqual(await of(leo), [[30, today(), leo.email, true], [300, today(), leo.email, true]]);
  const notes = async (who) => (await entries(ana, `&project_id=eq.${p}&user_id=eq.${who.id}&note=neq.`)).map((e) => e.note);
  assert.match((await notes(leo))[0], /when they left the team. Please check/);
  assert.deepEqual(good(await api(ana, "GET", `task_events?task_id=eq.${t}&field=eq.time&now=eq.300&select=actor_id`)), [{ actor_id: leo.id }], "theirs, and not of who removed them");
  assert.deepEqual(await entries(leo), []);
  assert.deepEqual(good(await api(admin, "GET", `timers?user_id=eq.${leo.id}&select=task_id`)), []);
  // One that ran on since days ago counts 8 hours, and says so.
  good(await rpc(kim, "timer_start", { p_task: t }));
  await ago(kim, 62 * 60);
  good(await rpc(ana, "member_leave", { p_ws: ws, p_user: kim.id }));
  assert.equal((await of(kim)).reduce((n, [m]) => n + m, 0), 480);
  assert.match((await notes(kim))[0], /had counted 62 hours, so 8 were logged/);
  // Leaving by yourself is the same, and under a minute leaves nothing.
  good(await rpc(lou, "timer_start", { p_task: t }));
  good(await rpc(lou, "member_remove", { p_ws: ws, p_user: lou.id }));
  assert.deepEqual(await of(lou), []);
});

test("a timer that ran for 8 hours isn't logged by starting the next one", async () => {
  const p = await project("Forgotten"), [a, b] = [await add(p, "Friday"), await add(p, "Monday")];
  good(await rpc(max, "timer_start", { p_task: a }));
  await ago(max, 62 * 60);
  const no = await rpc(max, "timer_start", { p_task: b });
  bad(no, /counted 62 hours. Stop it first/);
  assert.equal(no.data.hint, "check_timer");
  assert.equal(good(await rpc(max, "timer_now", { p_ws: ws })).title, "Friday");
  assert.deepEqual(await entries(max, `&project_id=eq.${p}`), []);
  // Going on with the same one is fine. Once it's checked, the next one starts.
  good(await rpc(max, "timer_start", { p_task: a }));
  assert.equal(good(await rpc(max, "timer_log", { p_ws: ws, p_minutes: 120, p_note: null, p_billable: null, p_task: a })), 120);
  good(await rpc(max, "timer_start", { p_task: b }));
  await ago(max, 7 * 60);
  assert.equal(good(await rpc(max, "timer_start", { p_task: a })), 420);
  good(await rpc(max, "timer_discard", { p_ws: ws }));
});

test("time is logged on the days it was worked", async () => {
  const p = await project("Days"), t = await add(p);
  const days = async () => { const e = await entries(max, `&project_id=eq.${p}&order=day`); good(await api(ana, "DELETE", `time_entries?project_id=eq.${p}&select=id`)); return e.map((x) => [x.day, x.minutes]).sort(); };
  const set = async (more) => good(await api(admin, "PATCH", `timers?user_id=eq.${max.id}&workspace_id=eq.${ws}&select=day`, more));
  const log_ = async (p_minutes = null) => good(await rpc(max, "timer_log", { p_ws: ws, p_minutes, p_note: null, p_billable: null }));
  // Two hours on Friday, paused, and three on Monday.
  const start = async () => {
    good(await rpc(max, "timer_start", { p_task: t }));
    await set({ day: day(-3), seconds: 7200, since: new Date(Date.now() - 3 * 36e5).toISOString() });
  };
  await start();
  assert.deepEqual(good(await rpc(max, "timer_now", { p_ws: ws })).days, [day(-3), today()]);
  assert.equal(await log_(), 300);
  assert.deepEqual(await days(), [[day(-3), 120], [today(), 180]]);
  // Paused again in between, it's still known.
  await start();
  good(await rpc(max, "timer_pause", { p_ws: ws }));
  assert.equal(await log_(), 300);
  assert.deepEqual(await days(), [[day(-3), 120], [today(), 180]]);
  // Typed by hand: less takes from the last day, more is added to it.
  await start();
  assert.equal(await log_(150), 150);
  assert.deepEqual(await days(), [[day(-3), 120], [today(), 30]]);
  await start();
  assert.equal(await log_(1700), 1700);
  assert.deepEqual(await days(), [[day(-3), 260], [today(), 1440]]);
  // Worked past midnight.
  good(await rpc(max, "timer_start", { p_task: t }));
  const past = new Date().getUTCMinutes() + 18 * 60;
  await ago(max, past + 90);
  await set({ day: day(-1) });
  const all = await log_(past + 90);
  assert.equal(all, past + 90);
  const [[first, late], [last, rest]] = await days();
  assert.deepEqual([first, last, late + rest], [day(-1), today(), all]);
  assert.ok(Math.abs(late - 90) <= 1, `${late} minutes before midnight`);
  // Days are as long as they were when the clocks change.
  const parts = async (a, b) => good(await rpc(admin, "day_parts", { p_from: a, p_to: b, p_tz: "America/New_York" })).map((d) => [d.day, d.seconds / 3600]);
  assert.deepEqual(await parts("2026-03-07T23:00:00-05:00", "2026-03-09T01:00:00-04:00"), [["2026-03-07", 1], ["2026-03-08", 23], ["2026-03-09", 1]]);
  assert.deepEqual(await parts("2026-10-31T22:00:00-04:00", "2026-11-02T00:00:00-05:00"), [["2026-10-31", 2], ["2026-11-01", 25]]);
});

const stop = (who, more = {}) => rpc(who, "timer_log", { p_ws: ws, p_minutes: null, p_note: null, p_billable: null, ...more });

test("a timer's time is kept when its task leaves the project", async () => {
  const p = await project("Leaves"), t = await add(p, "Goes loose");
  good(await rpc(max, "timer_start", { p_task: t }));
  await ago(max, 90);
  good(await rpc(ana, "update_record", { p_type: "task", p_id: t, p_key: "project_id", p_value: null }));
  assert.equal(good(await stop(max, { p_minutes: 90 })), 90);
  assert.deepEqual((await entries(max, `&project_id=eq.${p}`)).map((e) => e.minutes), [90]);
  const [q, r] = [await project("Before"), await project("After")], u = await add(q);
  good(await rpc(max, "timer_start", { p_task: u }));
  await ago(max, 7);
  good(await rpc(ana, "update_record", { p_type: "task", p_id: u, p_key: "project_id", p_value: r }));
  assert.equal(good(await stop(max)), 7);
  assert.equal((await entries(max, `&project_id=eq.${r}`)).length, 1);
});

test("an old Stop window leaves another task's timer alone", async () => {
  const p = await project("Old window"), [a, b] = [await add(p, "One"), await add(p, "Two")];
  good(await rpc(max, "timer_start", { p_task: a }));
  await ago(max, 9);
  good(await rpc(max, "timer_start", { p_task: b }));
  assert.equal(good(await stop(max, { p_minutes: 9, p_task: a })), null);
  good(await rpc(max, "timer_discard", { p_ws: ws, p_task: a }));
  good(await rpc(max, "timer_pause", { p_ws: ws, p_task: a }));
  const now = good(await rpc(max, "timer_now", { p_ws: ws }));
  assert.deepEqual([now.title, now.running], ["Two", true]);
  assert.equal((await entries(max, `&project_id=eq.${p}`)).length, 1);
  good(await rpc(max, "timer_discard", { p_ws: ws, p_task: b }));
  assert.equal(good(await rpc(max, "timer_now", { p_ws: ws })), null);
});

test("deleting a task for good logs the timers on it, and a project with one stays", async () => {
  const p = await project("Purged"), t = await add(p, "Purged task");
  good(await rpc(max, "timer_start", { p_task: t }));
  await ago(max, 33);
  bad(await api(ana, "DELETE", `projects?id=eq.${p}`), /timer is on/);
  good(await rpc(ana, "delete_records", { p_type: "task", p_ids: [t] }));
  good(await api(admin, "DELETE", `tasks?id=eq.${t}`));
  assert.deepEqual((await entries(ana, `&project_id=eq.${p}`)).map((e) => [e.title, e.minutes, e.user_id, e.task_id]), [["Purged task", 33, max.id, null]]);
  assert.equal(good(await rpc(max, "timer_now", { p_ws: ws })), null);
});

test("logging while the task moves leaves the time where the task is", async () => {
  const [p, q] = [await project("Here"), await project("There")];
  await Promise.all(Array.from({ length: 6 }, async () => {
    const t = await add(p);
    const [a, b] = await Promise.all([log(max, t), rpc(ana, "update_record", { p_type: "task", p_id: t, p_key: "project_id", p_value: q })]);
    good(a); good(b);
    assert.equal((await entries(ana, `&task_id=eq.${t}`))[0].project_id, q);
  }));
});

test("nothing is said about a task that isn't open to someone", async () => {
  const p = await project("Quiet", { p_private: true }, false), t = await add(p);
  bad(await log(max, t), /This task is gone/);
  bad(await log(max, crypto.randomUUID()), /This task is gone/);
});

test("deleting an agency takes its time and timers along", async () => {
  const eve = await person("eve");
  const id = good(await rpc(eve, "create_workspace", { p_name: "Short lived", p_timezone: "America/New_York" }));
  const p = good(await rpc(eve, "project_create", { p_ws: id, p_name: "Gone" }));
  good(await rpc(eve, "update_record", { p_type: "project", p_id: p, p_key: "parts", p_value: ["time"] }));
  const t = good(await api(eve, "POST", "tasks?select=id", { workspace_id: id, project_id: p, title: "T" }))[0].id;
  good(await api(eve, "POST", "time_entries", { workspace_id: id, task_id: t, day: today(), minutes: 30 }));
  good(await rpc(eve, "timer_start", { p_task: t }));
  good(await api(admin, "PATCH", `timers?user_id=eq.${eve.id}`, { since: new Date(Date.now() - 6e5).toISOString() }));
  good(await api(admin, "DELETE", `workspaces?id=eq.${id}`));
  assert.deepEqual(good(await api(admin, "GET", `time_entries?workspace_id=eq.${id}&select=id`)), []);
});
