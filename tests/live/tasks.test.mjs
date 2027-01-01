// Better tasks on the real database: formatted text, subtasks anywhere, relations, labels, copies, archive, trash, drafts, the Inbox
// and reminders. Needs npm run db:reset first, and .env.local. Run with: npm run test:projects
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { before, test } from "node:test";
import { admin, api, person, rpc } from "./kit.mjs";

const good = (r) => (assert.ok(r.ok, JSON.stringify(r.data)), r.data);
const bad = (r, why) => (assert.equal(r.ok, false, "should be refused"), why && assert.match(r.data.message, why));
const cell = (who, id, key, value, type = "task") => rpc(who, "update_record", { p_type: type, p_id: id, p_key: key, p_value: value });

// Ana owns the agency. Max and Mia are members. Zed has an agency of his own.
let ana, max, mia, zed, ws, wsZ;
const project = async (who, name, more = {}) => good(await rpc(who, "project_create", { p_ws: ws, p_name: name, ...more }));
const add = async (who, more) => good(await api(who, "POST", "tasks?select=*", { workspace_id: ws, title: "Task", ...more }))[0];
const task = async (id, who = ana) => good(await api(who, "GET", `tasks?id=eq.${id}&select=*,project_states(name,kind)`))[0];
const around = async (id, who = ana) => good(await rpc(who, "task_around", { p_task: id }));
const news = async (who, id) => good(await api(who, "GET", `notices?task_id=eq.${id}&select=*&order=created_at,id`));
const close = async (id) => good(await cell(ana, id, "done_at", new Date().toISOString()));
const say = (...parts) => ({ type: "doc", content: [{ type: "paragraph", content: parts.map((x) => (typeof x === "string" ? { type: "text", text: x } : x)) }] });
const at = (who, label) => ({ type: "mention", attrs: { id: who.id, label } });

before(async () => {
  [ana, max, mia, zed] = await Promise.all(["anna", "max", "mia", "zed"].map((n) => person(n)));
  ws = good(await rpc(ana, "create_workspace", { p_name: "Agency A", p_timezone: "America/New_York" }));
  wsZ = good(await rpc(zed, "create_workspace", { p_name: "Agency Z" }));
  for (const who of [max, mia]) good(await rpc(who, "invite_accept", { p_token: good(await rpc(ana, "invite_create", { p_ws: ws, p_email: who.email, p_role: "member" })) }));
  good(await api(admin, "PATCH", "mail_power?is_on=eq.false", { is_on: true }));
});

test("only known formatting is saved, and the plain text follows it", async () => {
  const p = await project(ana, "Text");
  const pic = randomUUID();
  const doc = {
    type: "doc",
    evil: 1,
    content: [
      { type: "heading", attrs: { level: 9, onclick: "x" }, content: [{ type: "text", text: "Brief" }] },
      { type: "script", content: [{ type: "text", text: "alert(1)" }] },
      { type: "paragraph", content: [
        { type: "text", text: "Read " },
        { type: "text", text: "this", marks: [{ type: "bold" }, { type: "link", attrs: { href: "javascript:alert(1)" } }, { type: "glow" }] },
        { type: "text", text: " page", marks: [{ type: "link", attrs: { href: "https://example.com/a?b=1", onclick: "x" } }] },
      ] },
      { type: "taskList", content: [{ type: "taskItem", attrs: { checked: true }, content: [{ type: "paragraph", content: [{ type: "text", text: "Ask" }] }] }] },
      { type: "orderedList", content: [{ type: "listItem", content: [{ type: "paragraph", content: [{ type: "text", text: "One" }] }] }, { type: "listItem", content: [{ type: "paragraph", content: [{ type: "text", text: "Two" }] }] }] },
      { type: "picture", attrs: { file: pic, src: "https://spy.example/x.png" } },
      { type: "picture", attrs: { file: "https://spy.example/x.png" } },
      { type: "table", content: [{ type: "tableRow", content: ["A", "B"].map((x) => ({ type: "tableHeader", attrs: { colspan: 1, rowspan: 1, colwidth: [120] }, content: [{ type: "paragraph", content: [{ type: "text", text: x }] }] })) }] },
    ],
  };
  const t = await add(ana, { project_id: p, doc });
  const flat = JSON.stringify(t.doc);
  for (const x of ["javascript", "onclick", "script", "glow", "spy.example", "evil"]) assert.ok(!flat.includes(x), x);
  assert.ok(flat.includes("https://example.com/a?b=1") && flat.includes(pic) && flat.includes("[120]"));
  assert.equal(t.doc.content[0].attrs.level, 3);
  assert.equal(t.description, "Brief\nRead this page\n[x] Ask\n1. One\n2. Two\n[Picture]\nA | B");
  bad(await api(ana, "POST", "tasks", { workspace_id: ws, project_id: p, title: "x", doc: { type: "paragraph" } }), /can't be saved/);
  bad(await api(ana, "POST", "tasks", { workspace_id: ws, project_id: p, title: "x", doc: say("a".repeat(400_001)) }), /too long/);
  // Nested deeper than any person would.
  let deep = { type: "paragraph", content: [{ type: "text", text: "in" }] };
  for (let i = 0; i < 500; i++) deep = { type: "blockquote", content: [deep] };
  assert.equal((await add(ana, { project_id: p, doc: { type: "doc", content: [deep] } })).description, "");
  // Plain text from a list or an older screen takes the place of the formatted one.
  good(await cell(ana, t.id, "description", "Plain now"));
  assert.deepEqual([(await task(t.id)).doc, (await task(t.id)).description], [null, "Plain now"]);
});

test("a table's header keeps what its columns hold, and nothing else", async () => {
  const p = await project(ana, "Columns"), head = (attrs, type = "tableHeader") => ({ type, attrs: { colspan: 1, rowspan: 1, ...attrs }, content: [{ type: "paragraph" }] });
  const options = [{ name: "High", tone: "red", evil: "x" }, { name: "Low", tone: "javascript" }, { name: "" }, "x", { tone: "red" }];
  const t = await add(ana, { project_id: p, doc: { type: "doc", content: [{ type: "table", content: [{ type: "tableRow", content: [head({ col: "choice", options }), head({ col: "number", options }), head({ col: "evil" }), head({ col: "choice", options: "x" }), head({ col: "date" }, "tableCell")] }] }, { type: "paragraph", content: [{ type: "text", text: "x" }] }] } });
  assert.deepEqual(t.doc.content[0].content[0].content.map((c) => { const { colspan, rowspan, ...more } = c.attrs; return colspan === 1 && rowspan === 1 && more; }), [{ col: "choice", options: [{ name: "High", tone: "red" }, { name: "Low", tone: "gray" }] }, { col: "number" }, {}, { col: "choice" }, {}]);
});

test("nobody saves over a description they haven't read, and every version can come back", async () => {
  const p = await project(ana, "Versions");
  const t = await add(ana, { project_id: p, doc: say("First") });
  assert.equal(good(await rpc(max, "task_write", { p_task: t.id, p_rev: 0, p_doc: say("Second") })), 1);
  bad(await rpc(ana, "task_write", { p_task: t.id, p_rev: 0, p_doc: say("Lost") }), /Someone else changed/);
  assert.equal(good(await rpc(max, "task_write", { p_task: t.id, p_rev: 1, p_doc: say("Second, better") })), 2);
  const versions = async () => good(await api(ana, "GET", `task_versions?task_id=eq.${t.id}&select=author_id,description,doc&order=id`));
  const v = await versions();
  assert.deepEqual(v.map((x) => [x.author_id, x.description]), [[ana.id, "First"], [max.id, "Second, better"]], "one person's quick changes are one version");
  good(await rpc(ana, "task_write", { p_task: t.id, p_rev: 2, p_doc: v[0].doc }));
  assert.equal((await task(t.id)).description, "First");
  assert.equal(good(await rpc(ana, "task_write", { p_task: t.id, p_rev: 3 })), 4);
  assert.deepEqual([(await task(t.id)).description, (await task(t.id)).doc], ["", null], "emptied");
  bad(await rpc(zed, "task_write", { p_task: t.id, p_rev: 4, p_text: "In" }), /not found/);
  bad(await api(ana, "POST", "task_versions", { workspace_id: ws, task_id: t.id, description: "Made up" }));
});

test("subtasks go deep and across projects, never in a circle", async () => {
  const [p, q] = [await project(ana, "Here"), await project(ana, "There")];
  const [a, b] = [await add(ana, { project_id: p, title: "A" }), await add(ana, { project_id: q, title: "B" })];
  good(await cell(ana, b.id, "parent_id", a.id));
  const c = await add(ana, { project_id: p, title: "C", parent_id: b.id });
  bad(await cell(ana, a.id, "parent_id", a.id), /inside itself/);
  bad(await cell(ana, a.id, "parent_id", c.id), /inside itself/);
  assert.deepEqual((await around(c.id)).above.map((x) => x.title), ["A", "B"]);
  await close(c.id);
  assert.deepEqual(good(await rpc(ana, "task_counts", { p_ws: ws, p_project: q })), [{ task_id: b.id, subs: 1, done: 1, blocked: false, files: 0, links: 0, comments: 0 }]);
  // Moving A takes along what's in its project. B and what's under it stay.
  const own = await add(ana, { project_id: p, title: "Own", parent_id: a.id });
  const r = await project(ana, "Third");
  good(await cell(ana, a.id, "project_id", r));
  assert.deepEqual([(await task(own.id)).project_id, (await task(b.id)).project_id, (await task(b.id)).parent_id], [r, q, a.id]);
  let up = await add(ana, { project_id: p });
  for (let i = 0; i < 19; i++) up = await add(ana, { project_id: p, parent_id: up.id });
  const last = await api(ana, "POST", "tasks?select=id", { workspace_id: ws, project_id: p, title: "Too deep", parent_id: up.id });
  if (last.ok) bad(await api(ana, "POST", "tasks", { workspace_id: ws, project_id: p, title: "Too deep", parent_id: last.data[0].id }), /20 levels/);
  // Two tasks moved into each other at the same moment: one of them is refused.
  const [x, y] = [await add(ana, { project_id: p }), await add(ana, { project_id: p })];
  const both = await Promise.all([cell(ana, x.id, "parent_id", y.id), cell(max, y.id, "parent_id", x.id)]);
  assert.equal(both.filter((z) => z.ok).length, 1);
});

test("a private task shows its existence and nothing else", async () => {
  const [open, shut] = [await project(ana, "Open"), await project(ana, "Shut", { p_private: true })];
  const t = await add(ana, { project_id: open, title: "Seen" });
  const s = await add(ana, { project_id: shut, title: "Secret name", labels: ["Hush"] });
  good(await rpc(ana, "task_relate", { p_task: t.id, p_other: s.id, p_kind: "blocked" }));
  const kid = await add(ana, { project_id: shut, title: "Secret child", parent_id: t.id });
  const his = await around(t.id, max);
  assert.deepEqual([his.relations[0].kind, his.relations[0].task, his.hidden_subs], ["blocked", null, 1]);
  assert.ok(!JSON.stringify(his).includes("Secret") && !JSON.stringify(his).includes(s.id));
  assert.deepEqual(good(await rpc(max, "task_counts", { p_ws: ws, p_project: open })), [{ task_id: t.id, subs: 0, done: 0, blocked: true, files: 0, links: 0, comments: 0 }]);
  // From the other side: a public task under a private one.
  const under = await add(ana, { project_id: open, title: "Under", parent_id: s.id });
  assert.deepEqual((await around(under.id, max)).above, [null]);
  assert.equal(await around(s.id, max), null);
  assert.equal(await around(t.id, zed), null);
  for (const [who, other] of [[max, s.id], [zed, t.id]]) {
    bad(await rpc(who, "task_relate", { p_task: who === max ? t.id : other, p_other: other, p_kind: "related" }), /not found/);
    bad(await rpc(who, "task_copy", { p_task: other }), /not found/);
    assert.equal(good(await rpc(who, "task_trash", { p_ids: [other] })), 0);
    assert.equal(good(await rpc(who, "task_archive", { p_ids: [other], p_on: true })), 0);
  }
  bad(await cell(max, t.id, "parent_id", s.id), /not found/);
  bad(await rpc(max, "task_copy", { p_task: t.id, p_project: shut }), /not found/);
  assert.deepEqual(good(await rpc(max, "task_find", { p_ws: ws, p_words: "Secret" })), []);
  assert.equal(good(await rpc(ana, "task_find", { p_ws: ws, p_words: "Secret" })).length, 2);
  assert.deepEqual(good(await api(max, "GET", `task_labels?project_id=eq.${shut}&select=id`)), []);
  bad(await rpc(max, "task_label_save", { p_ws: ws, p_project: shut, p_name: "In" }), /not found/);
  bad(await api(max, "GET", "task_relations?select=id"), /denied/);
  bad(await api(max, "POST", "task_links", { workspace_id: ws, task_id: kid.id, url: "https://a.example" }));
  bad(await api(max, "POST", "task_reactions", { workspace_id: ws, task_id: kid.id, emoji: "👍" }));
  bad(await api(max, "POST", "task_followers", { workspace_id: ws, task_id: kid.id, user_id: max.id }));
});

test("relations: one per pair, read from both sides", async () => {
  const p = await project(ana, "Relations");
  const [a, b] = [await add(ana, { project_id: p, title: "A" }), await add(ana, { project_id: p, title: "B" })];
  good(await rpc(max, "task_relate", { p_task: a.id, p_other: b.id, p_kind: "blocks" }));
  assert.deepEqual([(await around(a.id)).relations[0].kind, (await around(b.id)).relations[0].kind], ["blocks", "blocked"]);
  good(await rpc(max, "task_relate", { p_task: a.id, p_other: b.id, p_kind: "blocked", p_replace: true }));
  assert.deepEqual((await around(a.id)).relations.map((x) => [x.kind, x.task.title]), [["blocked", "B"]], "they can't block each other");
  await close(b.id);
  assert.deepEqual(good(await rpc(ana, "task_counts", { p_ws: ws, p_project: p })), [], "what's done blocks nothing");
  good(await rpc(ana, "task_relate", { p_task: a.id, p_other: b.id, p_kind: "duplicated", p_replace: true }));
  assert.equal((await around(b.id)).relations[0].kind, "duplicate");
  bad(await rpc(ana, "task_relate", { p_task: a.id, p_other: a.id, p_kind: "related" }), /another task/);
  good(await rpc(ana, "task_unrelate", { p_task: b.id, p_id: (await around(b.id)).relations[0].id }));
  assert.deepEqual((await around(a.id)).relations, []);
});

test("a second link between two tasks doesn't take the first one's place by itself", async () => {
  const p = await project(ana, "Second links");
  const [a, b] = [await add(ana, { project_id: p, title: "A" }), await add(ana, { project_id: p, title: "B" })];
  const link = (who, x, y, kind, more = {}) => rpc(who, "task_relate", { p_task: x.id, p_other: y.id, p_kind: kind, ...more });
  const kinds = async (x) => (await around(x.id)).relations.map((r) => r.kind);
  good(await link(max, a, b, "blocks"));
  const no = await link(max, b, a, "related");
  bad(no, /^\w+-1 already blocks \w+-2$/);
  assert.equal(no.data.hint, "linked");
  assert.deepEqual(await kinds(a), ["blocks"]);
  // The same one again is nothing new, from either side.
  const before = good(await api(ana, "GET", `task_events?task_id=eq.${a.id}&field=eq.relation&select=id`)).length;
  good(await link(max, a, b, "blocks"));
  good(await link(max, b, a, "blocked"));
  assert.equal(good(await api(ana, "GET", `task_events?task_id=eq.${a.id}&field=eq.relation&select=id`)).length, before);
  good(await link(max, a, b, "related", { p_replace: true }));
  assert.deepEqual(await kinds(b), ["related"]);
});

test("tasks can't block each other in a circle, and one that's there can be taken apart", async () => {
  const p = await project(ana, "Circles");
  const t = [];
  for (const title of ["1", "2", "3", "4"]) t.push(await add(ana, { project_id: p, title }));
  const link = (x, y, kind, more = {}) => rpc(max, "task_relate", { p_task: t[x - 1].id, p_other: t[y - 1].id, p_kind: kind, ...more });
  good(await link(1, 2, "blocks"));
  good(await link(3, 2, "blocked"));
  bad(await link(3, 1, "blocks"), /-3 already waits for \w+-1, so it can't block it/);
  bad(await link(1, 3, "blocked"), /already waits for/);
  bad(await rpc(max, "task_tie", { p_a: t[2].id, p_b: t[0].id, p_kind: "blocks" }), /already waits for/);
  good(await link(1, 3, "blocks"));
  // What's in the trash holds nothing up.
  good(await api(ana, "POST", "rpc/task_trash", { p_ids: [t[1].id] }));
  good(await link(3, 1, "blocks", { p_replace: true }));
  // Two at the same moment: one of them would close the circle.
  const both = await Promise.all([link(1, 4, "blocks"), link(4, 3, "blocks")]);
  assert.equal(both.filter((r) => r.ok).length, 1);
  good(await rpc(ana, "task_purge", { p_ids: [t[1].id] }));
  // A circle from before this was refused comes apart.
  const q = [];
  for (const title of ["5", "6", "7"]) q.push(await add(ana, { project_id: p, title }));
  good(await api(admin, "POST", "task_relations", q.map((x, i) => ({ workspace_id: ws, a: x.id, b: q[(i + 1) % 3].id, kind: "blocks" }))));
  good(await rpc(max, "task_relate", { p_task: q[0].id, p_other: q[1].id, p_kind: "related", p_replace: true }));
  good(await rpc(max, "task_unrelate", { p_task: q[1].id, p_id: (await around(q[1].id)).relations.find((r) => r.kind === "blocks").id }));
  assert.deepEqual((await around(q[1].id)).relations.map((r) => r.kind), ["related"]);
});

test("labels, people and modules are put on and taken off, so nobody undoes someone else", async () => {
  const p = await project(ana, "Both at once");
  good(await cell(ana, p, "parts", ["modules"], "project"));
  const mod = async (name) => good(await api(ana, "POST", "modules?select=id", { workspace_id: ws, project_id: p, name }))[0].id;
  const [m1, m2] = [await mod("One"), await mod("Two")];
  const t = await add(ana, { project_id: p, labels: ["seo"], assignees: [ana.id], modules: [m1] });
  const put = (who, more) => rpc(who, "tasks_adjust", { p_ids: [t.id], ...more });
  (await Promise.all([put(max, { p_add_labels: ["urgent"], p_add_people: [max.id] }), put(mia, { p_add_labels: ["design"], p_drop_labels: ["SEO"], p_add_people: [mia.id] }), put(ana, { p_add_modules: [m2], p_drop_modules: [m1], p_drop_people: [ana.id] })])).forEach(good);
  const now = await task(t.id);
  assert.deepEqual([now.labels.sort(), now.assignees.sort(), now.modules], [["design", "urgent"], [max.id, mia.id].sort(), [m2]]);
  assert.equal(good(await rpc(zed, "tasks_adjust", { p_ids: [t.id], p_drop_modules: [m2] })), 0);
});

test("labels are made by typing, and renamed on every task", async () => {
  const p = await project(ana, "Labels");
  const a = await add(max, { project_id: p, labels: ["SEO", "seo", " Copy "] });
  assert.deepEqual(a.labels, ["SEO", "Copy"]);
  const b = await add(mia, { project_id: p, labels: ["sEo"] });
  assert.deepEqual(b.labels, ["SEO"]);
  const list = async () => good(await api(ana, "GET", `task_labels?project_id=eq.${p}&select=id,name,color,grp&order=position`));
  const [seo, copy] = await list();
  assert.deepEqual([seo.name, copy.name, seo.color !== copy.color], ["SEO", "Copy", true]);
  bad(await rpc(max, "task_label_save", { p_ws: ws, p_project: p, p_name: "Search", p_id: seo.id }), /lead and admins/);
  bad(await rpc(ana, "task_label_save", { p_ws: ws, p_project: p, p_name: "copy", p_id: seo.id }), /has this name/);
  good(await rpc(ana, "task_label_save", { p_ws: ws, p_project: p, p_name: "Search", p_color: "red", p_group: "Channel", p_id: seo.id }));
  assert.deepEqual([(await task(a.id)).labels, (await task(b.id)).labels], [["Search", "Copy"], ["Search"]]);
  assert.equal(good(await api(ana, "GET", `task_events?task_id=eq.${a.id}&field=eq.labels&select=id`)).length, 0, "a new name isn't a change of the task");
  good(await rpc(ana, "task_labels_order", { p_project: p, p_ids: [copy.id, seo.id] }));
  assert.deepEqual((await list()).map((x) => x.name), ["Copy", "Search"]);
  good(await rpc(ana, "task_label_remove", { p_id: seo.id }));
  assert.deepEqual((await task(a.id)).labels, ["Copy"]);
  // Many tasks at once.
  assert.equal(good(await rpc(ana, "tasks_adjust", { p_ids: [a.id, b.id], p_add_labels: ["Urgent"], p_drop_labels: ["Copy"], p_add_people: [mia.id] })), 2);
  assert.deepEqual([(await task(a.id)).labels, (await task(b.id)).labels, (await task(b.id)).assignees], [["Urgent"], ["Urgent"], [mia.id]]);
  assert.equal(good(await rpc(zed, "tasks_adjust", { p_ids: [a.id], p_add_labels: ["In"] })), 0);
  assert.deepEqual(good(await api(zed, "GET", "task_labels?select=id")), []);
});

test("a copy leaves the parent behind, and what doesn't exist in the other project", async () => {
  const [p, q] = [await project(ana, "Original"), await project(ana, "Copies", { p_private: true })];
  const up = await add(ana, { project_id: p });
  const pic = randomUUID();
  const t = await add(ana, { project_id: p, title: "Copy me", parent_id: up.id, labels: ["Both", "One"], assignees: [ana.id, max.id], doc: { type: "doc", content: [{ type: "picture", attrs: { file: pic } }] } });
  good(await api(ana, "POST", "task_files", { id: pic, workspace_id: ws, task_id: t.id, name: "a.jpg", data: "aGVsbG8=", inline: true }));
  good(await api(ana, "POST", "task_files", { workspace_id: ws, task_id: t.id, name: "brief.pdf", data: "aGVsbG8=" }));
  good(await api(ana, "POST", "task_links", { workspace_id: ws, task_id: t.id, url: "https://example.com/brief", title: "Brief" }));
  bad(await api(ana, "POST", "task_links", { workspace_id: ws, task_id: t.id, url: "javascript:alert(1)" }));
  good(await rpc(ana, "task_label_save", { p_ws: ws, p_project: q, p_name: "both" }));
  const c = await task(good(await rpc(ana, "task_copy", { p_task: t.id, p_project: q })));
  assert.deepEqual([c.title, c.parent_id, c.labels, c.assignees, c.project_id, c.number], ["Copy me", null, ["both"], [ana.id], q, 1]);
  const files = good(await api(ana, "GET", `task_files?task_id=eq.${c.id}&select=id,inline`));
  assert.deepEqual([files.length, files[0].inline, files[0].id !== pic, c.doc.content[0].attrs.file === files[0].id], [1, true, true, true]);
  assert.equal(good(await api(ana, "GET", `task_links?task_id=eq.${c.id}&select=url`))[0].url, "https://example.com/brief");
  await close(t.id);
  assert.equal((await task(good(await rpc(max, "task_copy", { p_task: t.id })))).done_at, null, "a copy starts open");
  // Whoever the text names was told once, and a new mention in the copy still reaches them.
  const m = await add(ana, { project_id: p, doc: say("Ask ", at(mia, "Mia")), assignees: [max.id] });
  const twin = good(await rpc(ana, "task_copy", { p_task: m.id }));
  assert.deepEqual([(await news(mia, m.id)).length, (await news(mia, twin)).length, (await news(max, twin)).map((x) => x.kind)], [1, 0, ["assigned"]]);
  good(await rpc(ana, "task_write", { p_task: twin, p_rev: (await task(twin)).doc_rev, p_doc: say("Ask ", at(mia, "Mia"), " and ", at(max, "Max")), p_text: null }));
  assert.deepEqual([(await news(mia, twin)).length, (await news(max, twin)).map((x) => x.kind).includes("mentioned")], [0, true]);
});

test("the archive takes closed tasks, which can then only be read", async () => {
  const p = await project(ana, "Archive");
  const t = await add(ana, { project_id: p });
  bad(await rpc(max, "task_archive", { p_ids: [t.id], p_on: true }), /Only done/);
  await close(t.id);
  assert.equal(good(await rpc(max, "task_archive", { p_ids: [t.id], p_on: true })), 1);
  assert.ok((await task(t.id)).archived_at);
  bad(await cell(ana, t.id, "title", "New"), /Restore this task/);
  bad(await cell(ana, t.id, "done_at", null), /Restore this task/);
  bad(await api(ana, "POST", "task_comments", { workspace_id: ws, task_id: t.id, body: "Hi" }), /Restore this task/);
  bad(await api(ana, "POST", "task_links", { workspace_id: ws, task_id: t.id, url: "https://a.example" }), /Restore this task/);
  bad(await api(ana, "POST", "tasks", { workspace_id: ws, project_id: p, title: "Sub", parent_id: t.id }), /Restore the parent/);
  // Straight through the table it stays as it was, and columns still take it along.
  const states = good(await api(ana, "GET", `project_states?project_id=eq.${p}&select=id,name,kind&order=position`));
  good(await rpc(ana, "project_states_save", { p_project: p, p_states: [...states.slice(0, 4), { name: "Shipped", kind: "done" }], p_was: states.map((s) => s.id) }));
  assert.equal((await task(t.id)).project_states.name, "Shipped");
  good(await rpc(max, "task_archive", { p_ids: [t.id], p_on: false }));
  good(await cell(ana, t.id, "title", "New"));
  good(await api(ana, "PATCH", `tasks?id=eq.${t.id}`, { archived_at: new Date().toISOString() }));
  assert.equal((await task(t.id)).archived_at, null);
});

test("the trash keeps a task and its subtasks as one item, and gives them back whole", async () => {
  const [p, q] = [await project(ana, "Trash"), await project(ana, "Elsewhere")];
  const a = await add(max, { project_id: p, title: "A", assignees: [mia.id] });
  const b = await add(max, { project_id: p, title: "B", parent_id: a.id });
  const c = await add(max, { project_id: p, title: "C", parent_id: b.id });
  const far = await add(max, { project_id: q, title: "Far", parent_id: a.id });
  good(await api(max, "POST", "task_comments", { workspace_id: ws, task_id: a.id, body: "Kept" }));
  assert.equal(good(await rpc(max, "delete_records", { p_type: "task", p_ids: [c.id, a.id] })), 2, "a child picked with its parent counts");
  for (const x of [a, b, c]) assert.equal(await task(x.id), undefined);
  assert.equal((await task(far.id)).title, "Far", "another project's task stays");
  assert.deepEqual(good(await api(ana, "GET", `task_comments?task_id=eq.${a.id}&select=id`)), []);
  assert.deepEqual(await news(mia, a.id), []);
  const trash = async (who) => good(await rpc(who, "task_trash_list", { p_ws: ws })).map((x) => [x.title, x.more]);
  assert.deepEqual([await trash(max), await trash(ana), await trash(mia), await trash(zed)], [[["A", 2]], [["A", 2]], [], []]);
  bad(await api(max, "DELETE", `tasks?id=eq.${far.id}`), /denied/);
  bad(await api(max, "PATCH", `tasks?id=eq.${far.id}`, { trash_id: randomUUID(), trashed_at: new Date().toISOString(), title: null }));
  // Meanwhile its column goes.
  const states = good(await api(ana, "GET", `project_states?project_id=eq.${p}&select=id,name,kind&order=position`));
  good(await rpc(ana, "project_states_save", { p_project: p, p_states: states.filter((s) => s.kind !== "todo"), p_was: states.map((s) => s.id) }));
  assert.equal(good(await rpc(mia, "task_restore", { p_ids: [a.id] })), 0, "she didn't delete it");
  assert.equal(good(await rpc(ana, "task_restore", { p_ids: [a.id] })), 1);
  assert.equal((await task(a.id)).project_states.kind, "backlog");
  assert.deepEqual([(await task(c.id)).parent_id, (await task(far.id)).parent_id], [b.id, a.id]);
  assert.equal(good(await api(ana, "GET", `task_comments?task_id=eq.${a.id}&select=body`))[0].body, "Kept");
  // For good.
  good(await rpc(max, "task_trash", { p_ids: [a.id] }));
  assert.equal(good(await rpc(mia, "task_purge", { p_ids: [a.id] })), 0);
  assert.equal(good(await rpc(max, "task_purge", { p_ids: [a.id] })), 1);
  assert.deepEqual([await trash(ana), (await task(far.id)).parent_id], [[], null]);
  assert.deepEqual(good(await api(admin, "GET", `tasks?id=in.(${a.id},${b.id},${c.id})&select=id`)), []);
});

test("comments answer each other one level deep, with reactions and votes", async () => {
  const p = await project(ana, "Talk");
  const t = await add(ana, { project_id: p });
  const post = async (who, more) => good(await api(who, "POST", "task_comments", { workspace_id: ws, task_id: t.id, ...more }))[0];
  const one = await post(ana, { doc: say("Look ", at(max, "Max"), at(zed, "Zed")) });
  assert.deepEqual([one.body, one.mentions], ["Look @Max@Zed", [max.id]], "nobody outside the team is told");
  const two = await post(max, { body: "Plain still works", parent_id: one.id });
  assert.equal((await post(mia, { doc: say("Third"), parent_id: two.id })).parent_id, one.id);
  bad(await api(ana, "POST", "task_comments", { workspace_id: ws, task_id: t.id, doc: say("  ") }), /Write something/);
  const other = await add(ana, { project_id: p });
  bad(await api(ana, "POST", "task_comments", { workspace_id: ws, task_id: other.id, body: "x", parent_id: one.id }), /was deleted/);
  const react = (who, emoji, comment_id = one.id) => api(who, "POST", "task_reactions", { workspace_id: ws, task_id: t.id, comment_id, emoji });
  good(await react(max, "👍")); good(await react(max, "🎉")); good(await react(max, "👎"));
  bad(await react(max, "🎉")); bad(await react(max, "<b>"));
  good(await react(max, "👍", null));
  assert.deepEqual(good(await api(ana, "GET", `task_reactions?comment_id=eq.${one.id}&select=emoji&order=created_at`)).map((x) => x.emoji), ["🎉", "👎"]);
  bad(await react(max, "👀", (await api(ana, "POST", "task_comments", { workspace_id: ws, task_id: other.id, body: "x" })).data[0].id));
  // Its answers stay when a comment goes.
  good(await api(ana, "DELETE", `task_comments?id=eq.${one.id}`));
  assert.equal(good(await api(ana, "GET", `task_comments?id=eq.${two.id}&select=parent_id`))[0].parent_id, null);
});

test("the Inbox: who hears what, once, and never about their own work", async () => {
  const p = await project(ana, "Inbox");
  const t = await add(ana, { project_id: p, title: "News", assignees: [max.id] });
  const kinds = async (who) => (await news(who, t.id)).map((x) => [x.kind, x.count]);
  assert.deepEqual([await kinds(max), await kinds(ana), await kinds(mia)], [[["assigned", 1]], [], []]);
  good(await cell(ana, t.id, "priority", "high"));
  good(await cell(ana, t.id, "due_at", "2031-02-03"));
  const [todo, doing, review] = good(await api(ana, "GET", `project_states?project_id=eq.${p}&select=id,name&order=position`)).slice(1, 4);
  good(await cell(ana, t.id, "state_id", doing.id));
  good(await cell(ana, t.id, "state_id", review.id));
  const his = await news(max, t.id);
  assert.deepEqual(his.map((x) => [x.kind, x.count]), [["assigned", 1], ["change", 2], ["state", 2]]);
  assert.deepEqual(his[1].data.fields.sort(), ["due_at", "priority"]);
  assert.deepEqual([his[2].data.was, his[2].data.now], [todo.name, review.name]);
  // Read, and the next one is a new line.
  good(await api(max, "PATCH", `notices?task_id=eq.${t.id}`, { read_at: new Date().toISOString() }));
  good(await api(ana, "POST", "task_comments", { workspace_id: ws, task_id: t.id, doc: say("Hi ", at(mia, "Mia")) }));
  assert.deepEqual([(await kinds(max)).at(-1), await kinds(mia)], [["comment", 1], [["mentioned", 1]]]);
  good(await api(max, "POST", "task_comments", { workspace_id: ws, task_id: t.id, body: "Thanks" }));
  assert.deepEqual([await kinds(ana), (await kinds(mia)).at(-1)], [[["comment", 1]], ["comment", 1]], "a mention follows the task too");
  // Mia stops following. Only being named or assigned reaches her.
  good(await api(mia, "PATCH", `task_followers?task_id=eq.${t.id}&user_id=eq.${mia.id}`, { following: false }));
  good(await api(max, "POST", "task_comments", { workspace_id: ws, task_id: t.id, body: "Again" }));
  assert.equal((await news(mia, t.id)).find((x) => x.kind === "comment").count, 1);
  bad(await api(mia, "PATCH", `notices?task_id=eq.${t.id}`, { user_id: max.id }));
  assert.deepEqual(good(await api(mia, "PATCH", `notices?user_id=eq.${max.id}`, { read_at: null })), []);
  bad(await api(mia, "POST", "notices", { workspace_id: ws, user_id: max.id, task_id: t.id, kind: "due" }));
  // A whole project.
  good(await api(mia, "POST", "project_followers", { workspace_id: ws, project_id: p }));
  const n = await add(ana, { project_id: p, title: "Fresh" });
  assert.deepEqual((await news(mia, n.id)).map((x) => x.kind), ["created"]);
  good(await cell(ana, t.id, "priority", "low"));
  assert.ok(!(await kinds(mia)).some(([k]) => k === "change"), "she left this one");
  // Closed off, it's gone from the Inbox of whoever can't open it.
  good(await cell(ana, p, "private", true, "project"));
  assert.deepEqual([await kinds(mia), (await kinds(max)).length > 0], [[], true]);
});

test("news by email only for who asked, and grouped", async () => {
  const p = await project(ana, "Letters");
  const t = await add(ana, { project_id: p, title: "Post", assignees: [max.id, mia.id] });
  good(await api(mia, "POST", "task_mail", { workspace_id: ws, comments: true, states: true }));
  good(await api(ana, "POST", "task_comments", { workspace_id: ws, task_id: t.id, body: "One" }));
  good(await api(ana, "POST", "task_comments", { workspace_id: ws, task_id: t.id, body: "Two" }));
  good(await cell(ana, t.id, "priority", "high"));
  await close(t.id);
  const mails = async (who) => good(await api(admin, "GET", `emails?to_email=eq.${encodeURIComponent(who.email)}&kind=eq.team_update&select=data`)).map((x) => [x.data.count, x.data.lines.map((l) => l.text)]);
  assert.deepEqual([await mails(max), await mails(mia)], [[], [[3, ["Commented: One", "Commented: Two", "Moved it from To do to Done"]]]]);
});

test("a due reminder comes once, in the agency's morning", async () => {
  const p = await project(ana, "Due");
  const t = await add(ana, { project_id: p, title: "Soon", due_at: "2031-05-10", assignees: [max.id, mia.id] });
  const u = await add(ana, { project_id: p, title: "Sooner", due_at: "2031-05-09", assignees: [max.id] });
  const gone = await add(ana, { project_id: p, title: "Gone", due_at: "2031-05-09", assignees: [max.id] });
  good(await rpc(ana, "task_trash", { p_ids: [gone.id] }));
  good(await api(admin, "POST", "task_mail?on_conflict=workspace_id,user_id", { workspace_id: ws, user_id: ana.id }));
  good(await api(mia, "PATCH", `task_mail?user_id=eq.${mia.id}`, { due_days: -1 }));
  const tick = async (now) => good(await rpc(admin, "task_tick", { p_now: now }));
  const due = async (who, x) => (await news(who, x.id)).filter((n) => n.kind === "due").length;
  // 7 in the morning in New York.
  await tick("2031-05-09T11:00:00Z");
  assert.deepEqual([await due(max, t), await due(max, u)], [0, 0]);
  await Promise.all([tick("2031-05-09T12:30:00Z"), tick("2031-05-09T12:30:00Z")]);
  await tick("2031-05-10T13:00:00Z");
  assert.deepEqual([await due(max, t), await due(max, u), await due(mia, t)], [1, 1, 0]);
  const mail = good(await api(admin, "GET", `emails?to_email=eq.${encodeURIComponent(max.email)}&kind=eq.team_due&select=data`));
  assert.deepEqual(mail.map((m) => m.data.tasks.map((x) => x.title)), [["Sooner", "Soon"]]);
  // Given later the same day: in the Inbox, and no second email.
  const late = await add(ana, { project_id: p, title: "Late", due_at: "2031-05-11", assignees: [max.id] });
  await tick("2031-05-10T18:00:00Z");
  const sent = good(await api(admin, "GET", `emails?to_email=eq.${encodeURIComponent(max.email)}&kind=eq.team_due&select=id`)).length;
  const later = await add(ana, { project_id: p, title: "Later", due_at: "2031-05-11", assignees: [max.id] });
  await tick("2031-05-10T19:00:00Z");
  assert.deepEqual([await due(max, late), await due(max, later)], [1, 1]);
  assert.equal(good(await api(admin, "GET", `emails?to_email=eq.${encodeURIComponent(max.email)}&kind=eq.team_due&select=id`)).length, sent);
  for (const fn of ["task_tick", "task_tidy"]) bad(await rpc(ana, fn, { p_now: "2040-01-01T00:00:00Z" }), /denied/);
});

test("the daily tidy: old trash, and pictures nothing shows", async () => {
  const p = await project(ana, "Tidy");
  const [old, kept] = [await add(ana, { project_id: p }), await add(ana, { project_id: p })];
  const [used, loose] = [randomUUID(), randomUUID()];
  for (const id of [used, loose]) good(await api(ana, "POST", "task_files", { id, workspace_id: ws, task_id: kept.id, name: "a.jpg", data: "aGVsbG8=", inline: true }));
  good(await rpc(ana, "task_write", { p_task: kept.id, p_rev: 0, p_doc: { type: "doc", content: [{ type: "picture", attrs: { file: used } }] } }));
  good(await rpc(ana, "task_trash", { p_ids: [old.id] }));
  const soon = new Date(Date.now() + 59 * 86_400_000).toISOString();
  good(await api(admin, "PATCH", "task_chores?one=eq.true", { ran_on: null }));
  good(await rpc(admin, "task_tidy", { p_now: soon }));
  assert.equal(good(await api(admin, "GET", `tasks?id=eq.${old.id}&select=id`)).length, 1);
  assert.deepEqual(good(await api(ana, "GET", `task_files?task_id=eq.${kept.id}&select=id`)).map((f) => f.id), [used]);
  good(await rpc(admin, "task_tidy", { p_now: new Date(Date.now() + 61 * 86_400_000).toISOString() }));
  assert.equal(good(await api(admin, "GET", `tasks?id=eq.${old.id}&select=id`)).length, 0);
  good(await api(admin, "PATCH", "task_chores?one=eq.true", { ran_on: null }));
});

test("drafts are only for whoever writes them", async () => {
  const p = await project(ana, "Drafts");
  const d = good(await api(max, "POST", "task_drafts", { workspace_id: ws, project_id: p, data: { title: "Later", doc: { type: "doc", content: [{ type: "iframe" }, ...say("Text").content] } } }))[0];
  assert.deepEqual(d.data.doc, say("Text"));
  for (const who of [ana, mia, zed]) assert.deepEqual(good(await api(who, "GET", "task_drafts?select=id")), []);
  good(await api(max, "PATCH", `task_drafts?id=eq.${d.id}`, { data: { title: "Sooner" } }));
  bad(await api(zed, "POST", "task_drafts", { workspace_id: wsZ, project_id: p, data: {} }));
  good(await api(max, "DELETE", `task_drafts?id=eq.${d.id}`));
});

test("a project's default assignee can always open it", async () => {
  const p = await project(ana, "Default", { p_private: true });
  bad(await cell(ana, p, "default_assignee", max.id, "project"), /Add this person/);
  good(await api(ana, "POST", "project_members", { project_id: p, workspace_id: ws, user_id: max.id }));
  good(await cell(ana, p, "default_assignee", max.id, "project"));
  bad(await cell(max, p, "default_assignee", null, "project"), /lead and admins/);
});

test("following is one press, again and again, and only for yourself", async () => {
  const p = await project(ana, "Follow");
  const t = await add(ana, { project_id: p });
  const press = (who, following, user_id = who.id, task_id = t.id) => fetch(`${process.env.REST_URL}/task_followers?on_conflict=task_id,user_id`, { method: "POST", headers: { "Content-Type": "application/json", apikey: process.env.SUPABASE_PUBLISHABLE_KEY, Authorization: `Bearer ${who.token}`, Prefer: "resolution=merge-duplicates" }, body: JSON.stringify({ task_id, workspace_id: ws, user_id, following }) });
  for (const on of [true, false, true]) assert.equal((await press(max, on)).ok, true);
  assert.equal((await press(max, false, ana.id)).ok, false);
  const shut = await add(ana, { project_id: await project(ana, "Shut follow", { p_private: true }) });
  assert.equal((await press(max, true, max.id, shut.id)).ok, false);
  bad(await api(max, "PATCH", `task_followers?task_id=eq.${t.id}&user_id=eq.${max.id}`, { task_id: shut.id }));
  assert.equal(good(await api(max, "GET", `task_followers?task_id=eq.${t.id}&user_id=eq.${max.id}&select=following`))[0].following, true);
});

test("news on a snoozed line is a new line", async () => {
  const t = await add(ana, { project_id: await project(ana, "Snooze"), doc: say("Ask ", at(max, "Max")) });
  const [n] = await news(max, t.id);
  good(await api(max, "PATCH", `notices?id=eq.${n.id}`, { snoozed_until: "2099-01-01T00:00:00Z" }));
  good(await api(ana, "POST", "task_comments", { workspace_id: ws, task_id: t.id, body: "@Max?", mentions: [max.id] }));
  const now = (await news(max, t.id)).filter((x) => x.kind === "mentioned");
  assert.deepEqual([now.length, now.filter((x) => !x.snoozed_until).length], [2, 1]);
});

test("who new tasks go to is cleared once they can't open the project", async () => {
  const p = await project(ana, "Default", { p_private: true });
  const to = async () => good(await api(ana, "GET", `projects?id=eq.${p}&select=default_assignee`))[0].default_assignee;
  good(await api(ana, "POST", "project_members", { project_id: p, workspace_id: ws, user_id: mia.id }));
  good(await cell(ana, p, "default_assignee", mia.id, "project"));
  assert.equal(await to(), mia.id);
  good(await api(ana, "DELETE", `project_members?project_id=eq.${p}&user_id=eq.${mia.id}`));
  assert.equal(await to(), null);
});

test("projects whose tasks are inside each other are deleted together", async () => {
  for (const flip of [false, true]) {
    const [a, b] = [await project(ana, "Del A"), await project(ana, "Del B")];
    const [up, down] = flip ? [b, a] : [a, b];
    const t = await add(ana, { project_id: up });
    await add(ana, { project_id: down, parent_id: t.id });
    good(await rpc(ana, "delete_records", { p_type: "project", p_ids: [a, b] }));
    assert.equal(good(await api(ana, "GET", `projects?id=in.(${a},${b})&select=id`)).length, 0);
  }
});

test("a parent in the trash isn't replaced by the one above it, and a reopened column empties the archive", async () => {
  const [p, q] = [await project(ana, "Up"), await project(ana, "Down")];
  const g = await add(ana, { project_id: p });
  const mid = await add(ana, { project_id: p, parent_id: g.id });
  const c = await add(ana, { project_id: q, parent_id: mid.id });
  good(await rpc(ana, "task_trash", { p_ids: [mid.id] }));
  assert.deepEqual((await around(c.id)).above, []);
  await close(g.id);
  good(await rpc(ana, "task_archive", { p_ids: [g.id], p_on: true }));
  const states = good(await api(ana, "GET", `project_states?project_id=eq.${p}&select=id,name,kind&order=position`));
  const next = states.map((s) => (s.kind === "done" ? { ...s, kind: "doing" } : s));
  good(await rpc(ana, "project_states_save", { p_project: p, p_states: [...next, { name: "Finished", kind: "done" }], p_was: states.map((s) => s.id) }));
  const now = await task(g.id);
  assert.deepEqual([now.done_at, now.archived_at], [null, null]);
});

test("a hidden comment is only for owners and admins, wherever it was", async () => {
  const p = await project(ana, "Calm talk"), t = await add(max, { project_id: p, title: "Talk", assignees: [mia.id] });
  const post = async (who, more) => good(await api(who, "POST", "task_comments?select=id", { workspace_id: ws, task_id: t.id, ...more }))[0].id;
  const list = async (who) => good(await api(who, "GET", `task_comments?task_id=eq.${t.id}&select=id&order=created_at`)).map((c) => c.id);
  const count = async () => good(await rpc(max, "task_counts", { p_ws: ws, p_project: p })).find((c) => c.task_id === t.id)?.comments ?? 0;
  const found = async (who) => good(await rpc(who, "search_all", { p_ws: ws, p_words: "zebrawords" })).filter((h) => h.kind === "comment").length;
  const waits = async () => good(await api(admin, "GET", `emails?state=eq.waiting&data->>id=eq.${t.id}&select=kind,data`));
  good(await api(admin, "PATCH", `task_mail?workspace_id=eq.${ws}&user_id=eq.${mia.id}`, { comments: true }));
  const kept = await post(max, { body: "Something kind" });
  const rude = await post(max, { doc: say("zebrawords ", at(ana, "anna")) }), answer = await post(mia, { body: "zebrawords too", parent_id: rude }), old = await post(max, { body: "hidden first", parent_id: rude });
  assert.ok((await waits()).length >= 2);
  // Changed after its email was written.
  good(await api(max, "PATCH", `task_comments?id=eq.${old}&select=id`, { body: "said another way" }));
  assert.match(JSON.stringify(await waits()), /hidden first/);
  bad(await rpc(max, "comment_hide", { p_id: rude, p_on: true }), /not found/);
  bad(await rpc(zed, "comment_hide", { p_id: rude, p_on: true }), /not found/);
  bad(await api(max, "PATCH", `task_comments?id=eq.${rude}&select=id`, { hidden_at: null }));
  good(await rpc(ana, "comment_hide", { p_id: old, p_on: true }));
  good(await rpc(ana, "comment_hide", { p_id: rude, p_on: true }));
  assert.deepEqual([await list(max), await list(mia), await list(ana)], [[kept], [kept], [kept, rude, answer, old]]);
  assert.deepEqual([await count(), await found(max), await found(ana)], [1, 0, 2]);
  for (const who of [ana, max, mia]) assert.doesNotMatch(JSON.stringify(await news(who, t.id)), /zebrawords/);
  assert.doesNotMatch(JSON.stringify(await waits()), /zebrawords|hidden first/);
  assert.match(JSON.stringify(await waits()), /Something kind/);
  assert.deepEqual(good(await api(max, "DELETE", `task_comments?id=eq.${rude}&select=id`)) ?? [], []);
  bad(await api(max, "POST", "task_comments", { workspace_id: ws, task_id: t.id, body: "x", parent_id: rude }), /was deleted/);
  const late = await post(ana, { body: "zebrawords between us", parent_id: rude });
  assert.deepEqual(await list(max), [kept]);
  bad(await rpc(ana, "comment_hide", { p_id: late, p_on: false }), /it answers first/);
  good(await rpc(ana, "comment_hide", { p_id: rude, p_on: false }));
  assert.deepEqual(await list(max), [kept, rude, answer, late], "what was hidden by itself stays hidden");
  // A deletion that names nothing takes only what its writer can see.
  const all = await fetch(`${process.env.REST_URL}/task_comments`, { method: "DELETE", headers: { apikey: process.env.SUPABASE_PUBLISHABLE_KEY ?? max.token, Authorization: `Bearer ${max.token}`, Prefer: "return=minimal" } });
  assert.ok(all.ok, await all.text());
  assert.ok((await list(ana)).includes(old));
  assert.ok(!(await list(ana)).includes(kept));
});
