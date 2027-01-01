// Clients: what a project's page, a guest and a stranger get, requests and their answers, and tasks from a paid quote.
// Run with: npm run test:clients
import assert from "node:assert/strict";
import { test } from "node:test";
import { admin, ana, api, APP, ben, client, connect, line, person, rpc, signed, today, ws } from "./kit.mjs";

const good = (r) => (assert.ok(r.ok, JSON.stringify(r.data)), r.data);
const bad = (r, why) => { assert.equal(r.ok, false, JSON.stringify(r.data)); if (why) assert.match(r.data?.message ?? "", why); };
const get = async (who, path) => good(await api(who, "GET", path));
const set = async (type, id, key, value, who = ana) => good(await rpc(who, "update_record", { p_type: type, p_id: id, p_key: key, p_value: value }));
const join = async (name, role = "member") => {
  const p = await person(name);
  good(await rpc(p, "invite_accept", { p_token: good(await rpc(ana, "invite_create", { p_ws: ws, p_email: p.email, p_role: role })) }));
  return p;
};
good(await rpc(admin, "mail_switch", { p_on: true }));
await connect({});
const max = await join("max");
const project = async (name, more = {}, parts = ["requests"]) => {
  const id = good(await rpc(ana, "project_create", { p_ws: ws, p_name: name, ...more }));
  await set("project", id, "parts", parts);
  return id;
};
const share = async (id, d = { on: true }, who = ana) => good(await rpc(who, "project_share_set", { p_project: id, d }));
const add = async (project_id, title, more = {}) => good(await api(ana, "POST", "tasks?select=id", { workspace_id: ws, project_id, title, ...more }))[0].id;
const see = async (token) => good(await rpc(null, "client_open", { p_token: token }));
const ask = (token, d = {}, ip = null) => rpc(admin, "client_ask", { p_token: token, d: { title: "New banner", body: "For spring", name: "Rosa", email: "rosa@client.test", once: crypto.randomUUID(), ...d }, p_ip: ip });
const mailTo = (to, kind) => get(admin, `emails?to_email=eq.${encodeURIComponent(to)}${kind ? `&kind=eq.${kind}` : ""}&select=kind,data,reply_to`);
const answer = (id, p_state, d = {}, who = ana) => rpc(who, "request_answer", { p_id: id, p_state, d });
const run = Date.now();
const last = async (p) => (await get(ana, `requests?project_id=eq.${p}&select=*&order=created_at.desc&limit=1`))[0];
const data = Buffer.from("hello").toString("base64");

test("a client's page is off until the lead turns it on, and shows nothing that's private", async () => {
  const p = await project("Secret rebuild", {}, ["requests", "time", "milestones"]);
  await set("project", p, "description", "Client is slow to pay");
  const shown = await add(p, "Home page", { shared: true, estimate: 7.77, priority: "urgent", description: "Internal words", due_at: "2030-05-06", labels: ["lowmargin"], assignees: [max.id] });
  await add(p, "Hidden task");
  await add(p, "Subtask nobody shared", { parent_id: shown });
  good(await api(ana, "POST", "task_comments", { workspace_id: ws, task_id: shown, body: "They never answer" }));
  good(await api(max, "POST", "task_comments", { workspace_id: ws, task_id: shown, body: "First version is ready, @max@agency.test", shared: true }));
  bad(await rpc(max, "project_share_set", { p_project: p, d: { on: true } }), /lead and admins/);
  const s = await share(p, { on: false });
  assert.equal(await see(s.token), null);
  await share(p);
  const page = await see(s.token);
  assert.deepEqual(Object.keys(page).sort(), ["agency", "asks", "closed", "logo", "progress", "project", "requests", "sees", "talks", "tasks", "today"]);
  assert.deepEqual(page.tasks.map((t) => [Object.keys(t).sort().join(), t.title, t.kind, t.due]), [["comments,done,due,id,kind,title", "Home page", "todo", "2030-05-06"]]);
  assert.deepEqual(page.tasks[0].comments.map((c) => [Object.keys(c).sort().join(), c.body, c.by]), [["at,body,by,id", "First version is ready, @max", null]]);
  assert.deepEqual(page.progress, { done: 0, total: 1 });
  assert.equal(page.talks, false);
  const all = JSON.stringify(page);
  for (const w of ["slow to pay", "Hidden", "Subtask", "never answer", "Internal", "7.77", "urgent", "lowmargin", "example.test", "To do", "Backlog", max.id]) assert.ok(!all.includes(w), w);
  // Replaced, the old link is closed at once. Off, so is the new one.
  const next = await share(p, { renew: true });
  assert.notEqual(next.token, s.token);
  assert.equal(await see(s.token), null);
  assert.equal((await see(next.token)).project, "Secret rebuild");
  bad(await ask(s.token), /closed/);
  await share(p, { on: false });
  assert.equal(await see(next.token), null);
  for (const r of [ask(next.token), rpc(admin, "client_comment", { p_token: next.token, p_task: shown, p_name: "R", p_body: "x", p_ip: null }), rpc(admin, "client_file", { p_token: next.token, p_name: "a.txt", p_data: data, p_ip: null })]) bad(await r, /closed/);
});

test("the functions behind the page can't be called by a stranger or a teammate", async () => {
  const p = await project("Doors"), s = await share(p, { on: true, comments: true });
  for (const who of [null, ben, max]) {
    bad(await rpc(who, "client_ask", { p_token: s.token, d: { title: "x" }, p_ip: null }));
    bad(await rpc(who, "client_comment", { p_token: s.token, p_task: crypto.randomUUID(), p_name: "R", p_body: "x", p_ip: null }));
    bad(await rpc(who, "client_file", { p_token: s.token, p_name: "a", p_data: data, p_ip: null }));
    bad(await rpc(who, "request_mail", { p_key: "a", d: {} }));
    bad(await rpc(who, "request_attach", { p_request: crypto.randomUUID(), p_name: "a", p_data: data }));
    bad(await rpc(who, "quote_fill", { p_quote: crypto.randomUUID() }));
    bad(await rpc(who, "project_new", { p_ws: ws, p_name: "x", p_company: null, p_private: false, p_by: null }));
    bad(await api(who, "POST", "requests", { workspace_id: ws, project_id: p, title: "x", source: "page" }));
    bad(await api(who, "PATCH", `project_shares?project_id=eq.${p}`, { is_on: false }));
  }
  bad(await api(ana, "GET", "project_guests?select=token_hash"));
});

test("a client comments only where that's on, on tasks they can see, and the team hears", async () => {
  const p = await project("Talk"), t = await add(p, "Shown", { shared: true, assignees: [max.id] }), h = await add(p, "Hidden");
  const s = await share(p);
  const say = (task, more = {}) => rpc(admin, "client_comment", { p_token: s.token, p_task: task, p_name: "Rosa", p_body: "Looks good", p_ip: null, ...more });
  bad(await say(t), /Comments are closed/);
  await share(p, { comments: true });
  good(await say(t));
  bad(await say(h), /no longer shared/);
  bad(await say(t, { p_name: " " }), /Name required/);
  bad(await say(t, { p_body: " " }), /Write something/);
  const [c] = await get(ana, `task_comments?task_id=eq.${t}&select=*`);
  assert.deepEqual([c.author_id, c.by_name, c.shared], [null, "Rosa", true]);
  assert.equal((await get(max, `notices?task_id=eq.${t}&kind=eq.comment&select=data`))[0].data.by, "Rosa");
  // Another project can be another client's: what was visible isn't any more, the comments neither.
  const q = await project("Other client"), o = await share(q);
  await set("task", t, "project_id", q);
  assert.deepEqual((await see(o.token)).tasks, []);
  await set("task", t, "shared", true);
  assert.deepEqual((await see(o.token)).tasks.map((x) => x.comments), [[]]);
  bad(await say(t), /no longer shared/);
});

test("a request waits, and becomes a task with its files when it's accepted", async () => {
  const rosa = `rosa-${run}@client.test`;
  const c = await client(), p = await project("Asks", { p_company: c.id }), s = await share(p);
  const file = good(await rpc(admin, "client_file", { p_token: s.token, p_name: "logo.png", p_data: data, p_ip: null }));
  const other = await project("Elsewhere"), so = await share(other);
  const theirs = good(await rpc(admin, "client_file", { p_token: so.token, p_name: "theirs.png", p_data: data, p_ip: null }));
  good(await ask(s.token, { email: rosa, files: [file, theirs] }));
  const r = await last(p);
  assert.deepEqual([r.state, r.source, r.title, r.email], ["waiting", "page", "New banner", rosa]);
  assert.deepEqual((await get(ana, `request_files?request_id=eq.${r.id}&select=name`)), [{ name: "logo.png" }], "not a file of another project");
  assert.equal((await get(ana, `notices?project_id=eq.${p}&kind=eq.request&select=data`))[0].data.by, "Rosa");
  assert.equal((await mailTo(ana.email, "team_request")).filter((m) => m.data.id === r.id).length, 1);
  assert.deepEqual((await mailTo(rosa)).length, 0, "nothing before the answer");
  const task = good(await answer(r.id, "accepted", { title: "Spring banner", priority: "high", assignees: [max.id], shared: true }, max));
  const [t] = await get(ana, `tasks?id=eq.${task}&select=title,description,priority,assignees,shared,owner_id,task_files(name)`);
  assert.deepEqual(t, { title: "Spring banner", description: "For spring", priority: "high", assignees: [max.id], shared: true, owner_id: max.id, task_files: [{ name: "logo.png" }] });
  bad(await answer(r.id, "declined", { reason: "x" }), /already accepted/);
  const [m] = await mailTo(rosa, "request_answered");
  assert.deepEqual([m.data.answer, m.data.token, m.reply_to], ["accepted", s.token, max.email]);
  assert.deepEqual((await see(s.token)).requests.map((x) => [x.title, x.state]), [["New banner", "accepted"]]);
});

test("a request can be put off, declined with a reason, or be the same as a task", async () => {
  const p = await project("Answers"), s = await share(p), t = await add(p, "Private name of the task");
  good(await ask(s.token, { email: "d@client.test" }));
  const r = await last(p);
  bad(await answer(r.id, "declined"), /Reason required/);
  good(await answer(r.id, "waiting", { later_on: "2030-01-01" }));
  assert.equal((await last(p)).later_on, "2030-01-01");
  good(await answer(r.id, "declined", { reason: "Not in this project" }));
  assert.deepEqual((await see(s.token)).requests.map((x) => [x.state, x.reason]), [["declined", "Not in this project"]]);
  good(await answer(r.id, "waiting"));
  assert.deepEqual([(await last(p)).state, (await last(p)).answered_at], ["waiting", null]);
  good(await answer(r.id, "duplicate", { task: t }));
  assert.ok(!JSON.stringify(await see(s.token)).includes("Private name"));
  bad(await answer(r.id, "duplicate", { task: crypto.randomUUID() }), /Task not found/);
  bad(await answer(r.id, "accepted", {}, ben), /not found/);
  // The same one sent twice is there once.
  const once = crypto.randomUUID();
  good(await ask(s.token, { once })); good(await ask(s.token, { once }));
  assert.equal((await get(ana, `requests?project_id=eq.${p}&select=id`)).length, 2);
});

test("requests stop at 20 a day from one place, and where the part is off", async () => {
  const p = await project("Limits"), s = await share(p), ip = `203.0.113.${process.pid % 250}-${Date.now()}`;
  for (let i = 0; i < 20; i++) good(await ask(s.token, {}, ip));
  bad(await ask(s.token, {}, ip), /Daily limit/);
  await set("project", p, "parts", []);
  bad(await ask(s.token), /takes no requests/);
  assert.equal((await see(s.token)).asks, false);
});

test("a private project's requests and guests are for its members", async () => {
  const p = await project("Quiet", { p_private: true }), s = await share(p);
  good(await ask(s.token));
  good(await rpc(ana, "guest_invite", { p_project: p, p_email: "g@client.test", p_role: "guest" }));
  const r = await last(p);
  for (const who of [max, ben]) {
    for (const t of ["requests", "project_shares", "project_guests", "request_files"]) assert.deepEqual(await get(who, `${t}?project_id=eq.${p}&select=workspace_id`), [], t);
    bad(await answer(r.id, "accepted", {}, who), /not found/);
    bad(await rpc(who, "request_add", { p_project: p, d: { title: "x" } }), /not found/);
    bad(await rpc(who, "guest_invite", { p_project: p, p_email: "x@client.test", p_role: "guest" }), /lead and admins/);
  }
});

test("a form's submissions reach the project it names", async () => {
  const p = await project("Form asks");
  const q = { id: "q1", type: "text", label: "What do you need?" };
  const [f] = good(await api(ana, "POST", "forms?select=id", { workspace_id: ws, name: "Change request", key: `k-${Date.now()}`, kind: "lead", draft: { steps: [{ fields: [] }] }, project_id: p }));
  bad(await api(ben, "PATCH", `forms?id=eq.${f.id}`, { project_id: null }).then((r) => ({ ok: r.data?.length > 0, data: r.data })));
  good(await api(admin, "PATCH", `forms?id=eq.${f.id}`, { live: {}, version: 1 }));
  const send = (more = {}) => rpc(admin, "form_submit", { p_form: f.id, p_token: null, p_ip: null, p: { once: crypto.randomUUID(), answers: [{ id: q.id, type: q.type, label: q.label, value: "A new page" }], who: { name: "Leo", email: "leo@client.test" }, ...more } });
  good(await send());
  const r = await last(p);
  assert.deepEqual([r.source, r.title, r.body, r.email], ["form", "Change request: Leo", "What do you need?\nA new page", "leo@client.test"]);
  const spam = good(await send({ spam: "hidden" }));
  assert.equal((await get(ana, `requests?project_id=eq.${p}&select=id`)).length, 1);
  good(await rpc(ana, "form_unspam", { p_id: spam }));
  assert.equal((await get(ana, `requests?project_id=eq.${p}&select=id`)).length, 2);
  // A file reads as its name, not as its id.
  good(await send({ answers: [{ id: "f", type: "file", label: "Brief", value: [`${crypto.randomUUID()}:logo: final.png`, `${crypto.randomUUID()}:b.pdf`] }] }));
  assert.equal((await last(p)).body, "Brief\nlogo: final.png, b.pdf");
  // Off, the form goes on as before.
  await set("project", p, "parts", []);
  good(await send());
  assert.equal((await get(ana, `requests?project_id=eq.${p}&select=id`)).length, 3);
});

test("an email to a project's address is a request, once", async () => {
  const p = await project("By mail"), s = await share(p, { mail: "new" });
  assert.match(s.mail_key, /^[a-z0-9]{16}$/);
  const put = (key, once = "m1") => rpc(admin, "request_mail", { p_key: key, d: { title: "Hello", body: "Text", email: "Rosa@client.test", name: "Rosa", once } });
  const id = good(await put(s.mail_key));
  good(await rpc(admin, "request_attach", { p_request: id, p_name: "a.pdf", p_data: data }));
  assert.equal(good(await put(s.mail_key)), id, "the same one, so files that are missing can still come");
  assert.equal(good(await put("0000000000000000")), null);
  assert.deepEqual([(await last(p)).email, (await get(ana, `request_files?request_id=eq.${id}&select=name`)).length], ["rosa@client.test", 1]);
  const off = await share(p, { mail: "off" });
  assert.equal(off.mail_key, null);
  assert.equal(good(await put(s.mail_key, "m2")), null);
});

test("guests see their projects and nothing else of the agency", async () => {
  const p = await project("For guests"), other = await project("Not for guests");
  const t = await add(p, "Shown", { shared: true }), h = await add(p, "Hidden");
  const [eve, gus] = await Promise.all([person("eve"), person("gus")]);
  const invite = async (who, role) => good(await rpc(ana, "guest_invite", { p_project: p, p_email: who.email.toUpperCase(), p_role: role }));
  const key = await invite(eve, "commenter");
  bad(await rpc(gus, "guest_accept", { p_token: key }), /different email/);
  good(await rpc(eve, "guest_accept", { p_token: key }));
  assert.equal(good(await rpc(eve, "guest_accept", { p_token: key })), good(await rpc(eve, "guest_accept", { p_token: key })), "the email still opens the project");
  bad(await rpc(max, "guest_accept", { p_token: key }), /expired/);
  good(await rpc(gus, "guest_accept", { p_token: await invite(gus, "guest") }));
  bad(await rpc(ana, "guest_invite", { p_project: p, p_email: max.email, p_role: "guest" }), /Already a team member/);
  assert.deepEqual(good(await rpc(eve, "guest_projects", {})).map((x) => x.name), ["For guests"]);
  const page = good(await rpc(eve, "guest_open", { p_project: p }));
  assert.deepEqual([page.tasks.map((x) => x.title), page.talks], [["Shown"], true]);
  assert.equal(good(await rpc(eve, "guest_open", { p_project: other })), null);
  const small = good(await rpc(gus, "guest_open", { p_project: p }));
  assert.deepEqual([small.tasks, small.progress, small.talks, small.asks], [null, null, false, true]);
  good(await rpc(eve, "guest_comment", { p_project: p, p_task: t, p_body: "From Eve" }));
  bad(await rpc(eve, "guest_comment", { p_project: p, p_task: h, p_body: "x" }), /no longer shared/);
  bad(await rpc(gus, "guest_comment", { p_project: p, p_task: t, p_body: "x" }), /no longer shared/);
  const [c] = await get(ana, `task_comments?task_id=eq.${t}&select=author_id,by_name`);
  assert.deepEqual([c.author_id, c.by_name], [null, eve.email.split("@")[0]]);
  const file = good(await rpc(gus, "guest_file", { p_project: p, p_name: "a.txt", p_data: data }));
  good(await rpc(gus, "guest_ask", { p_project: p, d: { title: "Mine", email: "fake@else.test", files: [file], once: crypto.randomUUID() } }));
  assert.equal((await last(p)).email, gus.email, "their own address, whatever they send");
  assert.deepEqual(good(await rpc(eve, "guest_open", { p_project: p })).requests, [], "someone else's request");
  assert.equal(good(await rpc(gus, "guest_open", { p_project: p })).requests.length, 1);
  for (const who of [eve, gus]) {
    for (const x of ["workspaces", "projects", "tasks", "task_comments", "requests", "request_files", "project_guests", "project_shares", "companies", "quotes", "services", "time_entries", "notices", "workspace_members"]) assert.deepEqual(await get(who, `${x}?select=*&limit=5`.replace("project_guests?select=*", "project_guests?select=id")), [], x);
    assert.deepEqual(good(await rpc(who, "team", { p_ws: ws })), []);
    bad(await rpc(who, "project_create", { p_ws: ws, p_name: "x" }));
    bad(await rpc(who, "guest_ask", { p_project: other, d: { title: "x" } }), /no longer shared/);
  }
  const [g] = await get(ana, `project_guests?user_id=eq.${eve.id}&select=id`);
  bad(await rpc(max, "guest_set", { p_id: g.id, p_role: null }), /lead and admins/);
  good(await rpc(ana, "guest_set", { p_id: g.id, p_role: null }));
  assert.equal(good(await rpc(eve, "guest_open", { p_project: p })), null);
  bad(await rpc(eve, "guest_comment", { p_project: p, p_task: t, p_body: "x" }), /no longer shared/);
  bad(await rpc(eve, "guest_file", { p_project: p, p_name: "a", p_data: data }), /no longer shared/);
});

const service = async (tasks, name = "SEO") => good(await api(ana, "POST", "services?select=id,tasks", { workspace_id: ws, name, price: 100000, every: "month", tasks }))[0];
const pays = async (q) => good(await api(admin, "PATCH", `quotes?id=eq.${q.id}&select=project_id,tasks_at,tasks_problem`, { paid_at: new Date().toISOString() }))[0];
const quote = (id) => get(ana, `quotes?id=eq.${id}&select=project_to,project_id,tasks_at,tasks_problem,status,paid_at`).then((r) => r[0]);

test("a paid quote fills a new project once, with what was bought", async () => {
  const a = await service([{ title: "Keyword research", estimate: 3, due_in: 5, shared: true, modules: [crypto.randomUUID()], subs: [{ title: "List" }] }, { title: "Monthly report", repeat: { every: "month", step: 1 } }], "SEO retainer");
  assert.ok(!("modules" in a.tasks[0]));
  const b = await service([{ title: "Never bought" }], "Ads");
  const c = await client();
  const q = await signed(c, { title: "Growth plan", project_to: "new", lines: [line({ service: a.id }), line({ id: "b", name: "Ads", optional: true, service: b.id }), line({ id: "c", name: "By hand", service: "nonsense" })] });
  assert.equal((await quote(q.id)).tasks_at, null, "signed isn't paid");
  await pays(q);
  const now = await quote(q.id);
  assert.ok(now.tasks_at && now.project_id && !now.tasks_problem, JSON.stringify(now));
  const [p] = await get(ana, `projects?id=eq.${now.project_id}&select=name,company_id,lead_id`);
  assert.deepEqual(p, { name: "Growth plan", company_id: c.id, lead_id: ana.id });
  const tasks = () => get(ana, `tasks?project_id=eq.${now.project_id}&select=title,estimate,shared,service_id,parent_id&order=number`);
  assert.deepEqual((await tasks()).map((t) => [t.title, t.estimate, t.shared, t.service_id]), [["Keyword research", 3, true, a.id], ["List", null, false, a.id]]);
  const [rep] = await get(ana, `task_repeats?project_id=eq.${now.project_id}&select=every,quote_id,service_id,next_on`);
  assert.deepEqual(rep, { every: "month", quote_id: q.id, service_id: a.id, next_on: today() });
  good(await rpc(admin, "plan_tick", { p_now: new Date().toISOString() }));
  assert.deepEqual((await tasks()).filter((t) => t.title === "Monthly report").map((t) => t.service_id), [a.id]);
  // Told again, or paid again after the bank took it back.
  good(await api(admin, "PATCH", `quotes?id=eq.${q.id}`, { title: "Growth plan" }));
  bad(await rpc(ana, "quote_tasks", { p_quote: q.id, p_to: "new", p_project: null }), /already added/);
  assert.equal((await tasks()).length, 3);
  assert.deepEqual(good(await rpc(ana, "time_by_service", { p_project: now.project_id })), [{ id: a.id, name: "SEO retainer", minutes: 0, estimate: 3 }]);
});

test("a quote is paid whatever happens to its project, and the tasks can be added after", async () => {
  const s = await service([{ title: "Kickoff" }]), c = await client(), gone = await project("Goes away"), here = await project("Stays");
  const q = await signed(c, { project_to: "old", project_id: gone, lines: [line({ service: s.id })] });
  good(await api(ana, "DELETE", `projects?id=eq.${gone}`));
  await pays(q);
  const now = await quote(q.id);
  assert.ok(now.paid_at);
  assert.match(now.tasks_problem, /was deleted/);
  assert.equal(now.tasks_at, null);
  bad(await rpc(ben, "quote_tasks", { p_quote: q.id, p_to: "old", p_project: here }), /not found/);
  good(await rpc(max, "quote_tasks", { p_quote: q.id, p_to: "old", p_project: here }));
  assert.deepEqual((await get(ana, `tasks?project_id=eq.${here}&select=title`)), [{ title: "Kickoff" }]);
  // Nothing asked for, nothing done.
  const plain = await signed(await client(), { lines: [line({ service: s.id })] });
  await pays(plain);
  assert.deepEqual([(await quote(plain.id)).project_id, (await quote(plain.id)).tasks_at], [null, null]);
  // What was agreed still can't change.
  await api(ana, "PATCH", `quotes?id=eq.${plain.id}`, { title: "Other", project_to: "old" });
  assert.deepEqual((await get(ana, `quotes?id=eq.${plain.id}&select=title,project_to`))[0], { title: "SEO", project_to: "none" });
  // Between signing and paying, only where the tasks go can still be picked.
  const later = await signed(await client(), { lines: [line({ service: s.id })] });
  assert.equal(good(await rpc(ana, "quote_tasks", { p_quote: later.id, p_to: "old", p_project: here })), here);
  assert.equal((await quote(later.id)).tasks_at, null);
  await pays(later);
  assert.equal((await get(ana, `tasks?project_id=eq.${here}&select=id`)).length, 2);
  const secret = await project("Secret", { p_private: true });
  bad(await api(max, "POST", "quotes", { workspace_id: ws, company_id: c.id, title: "x", project_to: "old", project_id: secret }), /Project not found/);
});

test("a service deleted after signing still brings its tasks, and one that can't is named", async () => {
  const s = await service([{ title: "Crawl the site" }], "Audit");
  const q = await signed(await client(), { project_to: "new", lines: [line({ service: s.id }), line({ id: "b", name: "Lost work", service: crypto.randomUUID() })] });
  good(await api(ana, "DELETE", `services?id=eq.${s.id}`));
  await pays(q);
  const now = await quote(q.id);
  assert.ok(now.tasks_at && now.project_id, JSON.stringify(now));
  assert.deepEqual((await get(ana, `tasks?project_id=eq.${now.project_id}&select=title`)), [{ title: "Crawl the site" }]);
  assert.equal(now.tasks_problem, "Lost work: no longer in your services");
});

test("repeating tasks from a quote wait while its client's billing is paused or ended", async () => {
  const s = await service([{ title: "Weekly check", repeat: { every: "week" } }]), c = await client(), p = await project("Paused");
  const q = await signed(c, { project_to: "old", project_id: p, lines: [line({ service: s.id })] });
  await pays(q);
  const count = async () => (await get(ana, `tasks?project_id=eq.${p}&select=id`)).length;
  const tick = async (days) => good(await rpc(admin, "plan_tick", { p_now: new Date(Date.now() + days * 864e5).toISOString() }));
  await tick(0);
  assert.equal(await count(), 1);
  good(await api(admin, "POST", "billing", { workspace_id: ws, company_id: c.id, status: "paused", currency: "USD", monthly: 100, anchor: 1, next_on: "2030-01-01", started_on: today() }));
  good(await api(admin, "POST", "billing_parts", { workspace_id: ws, company_id: c.id, quote_id: q.id, lines: [line({ service: s.id, price: 100 })], tax_bp: 0, monthly: 100, from_on: today() }));
  assert.equal(good(await rpc(ana, "repeats_stopped", { p_project: p })).length, 1);
  await tick(7);
  assert.equal(await count(), 1);
  good(await api(admin, "PATCH", `billing?company_id=eq.${c.id}`, { status: "active" }));
  await tick(14);
  assert.equal(await count(), 2, "it goes on, without the one it missed");
  good(await api(admin, "PATCH", `billing_parts?quote_id=eq.${q.id}`, { ended_on: today() }));
  await tick(21);
  assert.equal(await count(), 2);
  // Billing runs for every client at once, so nothing half-finished stays behind.
  good(await api(admin, "PATCH", `billing?company_id=eq.${c.id}`, { status: "ended" }));
});

test("a request can be answered with a quote, and becomes a task once that's paid", async () => {
  const c = await client(), p = await project("Extra", { p_company: c.id }), s = await share(p);
  good(await ask(s.token, { title: "Extra page" }));
  const r = await last(p);
  const loose = await project("No client"), ls = await share(loose);
  good(await ask(ls.token));
  bad(await rpc(ana, "request_quote", { p_id: (await last(loose)).id, p_title: "x", p_description: "", p_price: 100, p_every: "once" }), /Pick a client/);
  const made = good(await rpc(max, "request_quote", { p_id: r.id, p_title: "Extra page", p_description: "", p_price: 50000, p_every: "once" }));
  assert.equal((await last(p)).state, "quoted");
  assert.deepEqual((await see(s.token)).requests.map((x) => x.state), ["quoted"]);
  bad(await rpc(ana, "request_quote", { p_id: r.id, p_title: "x", p_description: "", p_price: 100, p_every: "once" }), /already answered/);
  const terms = good(await rpc(null, "pay_preview", { p_token: made.token, p_picked: [] }));
  good(await rpc(null, "quote_sign", { p_token: made.token, p_version: 1, p_name: "Ana Ruiz", p_picked: [], p_consent: terms.statement }));
  await pays(made);
  const now = await last(p);
  assert.equal(now.state, "accepted");
  assert.equal((await get(ana, `tasks?id=eq.${now.task_id}&select=title,project_id`))[0].project_id, p);
});

test("a service's tasks are cleaned, and only admins change them", async () => {
  const s = await service([{ title: "  A  ", secret: 1, repeat: { every: "hour" } }]);
  assert.deepEqual(s.tasks, [{ title: "A", priority: "none" }]);
  bad(await api(ana, "PATCH", `services?id=eq.${s.id}`, { tasks: [{ title: "" }] }), /name is needed/);
  assert.deepEqual(good(await api(max, "PATCH", `services?id=eq.${s.id}&select=id`, { tasks: [] })), []);
  const t = await add(await project("Own"), "x", { service_id: s.id });
  assert.equal((await get(ana, `tasks?id=eq.${t}&select=service_id`))[0].service_id, null, "only a quote says that");
});

test("the page's own route checks what comes in, and an email received becomes a request with its file", async () => {
  const p = await project("Doorway"), s = await share(p, { on: true, comments: true, mail: "new" }), t = await add(p, "Shown", { shared: true });
  const send = async (door, what, body, headers = {}) => {
    const file = body instanceof FormData;
    const r = await fetch(`${APP}/api/client/${door}/${what}`, { method: "POST", headers: { ...(file ? {} : { "Content-Type": "application/json" }), "x-forwarded-for": `198.51.100.${run % 250}`, ...headers }, body: file ? body : JSON.stringify(body) });
    return { ok: r.ok, data: await r.json() };
  };
  const pic = (name) => { const d = new FormData(); d.set("file", new File(["hello"], name)); return d; };
  assert.match((await send(s.token, "file", pic("bad.html"))).data.error, /not supported/);
  const { id } = good(await send(s.token, "file", pic("brief.pdf")));
  assert.match((await send(s.token, "request", { title: "Hi", name: "Rosa", once: crypto.randomUUID() })).data.error, /Email required/);
  good(await send(s.token, "request", { title: "Hi", name: "Rosa", email: "r@client.test", once: crypto.randomUUID(), files: [id] }));
  assert.equal((await last(p)).title, "Hi");
  good(await send(s.token, "request", { title: "Buy pills", trap: "x" }));
  assert.equal((await get(ana, `requests?project_id=eq.${p}&select=id`)).length, 1, "a program's request goes nowhere");
  good(await send(s.token, "comment", { task: t, name: "Rosa", body: "Hello" }));
  assert.match((await send("0".repeat(64), "request", { title: "Hi", name: "R", email: "r@c.test", once: crypto.randomUUID() })).data.error, /closed/);
  assert.match((await send(p, "comment", { task: t, body: "Hello" })).data.error, /closed/, "a guest has to be signed in");
  assert.equal((await send(p, "comment", { task: t, body: "Hello" }, { Authorization: `Bearer ${ben.token}` })).ok, false);

  const mail = { id: `in-${run}`, from: "Rosa <rosa@client.test>", to: [`${s.mail_key}@requests.test`], subject: "Re: New footer", text: "Please add our address.\n\nOn Mon, Jan 4, 2027 Ana wrote:\n> Hi", attachments: [{ id: "a1", filename: "footer.pdf", size: 5, body: "hello" }, { id: "a2", filename: "run.exe", size: 5, body: "hello" }] };
  await fetch(`${process.env.RESEND_API}/_receive`, { method: "POST", body: JSON.stringify(mail) });
  const news = (id) => fetch(`${APP}/api/mail/received`, { method: "POST", body: JSON.stringify({ type: "email.received", data: { email_id: id } }) });
  assert.equal((await news(mail.id)).status, 204);
  assert.equal((await news(mail.id)).status, 204);
  assert.equal((await news("made-up")).status, 204);
  const all = await get(ana, `requests?project_id=eq.${p}&source=eq.email&select=title,body,email,request_files(name)`);
  assert.deepEqual(all, [{ title: "New footer", body: "Please add our address.\n\nNot added, too large or of another type: run.exe", email: "rosa@client.test", request_files: [{ name: "footer.pdf" }] }]);

  // A file that can't be fetched is named, and brought by the next try without bringing the first one again.
  const more = { ...mail, id: `more-${run}`, subject: "Two files", text: "Here they are", attachments: [{ id: "b1", filename: "one.pdf", size: 5, body: "hello" }, { id: "b2", filename: "two.pdf", size: 5, body: "hello", down: 1 }] };
  await fetch(`${process.env.RESEND_API}/_receive`, { method: "POST", body: JSON.stringify(more) });
  const two = async () => (await get(ana, `requests?project_id=eq.${p}&title=eq.Two files&select=body,request_files(name)&request_files.order=name`)).map((r) => [r.body, r.request_files.map((f) => f.name)]);
  assert.equal((await news(more.id)).status, 500, "so Resend tries again");
  assert.deepEqual(await two(), [["Here they are\n\nFiles that could not be added: two.pdf", ["one.pdf"]]]);
  assert.equal((await news(more.id)).status, 204);
  assert.deepEqual(await two(), [["Here they are", ["one.pdf", "two.pdf"]]]);
});

const quoted = async (name) => {
  const c = await client(), p = await project(name, { p_company: c.id }), s = await share(p);
  good(await ask(s.token, { title: name }));
  const r = await last(p);
  const made = good(await rpc(ana, "request_quote", { p_id: r.id, p_title: name, p_description: "", p_price: 50000, p_every: "once" }));
  const sign = async () => { const terms = good(await rpc(null, "pay_preview", { p_token: made.token, p_picked: [] })); good(await rpc(null, "quote_sign", { p_token: made.token, p_version: 1, p_name: "Ana Ruiz", p_picked: [], p_consent: terms.statement })); };
  return { c, p, r, made, sign };
};
test("a paid request becomes a task even when someone reopened it or sends the quote's tasks nowhere", async () => {
  const a = await quoted("Reopened");
  good(await answer(a.r.id, "waiting"));
  bad(await rpc(ana, "request_quote", { p_id: a.r.id, p_title: "x", p_description: "", p_price: 100, p_every: "once" }), /can still be paid/);
  await a.sign();
  await pays(a.made);
  assert.equal((await last(a.p)).state, "accepted");
  const b = await quoted("Nowhere");
  await b.sign();
  good(await rpc(ana, "quote_tasks", { p_quote: b.made.id, p_to: "none", p_project: null }));
  await pays(b.made);
  assert.equal((await last(b.p)).state, "accepted");
  assert.equal((await get(ana, `quotes?id=eq.${b.made.id}&select=tasks_at`))[0].tasks_at, null, "its services' tasks can still be added");
  assert.equal((await get(ana, `tasks?project_id=eq.${b.p}&select=id`)).length, 1);
});

test("junk is deleted without an answer, and what's part of the work stays", async () => {
  const p = await project("Junk"), s = await share(p);
  good(await ask(s.token, { email: "junk@else.test" }));
  const r = await last(p), secret = await project("Junk secret", { p_private: true });
  good(await ask((await share(secret)).token));
  assert.deepEqual(good(await api(max, "DELETE", `requests?id=eq.${(await last(secret)).id}&select=id`)), []);
  assert.equal(good(await api(max, "DELETE", `requests?id=eq.${r.id}&select=id`)).length, 1);
  assert.deepEqual(await mailTo("junk@else.test"), []);
  const q = await quoted("Kept");
  assert.deepEqual(good(await api(ana, "DELETE", `requests?id=eq.${q.r.id}&select=id`)), []);
});

test("files nobody sent can't fill the agency's room, and have to be files", async () => {
  const p = await project("Room"), s = await share(p);
  const put = (d) => rpc(admin, "client_file", { p_token: s.token, p_name: "a.pdf", p_data: d, p_ip: null });
  bad(await put("<script>"), /File required/);
  const big = "A".repeat(13_333_332);
  let r;
  // A clean-up from another suite can come in between, so it may take a few more.
  for (let i = 0; i < 15; i++) if (!(r = await put(big)).ok) break;
  bad(r, /Too many files/);
  good(await api(admin, "PATCH", `request_files?project_id=eq.${p}`, { created_at: new Date(Date.now() - 2 * 864e5).toISOString() }));
  // Another project of the agency clears them too.
  good(await rpc(admin, "client_file", { p_token: (await share(await project("Room 2"))).token, p_name: "a.pdf", p_data: data, p_ip: null }));
  assert.deepEqual(await get(admin, `request_files?project_id=eq.${p}&select=id`), []);
});

test("repeating tasks stop when their service is taken off", async () => {
  const one = await service([{ title: "One", repeat: { every: "week" } }]), two = await service([{ title: "Two", repeat: { every: "week" } }]), c = await client(), p = await project("Fewer");
  const lines = [line({ service: one.id, price: 100 }), line({ id: "b", name: "Other", service: two.id, price: 100 })];
  const q = await signed(c, { project_to: "old", project_id: p, lines });
  await pays(q);
  good(await api(admin, "POST", "billing", { workspace_id: ws, company_id: c.id, status: "active", currency: "USD", monthly: 200, anchor: 1, next_on: "2030-01-01", started_on: today() }));
  good(await api(admin, "POST", "billing_parts", { workspace_id: ws, company_id: c.id, quote_id: q.id, lines, tax_bp: 0, monthly: 200, from_on: today() }));
  const stopped = async () => good(await rpc(ana, "repeats_stopped", { p_project: p })).length;
  assert.equal(await stopped(), 0);
  good(await api(admin, "PATCH", `billing?company_id=eq.${c.id}`, { monthly: 100 }));
  good(await api(admin, "PATCH", `billing_parts?quote_id=eq.${q.id}`, { lines: lines.slice(0, 1), monthly: 100 }));
  assert.equal(await stopped(), 1);
  good(await api(admin, "PATCH", `billing?company_id=eq.${c.id}`, { status: "ended" }));
});

const reply = async (task_id, body, more = {}, who = ana) => good(await api(who, "POST", "task_comments?select=id", { workspace_id: ws, task_id, body, shared: true, ...more }))[0].id;
const answers = (to) => get(admin, `emails?to_email=eq.${encodeURIComponent(to)}&kind=eq.client_answer&select=id,data,due_at,state,reply_to&order=created_at`);

test("a client's comment that nobody follows reaches the lead", async () => {
  const p = await project("Unfollowed"), s = await share(p, { on: true, comments: true }), t = await add(p, "From a service", { shared: true });
  good(await api(admin, "DELETE", `task_followers?task_id=eq.${t}&select=user_id`));
  good(await api(admin, "PATCH", `tasks?id=eq.${t}&select=id`, { owner_id: null, assignees: [] }));
  good(await api(admin, "DELETE", `task_followers?task_id=eq.${t}&select=user_id`));
  good(await rpc(admin, "client_comment", { p_token: s.token, p_task: t, p_name: "Rosa", p_body: "Hello?", p_ip: null }));
  const [lead] = await get(ana, `projects?id=eq.${p}&select=lead_id`);
  assert.deepEqual((await get(admin, `notices?task_id=eq.${t}&kind=eq.comment&select=user_id,data`)).map((n) => [n.user_id, n.data.by]), [[lead.lead_id, "Rosa"]]);
});

test("answers reach a guest and a client who asked before, in one email, and only what's visible", async () => {
  const rosa = `rosa-answers-${run}@client.test`, p = await project("Answers"), s = await share(p, { on: true, comments: true }), t = await add(p, "Logo", { shared: true }), u = await add(p, "Menu", { shared: true });
  const eve = await person("eve-answers");
  good(await rpc(eve, "guest_accept", { p_token: good(await rpc(ana, "guest_invite", { p_project: p, p_email: eve.email, p_role: "commenter" })) }));
  const says = (task, email) => rpc(admin, "client_comment", { p_token: s.token, p_task: task, p_name: "Rosa", p_body: "Can you change it?", p_ip: null, p_email: email });
  good(await says(t, rosa));
  assert.equal((await get(ana, `task_comments?task_id=eq.${t}&select=by_email`))[0].by_email, null, "an address we never wrote to");
  good(await ask(s.token, { email: rosa }));
  good(await says(t, rosa.toUpperCase()));
  good(await says(u, rosa));
  good(await rpc(eve, "guest_comment", { p_project: p, p_task: t, p_body: "From Eve" }));
  const hidden = await reply(t, "They never pay", { shared: false });
  assert.deepEqual([(await answers(rosa)).length, (await answers(eve.email)).length], [0, 0]);
  const one = await reply(t, "New version is in"), two = await reply(u, "Done today"), three = await reply(t, "Oops, wrong client");
  const [mine, ...more] = await answers(rosa);
  assert.equal(more.length, 0, "one email");
  assert.deepEqual([mine.data.comments, mine.state, mine.reply_to], [[one, two, three], "waiting", ana.email]);
  const wait = (new Date(mine.due_at) - Date.now()) / 6e4;
  assert.ok(wait > 8 && wait < 11, `${wait} minutes`);
  assert.deepEqual((await answers(eve.email)).map((m) => m.data.comments), [[one, three]], "only where they wrote");
  // What's hidden before it goes isn't in it, and what never was visible neither.
  good(await api(admin, "PATCH", `task_comments?id=eq.${three}&select=id`, { hidden_at: new Date().toISOString() }));
  const open = async (id) => good(await rpc(admin, "answers_open", { p_id: id }));
  const got = await open(mine.id);
  assert.deepEqual([got.project, got.token, got.answers.map((a) => [a.task, a.text])], ["Answers", s.token, [["Logo", "New version is in"], ["Menu", "Done today"]]]);
  assert.ok(!JSON.stringify(got).includes("never pay"));
  const guests = await open((await answers(eve.email))[0].id);
  assert.deepEqual([guests.guest, guests.token], [p, undefined]);
  // Made visible later, it's an answer too. Hidden and visible again, it isn't a second one.
  good(await api(admin, "PATCH", `task_comments?id=eq.${hidden}&select=id`, { shared: true }));
  assert.deepEqual((await answers(rosa))[0].data.comments, [one, two, three, hidden]);
  good(await api(admin, "PATCH", `task_comments?id=eq.${one}&select=id`, { shared: false }));
  good(await api(admin, "PATCH", `task_comments?id=eq.${one}&select=id`, { shared: true }));
  assert.equal((await answers(rosa))[0].data.comments.length, 4);
  // No way in any more, no email.
  await share(p, { on: false });
  assert.equal(await open(mine.id), null);
  const [g] = await get(ana, `project_guests?user_id=eq.${eve.id}&select=id`);
  good(await rpc(ana, "guest_set", { p_id: g.id, p_role: null }));
  assert.equal(await open((await answers(eve.email))[0].id), null);
  await reply(t, "Anyone?");
  assert.equal((await answers(eve.email)).length, 1);
  for (const who of [null, ana, eve]) bad(await rpc(who, "answers_open", { p_id: mine.id }));
});

test("an accepted request can be answered again once its task is deleted", async () => {
  const p = await project("Second try"), s = await share(p);
  good(await ask(s.token));
  const r = await last(p), t = good(await answer(r.id, "accepted", { title: "Banner" }));
  bad(await answer(r.id, "waiting"), /already accepted/);
  good(await rpc(ana, "task_trash", { p_ids: [t] }));
  bad(await answer(r.id, "declined", { reason: "x" }), /already accepted/);
  good(await answer(r.id, "waiting"));
  assert.equal((await last(p)).state, "waiting");
  assert.notEqual(good(await answer(r.id, "accepted", { title: "Banner again" })), t);
});

test("the page says when requested work is over, and how its quote stands", async () => {
  const gus = await person("gus-quote"), c = await client(), p = await project("Ends", { p_company: c.id }), s = await share(p);
  const view = async () => (await see(s.token)).requests[0];
  good(await ask(s.token, { title: "Banner" }));
  const t = good(await answer((await last(p)).id, "accepted", { title: "Banner" }));
  assert.equal((await view()).end, null);
  await set("task", t, "done_at", new Date().toISOString());
  assert.equal((await view()).end, "done");
  // The same with a quote: its state is there for everyone on the page, its link only for the guest it's for.
  good(await rpc(gus, "guest_accept", { p_token: good(await rpc(ana, "guest_invite", { p_project: p, p_email: gus.email, p_role: "commenter" })) }));
  good(await api(admin, "PATCH", `contacts?id=eq.${c.who}&select=id`, { email: gus.email }));
  good(await rpc(gus, "guest_ask", { p_project: p, d: { title: "Extra page", once: crypto.randomUUID() } }));
  const r = (await get(ana, `requests?project_id=eq.${p}&title=eq.Extra page&select=id`))[0];
  const q = good(await rpc(ana, "request_quote", { p_id: r.id, p_title: "Extra page", p_description: "", p_price: 50000, p_every: "once" }));
  const his = async () => good(await rpc(gus, "guest_open", { p_project: p })).requests.find((x) => x.title === "Extra page");
  assert.deepEqual((await his()).quote, { state: "open", token: q.token });
  const all = (await see(s.token)).requests.find((x) => x.title === "Extra page");
  if (all) assert.deepEqual(all.quote, { state: "open", token: null });
  good(await rpc(null, "quote_decline", { p_token: q.token, p_version: 1, p_reason: "Too much" }));
  assert.deepEqual((await his()).quote, { state: "declined", token: null });
});

test("the lead hears once that a project's mailbox is full", async () => {
  const p = await project("Flooded"), s = await share(p, { mail: "new" });
  good(await api(admin, "POST", "requests?select=id", Array.from({ length: 200 }, (_, i) => ({ workspace_id: ws, project_id: p, source: "email", title: `Spam ${i}`, body: "", email: "x@spam.test", name: "x", once: `f${i}-${run}` }))));
  const put = (once) => rpc(admin, "request_mail", { p_key: s.mail_key, d: { title: "Real one", body: "Text", email: "rosa@client.test", name: "Rosa", once } });
  for (const x of ["a", "b"]) assert.equal(good(await put(`${x}-${run}`)), null);
  const full = (await get(admin, `notices?project_id=eq.${p}&kind=eq.request&select=user_id,data`)).filter((n) => n.data.full);
  assert.deepEqual(full.map((n) => [n.data.by, n.data.text]), [["Rosa", "Real one"]]);
});

test("four sold are four tasks, unless the service says once or sells hours", async () => {
  const a = await service([{ title: "Write post" }, { title: "Kickoff", once: true }], "Blog post"), b = await service([{ title: "Support" }], "Support hours"), many = await service([{ title: "Product text" }], "Product texts");
  assert.deepEqual(a.tasks.map((x) => x.once), [undefined, true]);
  const q = await signed(await client(), { project_to: "new", lines: [line({ name: "Blog post", service: a.id, qty: 4 }), line({ id: "b", name: "Support, hourly", service: b.id, qty: 10 }), line({ id: "c", name: "Product texts", service: many.id, qty: 50 })] });
  await pays(q);
  const now = await quote(q.id);
  assert.equal(now.tasks_problem, null);
  assert.deepEqual((await get(ana, `tasks?project_id=eq.${now.project_id}&select=title&order=number`)).map((t) => t.title), ["Write post (1 of 4)", "Kickoff", "Write post (2 of 4)", "Write post (3 of 4)", "Write post (4 of 4)", "Support", "Product text (50 sold)"]);
});
