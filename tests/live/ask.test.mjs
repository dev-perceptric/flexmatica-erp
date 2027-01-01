// Asking the AI about the work, against the stand-in (npm run ai): it sees what the person sees, and changes tasks only after a yes.
import assert from "node:assert/strict";
import { test } from "node:test";
import { admin, ana, api, APP, ben, client, person, rpc, today, ws } from "./kit.mjs";

const good = (r) => (assert.ok(r.ok, JSON.stringify(r.data)), r.data);
const max = await person("max"), eve = await person("eve");
for (const p of [max, eve]) good(await rpc(p, "invite_accept", { p_token: good(await rpc(ana, "invite_create", { p_ws: ws, p_email: p.email, p_role: "member" })) }));
const pid = good(await rpc(ana, "project_create", { p_ws: ws, p_name: "Website" }));
const secret = good(await rpc(ana, "project_create", { p_ws: ws, p_name: "Secret plans" }));
good(await api(ana, "PATCH", `projects?id=eq.${secret}&select=id`, { private: true }));
const key = good(await api(ana, "GET", `projects?id=eq.${pid}&select=key`))[0].key;
good(await rpc(ana, "update_record", { p_type: "project", p_id: pid, p_key: "parts", p_value: ["time"] }));
const states = good(await api(ana, "GET", `project_states?project_id=eq.${pid}&select=id,name,kind&order=position`));
const day = (n) => new Date(Date.parse(`${today()}T12:00:00Z`) + n * 864e5).toISOString().slice(0, 10);
const add = async (title, more = {}) => good(await api(ana, "POST", "tasks?select=id,number", { workspace_id: ws, project_id: pid, title, ...more }))[0];
const home = await add("Home page", { due_at: day(-3), assignees: [max.id], priority: "high" });
const copy = await add("Write the copy", { due_at: day(4) });
const hidden = await add("Buy a rival", { project_id: secret, due_at: day(-1) });
const code = (t) => `${key}-${t.number}`;
const row = async (t) => good(await api(ana, "GET", `tasks?id=eq.${t.id}&select=*`))[0];

const plans = new Map();
/** One turn. A yes or no is to the change that was shown last, unless it says another. Gives everything that was sent, and how it ended. */
async function turn(who, body, headers = {}) {
  const res = await fetch(`${APP}/api/ask`, { method: "POST", headers: { "Content-Type": "application/json", ...(who ? { Authorization: `Bearer ${who.token}` } : {}), ...headers }, body: JSON.stringify({ ws, ...("yes" in body ? { call: plans.get(body.chat) } : {}), ...body }) });
  if (!res.ok) return { refused: (await res.json()).error };
  const news = (await res.text()).trim().split("\n").map((l) => JSON.parse(l)), end = news.at(-1);
  plans.set(news[0].chat, end.shown?.findLast((s) => s.who === "plan")?.call);
  return { news, chat: news[0].chat, shown: end.shown, waits: end.waits, error: end.error, text: end.shown?.findLast((s) => s.who === "ai")?.text, plan: end.shown?.findLast((s) => s.who === "plan") };
}
const call = (name, input) => ({ text: `call ${name} ${JSON.stringify(input)}` });
const result = (t) => JSON.parse(t.text.split("RESULT ")[1]);

test("answers come from what the person can see", async () => {
  const hers = result(await turn(ana, call("find_tasks", { state: "overdue" }))), his = result(await turn(max, call("find_tasks", { state: "overdue" })));
  assert.deepEqual(hers.tasks.map((t) => t.title).sort(), ["Buy a rival", "Home page"]);
  assert.deepEqual([his.found, his.tasks[0].code, his.tasks[0].days_late, his.tasks[0].assignees], [1, code(home), 3, [max.email]]);
  assert.match((await turn(max, call("get_task", { task: hidden.id }))).text, /ERROR No task/);
  good(await rpc(ana, "task_relate", { p_task: copy.id, p_other: hidden.id, p_kind: "blocked" }));
  good(await rpc(ana, "task_relate", { p_task: copy.id, p_other: home.id, p_kind: "blocked" }));
  assert.equal(result(await turn(ana, call("get_task", { task: code(copy) }))).waits_for.length, 2);
  assert.deepEqual(result(await turn(max, call("get_task", { task: code(copy) }))).waits_for, [`${code(home)} Home page`]);
  assert.deepEqual(result(await turn(max, call("list_projects", {}))).projects.map((p) => p.name), ["Website"]);
  assert.match((await turn(max, call("find_tasks", { project: "Secret plans" }))).text, /ERROR No project/);
});

test("tasks are found by every condition", async () => {
  const find = async (q) => result(await turn(ana, call("find_tasks", q))).tasks.map((t) => t.title).sort();
  assert.deepEqual(await find({ assignee: "max", state: "all" }), ["Home page"]);
  assert.deepEqual(await find({ assignee: "nobody", project: key }), ["Write the copy"]);
  assert.deepEqual(await find({ text: "copy" }), ["Write the copy"]);
  assert.deepEqual(await find({ due_from: day(0), due_to: day(9) }), ["Write the copy"]);
  assert.deepEqual(await find({ priority: "high" }), ["Home page"]);
  assert.match((await turn(ana, call("find_tasks", { assignee: "zoe" }))).text, /Nobody on the team/);
  assert.match((await turn(ana, call("find_tasks", { due_to: "2031-02-30" }))).text, /ERROR Not valid/);
  assert.match((await turn(ana, call("find_tasks", { nonsense: 1 }))).text, /ERROR Not valid/);
});

test("time and money", async () => {
  await client();
  good(await api(max, "POST", "time_entries?select=id", { workspace_id: ws, task_id: home.id, day: day(0), minutes: 90 }));
  assert.deepEqual(result(await turn(ana, call("get_time", { from: day(-7), to: day(0), by: "person" }))).rows, [{ name: max.email, hours: 1.5, billable_hours: 1.5 }]);
  assert.ok(result(await turn(ana, call("list_clients", {}))).found >= 1);
});

test("a change waits for a yes, happens once, and is written in the person's name", async () => {
  const a = await turn(max, call("change_tasks", { tasks: [{ task: code(copy), status: states.at(-2).name.toUpperCase(), assignees: ["me"], due: day(6), priority: "urgent" }] }));
  assert.equal(a.waits, true);
  assert.deepEqual(a.plan.say[0].lines.map((l) => l.what), ["Status", "Priority", "Assignees", "Due date"]);
  assert.equal((await row(copy)).due_at, day(4), "nothing changed before the yes");
  const [b, twice] = await Promise.all([turn(max, { chat: a.chat, yes: true }), turn(max, { chat: a.chat, yes: true })]);
  const [won, lost] = b.refused ? [twice, b] : [b, twice];
  assert.match(lost.refused, /already answered|still answering/);
  assert.equal(won.text, "Done.");
  assert.equal(won.shown.find((s) => s.who === "plan").state, "done");
  const now = await row(copy);
  assert.deepEqual([now.due_at, now.priority, now.assignees, now.state_id], [day(6), "urgent", [max.id], states.at(-2).id]);
  const events = good(await api(ana, "GET", `task_events?task_id=eq.${copy.id}&select=*`));
  assert.ok(events.some((e) => Object.values(e).includes(max.id)), "the change is his");
});

test("a no, or other words, change nothing", async () => {
  const plan = call("change_tasks", { tasks: [{ task: code(home), title: "Something else" }] });
  const a = await turn(ana, plan), no = await turn(ana, { chat: a.chat, yes: false });
  assert.deepEqual([no.plan.state, no.waits], ["no", false]);
  const b = await turn(ana, { chat: a.chat, ...plan }), other = await turn(ana, { chat: a.chat, text: "wait, never mind" });
  assert.equal(b.waits, true);
  assert.equal(other.text, "You said: wait, never mind");
  assert.match((await turn(ana, { chat: a.chat, yes: true })).refused, /already answered/);
  assert.equal((await row(home)).title, "Home page");
});

test("new tasks and comments", async () => {
  const a = await turn(max, call("create_tasks", { tasks: [{ title: "Buy the domain", project: "website", labels: ["Admin"], due: day(2) }, { title: "Call mum", assignees: ["me"] }] }));
  const b = await turn(max, { chat: a.chat, yes: true }), ids = b.shown.find((s) => s.who === "plan").ids;
  assert.equal(ids.length, 2);
  const [one, two] = [await row({ id: ids[0] }), await row({ id: ids[1] })];
  assert.deepEqual([one.title, one.project_id, one.labels, one.due_at, two.project_id, two.assignees, two.owner_id], ["Buy the domain", pid, ["Admin"], day(2), null, [max.id], max.id]);
  const c = await turn(max, call("add_comment", { task: code(home), text: "Nearly there" }));
  assert.equal(good(await api(ana, "GET", `task_comments?task_id=eq.${home.id}&select=id`)).length, 0);
  await turn(max, { chat: c.chat, yes: true });
  assert.deepEqual(good(await api(ana, "GET", `task_comments?task_id=eq.${home.id}&select=body,author_id`)), [{ body: "Nearly there", author_id: max.id }]);
});

test("a change that isn't allowed or doesn't fit is said, and none of it happens", async () => {
  const bad = async (tasks) => (await turn(max, call("change_tasks", { tasks }))).text;
  assert.match(await bad([{ task: hidden.id, title: "x" }]), /No task/);
  assert.match(await bad([{ task: code(home), status: "Nowhere" }]), /No status "Nowhere" there. The statuses are/);
  assert.match(await bad([{ task: code(home), priority: "high" }]), /Nothing would change/);
  assert.match(await bad([{ task: code(home), title: "x" }, { task: code(home), title: "y" }]), /twice/);
  // One of two goes away between the question and the yes: the other stays as it was.
  const gone = await add("Going away");
  const a = await turn(max, call("change_tasks", { tasks: [{ task: code(home), title: "Half done" }, { task: code(gone), title: "Half done" }] }));
  good(await api(ana, "PATCH", `projects?id=eq.${secret}&select=id`, { name: "Secret plans" }));
  good(await api(ana, "PATCH", `tasks?id=eq.${gone.id}&select=id`, { project_id: secret }));
  const b = await turn(max, { chat: a.chat, yes: true });
  assert.equal(b.shown.find((s) => s.who === "plan").state, "failed");
  assert.equal((await row(home)).title, "Home page");
});

test("two changes at once, and a question beside a change", async () => {
  const t = await turn(ana, { text: `call find_tasks {"text":"copy"} then\ncall add_comment {"task":"${code(home)}","text":"One"} then\ncall add_comment {"task":"${code(home)}","text":"Two"}` });
  assert.equal(t.shown.filter((s) => s.who === "plan").length, 1);
  const b = await turn(ana, { chat: t.chat, yes: true });
  assert.match(b.text, /Another change already waits/);
  assert.match(b.text, /Write the copy/);
});

test("a chat goes on, and belongs to one person", async () => {
  const a = await turn(ana, { text: "first" }), b = await turn(ana, { chat: a.chat, text: "second" });
  assert.deepEqual(b.shown.map((s) => s.text), ["first", "You said: first", "second", "You said: second"]);
  assert.match((await turn(max, { chat: a.chat, text: "mine?" })).refused, /deleted/);
  assert.equal(good(await api(max, "GET", `ai_chats?id=eq.${a.chat}&select=id`)).length, 0);
  assert.equal((await api(ana, "GET", "ai_chats?select=messages")).ok, false, "what the AI reads stays on the server");
  for (const [who, fn, body] of [[ana, "ai_close", { p_chat: a.chat, p_use: a.chat, p_messages: "[]", p_shown: [], p_waits: null, p_in: 0, p_out: 0 }], [ana, "ai_tidy", { p_now: new Date().toISOString() }]]) assert.equal((await rpc(who, fn, body)).ok, false, fn);
  assert.equal((await api(ana, "PATCH", `ai_chats?id=eq.${a.chat}&select=id`, { title: "x" })).ok, false);
  assert.equal((await api(ana, "GET", "ai_uses?select=id")).ok, false);
  good(await api(ana, "DELETE", `ai_chats?id=eq.${a.chat}&select=id`));
  assert.match((await turn(ana, { chat: a.chat, text: "still there?" })).refused, /deleted/);
});

test("who may ask", async () => {
  assert.ok((await turn(null, { text: "hi" })).refused);
  assert.match((await turn(ben, { text: "hi" })).refused, /Agency not found/);
  assert.match((await turn(ana, { text: "  " })).refused, /Question required/);
  for (const [fn, body] of [["ai_tasks", { p_ws: ws, p: {} }], ["ai_projects", { p_ws: ws, p_find: null }]]) assert.equal((Object.values(good(await rpc(ben, fn, body))).flat().filter((x) => typeof x === "object")).length, 0, fn);
  assert.equal((await rpc(ben, "ai_do", { p_ws: ws, p_kind: "comment", p_do: [{ task: home.id, text: "hi" }] })).ok, false);
});

test("when the AI is down, refuses or is stopped, the chat goes on afterwards", async () => {
  assert.match((await turn(eve, { text: "test-refuse please" })).error, /can't help/);
  const slow = turn(eve, { text: `test-slow ${"word ".repeat(300)}` });
  const chat = await (async () => { for (;;) { const [c] = good(await api(eve, "GET", "ai_chats?select=id,shown,busy_until&title=like.test-slow*")); if (c?.busy_until) return c; await new Promise((r) => setTimeout(r, 50)); } })();
  assert.match(chat.shown[0].text, /^test-slow/, "the question is there at once");
  assert.match((await turn(eve, { chat: chat.id, text: "another" })).refused, /still answering/);
  const stop = async (who) => (await fetch(`${APP}/api/ask`, { method: "DELETE", headers: { "Content-Type": "application/json", Authorization: `Bearer ${who.token}` }, body: JSON.stringify({ chat: chat.id }) })).json();
  assert.deepEqual(await stop(ana), { stopped: false });
  await new Promise((r) => setTimeout(r, 600));
  assert.deepEqual(await stop(eve), { stopped: true });
  assert.equal((await slow).error, "Stopped");
  assert.equal((await turn(eve, { chat: chat.id, text: "again" })).text, "You said: again");
});

test("a turn cut off by a restart is explained to the AI, and never done by itself", async () => {
  const a = await turn(ana, call("change_tasks", { tasks: [{ task: code(home), title: "Cut off" }] }));
  // As a restart leaves it: the yes was taken, and nothing came after.
  good(await api(admin, "PATCH", `ai_chats?id=eq.${a.chat}`, { waits: null, busy_until: new Date(Date.now() - 1000).toISOString() }));
  const b = await turn(ana, { chat: a.chat, text: "what happened?" });
  assert.equal(b.plan.state, "failed");
  assert.equal(b.text, "You said: what happened?");
  assert.equal((await row(home)).title, "Home page");
});

test("an hour has a limit", async () => {
  good(await api(admin, "POST", "ai_uses", Array.from({ length: 60 }, () => ({ workspace_id: ws, user_id: eve.id }))));
  assert.match((await turn(eve, { text: "hi" })).refused, /Hourly AI limit/);
  assert.ok((await turn(ana, { text: "hi" })).text);
});

test("a yes is only to the change that was shown", async () => {
  const a = await turn(ana, call("create_tasks", { tasks: [{ title: "First idea", project: key }] })), first = a.plan.call;
  const b = await turn(ana, { chat: a.chat, ...call("create_tasks", { tasks: [{ title: "Second idea", project: key }] }) });
  assert.equal(b.waits, true);
  for (const old of [first, null]) assert.match((await turn(ana, { chat: a.chat, yes: true, call: old })).refused, /Another change/);
  assert.deepEqual(good(await api(ana, "GET", "tasks?title=like.*idea&select=id")), []);
  await turn(ana, { chat: a.chat, yes: true });
  assert.deepEqual(good(await api(ana, "GET", "tasks?title=like.*idea&select=title")).map((t) => t.title), ["Second idea"]);
});

test("a plan says what follows by itself, and dates can move together", async () => {
  const t = await add("Moves around", { start_on: day(10), due_at: day(12) }), sub = await add("Goes along", { parent_id: t.id });
  const a = await turn(ana, call("change_tasks", { tasks: [{ task: code(t), start: day(2), due: day(4) }] }));
  const b = await turn(ana, { chat: a.chat, yes: true });
  assert.equal(b.plan.state, "done", JSON.stringify(b.plan));
  assert.deepEqual([(await row(t)).start_on, (await row(t)).due_at], [day(2), day(4)]);
  const c = await turn(ana, call("change_tasks", { tasks: [{ task: code(t), project: "Secret plans" }] }));
  assert.ok(c.plan.say[0].lines.some((l) => l.what === "Subtasks"), JSON.stringify(c.plan.say));
  await turn(ana, { chat: c.chat, yes: true });
  assert.equal((await row(sub)).project_id, secret);
  const d = await turn(ana, call("create_tasks", { tasks: [{ title: "Inside", parent: code(copy) }] }));
  await turn(ana, { chat: d.chat, yes: true });
  assert.deepEqual(good(await api(ana, "GET", "tasks?title=eq.Inside&select=project_id,parent_id")), [{ project_id: pid, parent_id: copy.id }]);
});

test("a yes to something a teammate changed since is refused, and nothing of it happens", async () => {
  const t = await add("Said in May", { description: "First words", priority: "low" }), other = await add("Beside it");
  const change = { tasks: [{ task: code(other), priority: "high" }, { task: code(t), description: "The AI's words", priority: "urgent" }] };
  const a = await turn(ana, call("change_tasks", change));
  good(await api(max, "PATCH", `tasks?id=eq.${t.id}&select=id`, { description: "Max wrote this since" }));
  const b = await turn(ana, { chat: a.chat, yes: true });
  assert.notEqual(b.plan.state, "done");
  assert.match(JSON.stringify(b), new RegExp(`${code(t)}.* changed since\\. Please ask again\\.`));
  assert.deepEqual([(await row(t)).description, (await row(t)).priority, (await row(other)).priority], ["Max wrote this since", "low", "none"]);
  // Something else about it changed: the yes still counts.
  const c = await turn(ana, call("change_tasks", change));
  good(await api(max, "PATCH", `tasks?id=eq.${t.id}&select=id`, { title: "Said in June" }));
  assert.equal((await turn(ana, { chat: c.chat, yes: true })).plan.state, "done");
  assert.deepEqual([(await row(t)).description, (await row(t)).title], ["The AI's words", "Said in June"]);
});

test("adding to a description keeps its headings and links, and replacing one says what goes", async () => {
  const t = await add("Formatted");
  const text = (s, marks) => ({ type: "text", text: s, ...(marks ? { marks } : {}) });
  const doc = { type: "doc", content: [{ type: "heading", attrs: { level: 2 }, content: [text("Goal")] }, { type: "paragraph", content: [text("Our site", [{ type: "link", attrs: { href: "https://example.test/" } }])] }] };
  good(await rpc(ana, "task_write", { p_task: t.id, p_rev: (await row(t)).doc_rev, p_doc: doc }));
  const was = await row(t);
  const a = await turn(ana, call("change_tasks", { tasks: [{ task: code(t), add_to_description: "Call Rosa first\nThen the bank" }] }));
  assert.deepEqual(a.plan.say[0].lines, [{ what: "Added to description", was: null, now: "Call Rosa first\nThen the bank" }]);
  assert.equal((await turn(ana, { chat: a.chat, yes: true })).plan.state, "done");
  const now = await row(t);
  assert.deepEqual(now.doc.content.slice(0, 2), was.doc.content);
  assert.deepEqual(now.doc.content.slice(2).map((x) => x.content[0].text), ["Call Rosa first", "Then the bank"]);
  assert.ok(now.description.includes("Goal") && now.description.includes("Then the bank"));
  const b = await turn(ana, call("change_tasks", { tasks: [{ task: code(t), description: "All new" }] }));
  assert.ok(b.plan.say[0].lines.some((l) => l.what === "Formatting" && l.now === "Will be removed"), JSON.stringify(b.plan.say));
  // One the AI only saw the start of isn't written over, and can be added to.
  const long = await add("Long", { description: "word ".repeat(2000).trim() });
  const seen = result(await turn(ana, call("get_task", { task: code(long) })));
  assert.deepEqual([seen.description_cut, seen.description.length], [true, 8000]);
  assert.match((await turn(ana, call("change_tasks", { tasks: [{ task: code(long), description: "Short" }] }))).text, /too long to replace here/);
  const c = await turn(ana, call("change_tasks", { tasks: [{ task: code(long), add_to_description: "The end" }] }));
  await turn(ana, { chat: c.chat, yes: true });
  assert.ok((await row(long)).description.endsWith("word\n\nThe end"));
});

test("a day is the agency's day, and a long list goes on", async () => {
  // Eleven in the evening in New York is the next day in London.
  const t = await add("Late evening");
  good(await api(admin, "PATCH", `tasks?id=eq.${t.id}&select=id`, { done_at: "2026-12-15T04:00:00Z", created_at: "2026-12-15T04:00:00Z" }));
  const find = async (q) => result(await turn(ana, call("find_tasks", { state: "all", ...q }))).tasks.map((x) => x.title);
  assert.deepEqual(await find({ done_from: "2026-12-14", done_to: "2026-12-14" }), ["Late evening"]);
  assert.deepEqual(await find({ done_from: "2026-12-15", done_to: "2026-12-15" }), []);
  const all = await find({ limit: 60 }), a = await find({ limit: 2 }), b = await find({ limit: 2, after: 2 });
  assert.deepEqual([...a, ...b], all.slice(0, 4));
  assert.equal(result(await turn(ana, call("list_projects", {}))).found, 2);
});
