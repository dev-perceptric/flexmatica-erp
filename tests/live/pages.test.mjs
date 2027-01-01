// Pages of projects and the wiki: who sees them, writing together, versions, comments, the trash and a page's link.
// Run with: npm run test:pages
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
const kim = await join("kim"), lee = await join("lee");
const text = (t, marks) => ({ type: "text", text: t, ...(marks ? { marks } : {}) });
const para = (...kids) => ({ type: "paragraph", ...(kids.length ? { content: kids } : {}) });
const doc = (...kids) => ({ type: "doc", content: kids });
const add = async (who, more = {}) => good(await rpc(who, "page_add", { p_ws: ws, ...more }));
const set = (who, p_page, d) => rpc(who, "page_set", { p_page, d });
const sees = async (who, id) => (await get(who, `pages?id=eq.${id}&select=id`)).length === 1;
const row = async (id, what = "*") => (await get(admin, `pages?id=eq.${id}&select=${what}`))[0];
const step = (n) => ({ stepType: "replace", from: n, to: n });
const write = (who, p_page, d, { epoch = 1, version = 0, n = 1, client: c = "client-1" } = {}) => rpc(who, "page_write", { p_page, p_epoch: epoch, p_version: version, p_steps: Array.from({ length: n }, (_, i) => step(i)), p_doc: d, p_client: c });
const cid = () => crypto.randomUUID();

test("a private page is its owner's and theirs who were picked, also what's inside it", async () => {
  const home = await add(kim, { p_title: "Handbook" }), own = await add(kim, { p_title: "Salary talk", p_private: true }), inside = await add(kim, { p_title: "Numbers", p_parent: own });
  assert.ok(await sees(lee, home));
  for (const p of [own, inside]) assert.deepEqual([await sees(kim, p), await sees(lee, p), await sees(ana, p), await sees(ben, p)], [true, false, false, false]);
  for (const [fn, more] of [["page_since", {}], ["page_set", { d: { title: "x" } }], ["page_trash", {}], ["page_move", {}]]) bad(await rpc(lee, fn, { p_page: inside, ...more }));
  bad(await rpc(lee, "page_add", { p_ws: ws, p_from: own }), /not found/);
  bad(await rpc(lee, "page_add", { p_ws: ws, p_parent: own }), /can't add/);
  bad(await api(lee, "POST", "page_comments", { workspace_id: ws, page_id: own, doc: doc(para(text("Hi"))) }));
  assert.ok(!good(await rpc(lee, "search_all", { p_ws: ws, p_words: "salary" })).length);
  assert.equal(good(await rpc(kim, "search_all", { p_ws: ws, p_words: "salary" }))[0].kind, "page");
  bad(await set(kim, inside, { private: false }), /on top/);
  good(await set(kim, own, { people: { [lee.id]: "view" } }));
  assert.ok(await sees(lee, inside));
  bad(await write(lee, inside, doc(para(text("x")))), /only be read/);
  bad(await set(lee, own, { people: {} }), /owner or an admin/);
  good(await set(kim, own, { people: { [lee.id]: "edit" } }));
  good(await write(lee, inside, doc(para(text("Mine too")))));
  bad(await set(lee, home, { private: true }), /owner/);
  // Making it open for all, and back.
  good(await set(kim, own, { private: false }));
  assert.ok(await sees(ana, inside));
  assert.deepEqual(await get(admin, `page_people?page_id=eq.${own}&select=user_id`), []);
});

test("a page of a private project stays with the project", async () => {
  const p = good(await rpc(kim, "project_create", { p_ws: ws, p_name: "Hush", p_private: true }));
  const page = await add(kim, { p_project: p, p_title: "Plan" });
  assert.deepEqual([await sees(kim, page), await sees(lee, page), await sees(ana, page), await sees(ben, page)], [true, false, true, false]);
  bad(await rpc(lee, "page_add", { p_ws: ws, p_project: p }), /can't add/);
  const wiki = await add(lee, { p_title: "Open" });
  bad(await rpc(lee, "page_move", { p_page: wiki, p_project: p }), /can't add/);
  good(await rpc(kim, "page_move", { p_page: page }));
  assert.ok(await sees(lee, page));
});

test("two people write at once and there's one order", async () => {
  const page = await add(kim, { p_title: "Together" });
  assert.deepEqual(good(await write(kim, page, doc(para(text("One"))), { n: 2 })), { version: 2, again: false });
  assert.deepEqual(good(await write(lee, page, doc(para(text("Two"))), { client: "client-2" })), { behind: true });
  const since = good(await rpc(lee, "page_since", { p_page: page, p_epoch: 1, p_version: 0 }));
  assert.deepEqual([since.version, since.steps.map((s) => s[1]), "doc" in since], [2, ["client-1", "client-1"], false]);
  good(await write(lee, page, doc(para(text("One Two"))), { version: 2, client: "client-2" }));
  assert.equal((await row(page)).body, "One Two");
  // At the same moment: one goes first.
  const both = await Promise.all([write(kim, page, doc(para(text("A"))), { version: 3 }), write(lee, page, doc(para(text("B"))), { version: 3, client: "client-2" })]);
  assert.deepEqual(both.map((r) => !!good(r).behind).sort(), [false, true]);
  assert.deepEqual((await get(admin, `page_steps?page_id=eq.${page}&select=version&order=version`)).map((s) => s.version), [1, 2, 3, 4]);
  // Too far behind gets the whole text.
  good(await write(kim, page, doc(para(text("Long"))), { version: 4, n: 800 }));
  const far = good(await rpc(lee, "page_since", { p_page: page, p_epoch: 1, p_version: 4 }));
  assert.ok("doc" in far || far.steps.length === 800);
  good(await write(kim, page, doc(para(text("Longer"))), { version: 804, n: 19990 }));
  assert.ok("doc" in good(await rpc(lee, "page_since", { p_page: page, p_epoch: 1, p_version: 4 })));
});

test("the text is cleaned, and everyone starts again when something was left out", async () => {
  const page = await add(kim), id = cid();
  const kept = doc(
    { type: "callout", attrs: { tone: "blue" }, content: [para(text("Mind this", [{ type: "comment", attrs: { id } }]))] },
    para({ type: "ref", attrs: { kind: "task", id } }), { type: "file", attrs: { file: id, name: "a.pdf", size: 12 } }, para(),
  );
  assert.equal(good(await write(kim, page, kept)).again, false);
  assert.deepEqual((await row(page)).doc, kept);
  assert.match((await row(page)).body, /Mind this\n\[Task\]\n\[a\.pdf\]/);
  const out = good(await write(kim, page, doc(para(text("ok")), { type: "script", content: [text("no")] }), { version: 1 }));
  assert.equal(out.again, true);
  const now = await row(page);
  assert.deepEqual([now.epoch, now.doc], [2, doc(para(text("ok")))]);
  assert.deepEqual(good(await write(kim, page, kept, { version: 2 })), { again: true }, "the old epoch is over");
  bad(await write(kim, page, doc(para(text("x".repeat(1000001)))), { version: 2, epoch: 2 }), /too long/);
  // Two empty lines are a text too, so positions stay right.
  good(await write(kim, page, doc(para(), para()), { version: 2, epoch: 2 }));
  assert.equal((await row(page)).doc.content.length, 2);
});

test("a stretch of writing is one version, and an old one can come back", async () => {
  const page = await add(kim, { p_title: "Log" });
  good(await write(kim, page, doc(para(text("First")))));
  good(await write(kim, page, doc(para(text("First and more"))), { version: 1 }));
  assert.deepEqual(await get(kim, `page_versions?page_id=eq.${page}&select=id`), []);
  good(await api(admin, "PATCH", `pages?id=eq.${page}`, { edited_at: new Date(Date.now() - 20 * 6e4).toISOString(), kept_at: new Date(Date.now() - 30 * 6e4).toISOString() }));
  good(await write(lee, page, doc(para(text("Lee's")), para()), { version: 2, client: "client-2" }));
  const [v] = await get(kim, `page_versions?page_id=eq.${page}&select=id,author_id,doc`);
  assert.deepEqual([v.author_id, v.doc], [kim.id, doc(para(text("First and more")))]);
  good(await rpc(lee, "page_version_restore", { p_page: page, p_id: v.id }));
  const now = await row(page);
  assert.deepEqual([now.doc, now.epoch], [v.doc, 2]);
  assert.equal((await get(kim, `page_versions?page_id=eq.${page}&select=id`)).length, 2, "the text of before is kept");
  good(await set(kim, page, { locked: true }));
  bad(await rpc(lee, "page_version_restore", { p_page: page, p_id: v.id }), /only be read/);
  bad(await set(lee, page, { locked: false }), /owner or an admin/);
  bad(await write(kim, page, doc(para(text("x"))), { version: 4, epoch: 2 }), /only be read/);
  good(await set(ana, page, { locked: false }));
});

test("the tree: moving, 8 levels, archive, trash and back", async () => {
  const [c] = good(await api(kim, "POST", "page_collections?select=id", { workspace_id: ws, name: "How we work" }));
  const top = await add(kim, { p_title: "Top", p_collection: c.id }), mid = await add(kim, { p_title: "Mid", p_parent: top }), low = await add(lee, { p_title: "Low", p_parent: mid });
  assert.deepEqual(await row(low, "root_id,collection_id"), { root_id: top, collection_id: c.id });
  bad(await rpc(kim, "page_move", { p_page: top, p_parent: low }), /inside itself/);
  bad(await rpc(lee, "page_move", { p_page: mid }), /owner or an admin/);
  let at = low;
  for (let i = 4; i <= 8; i++) at = await add(kim, { p_parent: at });
  bad(await rpc(kim, "page_add", { p_ws: ws, p_parent: at }), /8 levels/);
  const other = await add(kim, { p_title: "Other" });
  await add(kim, { p_parent: other });
  bad(await rpc(kim, "page_move", { p_page: other, p_parent: at }), /8 levels/);
  good(await rpc(kim, "page_move", { p_page: mid, p_parent: other }));
  assert.deepEqual(await row(at, "root_id,collection_id"), { root_id: other, collection_id: null });
  good(await set(kim, other, { archived: true }));
  assert.ok((await row(at)).archived_at);
  bad(await set(kim, mid, { archived: false }), /inside first/);
  bad(await write(kim, at, doc(para(text("x")))), /only be read/);
  good(await set(kim, other, { archived: false }));
  // Low goes first, then the one it's in.
  good(await rpc(lee, "page_trash", { p_page: low }));
  good(await rpc(kim, "page_trash", { p_page: other }));
  assert.ok(!(await sees(kim, mid)) && !(await sees(kim, at)));
  const trash = good(await rpc(kim, "page_trash_list", { p_ws: ws }));
  assert.equal(trash.find((t) => t.id === other).more, 2);
  good(await rpc(lee, "page_restore", { p_page: low }));
  assert.deepEqual(await row(at, "root_id,trashed_at"), { root_id: low, trashed_at: null });
  bad(await rpc(lee, "page_delete", { p_page: other }));
  good(await rpc(kim, "page_restore", { p_page: other }));
  assert.ok(await sees(lee, mid));
  good(await rpc(kim, "page_trash", { p_page: other }));
  good(await rpc(kim, "page_delete", { p_page: other }));
  assert.equal(await row(mid), undefined);
  good(await api(kim, "DELETE", `page_collections?id=eq.${c.id}`));
  assert.deepEqual(await row(top, "collection_id"), { collection_id: null });
});

test("comments, answers and mentions reach the Inbox of who may see the page", async () => {
  const page = await add(kim, { p_title: "Brief" }), at = (p, label) => ({ type: "mention", attrs: { id: p.id, label } });
  const say = async (who, d, more = {}) => good(await api(who, "POST", "page_comments?select=id", { workspace_id: ws, page_id: page, doc: d, ...more }))[0].id;
  const first = await say(lee, doc(para(text("Which date?"))), { quote: "in May" });
  await say(kim, doc(para(text("The 4th, "), at(ana, "Ana"))), { parent_id: first });
  const news = async (who) => (await get(who, `notices?page_id=eq.${page}&select=kind,actor_id,count`)).map((n) => [n.kind, n.actor_id]);
  assert.deepEqual([await news(kim), await news(lee), await news(ana)], [[["comment", lee.id]], [["comment", kim.id]], [["mentioned", kim.id]]]);
  good(await rpc(kim, "page_comment_settle", { p_id: first, p_on: true }));
  await say(lee, doc(para(text("Thanks"))), { parent_id: first });
  assert.equal((await get(kim, `page_comments?id=eq.${first}&select=settled_at`))[0].settled_at, null);
  assert.deepEqual(good(await api(kim, "PATCH", `page_comments?id=eq.${first}&select=id`, { doc: doc(para(text("Not mine"))) })), []);
  good(await write(kim, page, doc(para(at(lee, "Lee"), text(" writes this")))));
  assert.ok((await news(lee)).some((n) => n[0] === "mentioned"));
  good(await set(kim, page, { private: true }));
  assert.deepEqual([await news(ana), await news(lee)], [[], []], "not theirs to see any more");
  good(await rpc(ana, "recent_add", { p_ws: ws, p_kind: "page", p_id: page }));
  assert.ok(!good(await rpc(ana, "recent_list", { p_ws: ws })).some((r) => r.id === page));
});

test("a copy has its own files and none of the comments", async () => {
  const page = await add(kim, { p_title: "Sheet" }), file = cid(), mark = cid();
  good(await api(kim, "POST", "page_files?select=id", { id: file, workspace_id: ws, page_id: page, name: "a.jpg", data: "aGVsbG8=", picture: true }));
  good(await write(kim, page, doc({ type: "picture", attrs: { file, alt: "" } }, para(text("Hi", [{ type: "bold" }, { type: "comment", attrs: { id: mark } }])))));
  const tpl = await add(lee, { p_from: page, p_template: true });
  const [f] = await get(lee, `page_files?page_id=eq.${tpl}&select=id,data`);
  assert.ok(f.id !== file && f.data === "aGVsbG8=");
  const now = await row(tpl);
  assert.deepEqual([now.title, now.doc.content[0].attrs.file, now.doc.content[1].content[0].marks], ["Sheet", f.id, [{ type: "bold" }]]);
  good(await set(kim, page, { private: true }));
  assert.deepEqual(await get(lee, `page_files?id=eq.${file}&select=id`), []);
  bad(await api(lee, "POST", "page_files", { workspace_id: ws, page_id: page, name: "b", data: "aGVsbG8=" }));
});

test("a link shows the page and what's inside, for the server only", async () => {
  const page = await add(kim, { p_title: "Public" }), kid = await add(kim, { p_title: "Kid", p_parent: page }), away = await add(kim, { p_title: "Away" }), file = cid();
  good(await api(kim, "POST", "page_files?select=id", { id: file, workspace_id: ws, page_id: page, name: "a.pdf", data: "aGVsbG8=" }));
  good(await write(kim, page, doc({ type: "file", attrs: { file, name: "a.pdf", size: 5 } }, para(text("Hello", [{ type: "comment", attrs: { id: cid() } }])))));
  bad(await set(lee, page, { on: true }), /owner or an admin/);
  const token = good(await set(kim, page, { on: true }));
  const open = async (p_token, p_page) => good(await rpc(admin, "page_open", { p_token, p_page }));
  const seen = await open(token);
  assert.deepEqual([seen.title, seen.tree.map((t) => t.title)], ["Public", ["Public", "Kid"]]);
  assert.doesNotMatch(JSON.stringify(seen), /comment|owner|email/);
  assert.equal((await open(token, kid)).title, "Kid");
  assert.equal(await open(token, away), null);
  assert.equal(good(await rpc(admin, "page_file_open", { p_token: token, p_page: page, p_file: file })).name, "a.pdf");
  assert.equal(good(await rpc(admin, "page_file_open", { p_token: token, p_page: kid, p_file: file })), null);
  bad(await rpc(kim, "page_open", { p_token: token }));
  assert.equal(good(await rpc(lee, "page_link", { p_page: page })), null);
  const next = good(await set(kim, page, { renew: true }));
  assert.equal(await open(token), null);
  good(await rpc(kim, "page_trash", { p_page: page }));
  assert.equal(await open(next), null);
});

test("the private pages of someone who leaves go to owners and admins", async () => {
  const max = await join("max"), page = await add(max, { p_title: "Notes", p_private: true });
  assert.ok(!(await sees(ana, page)));
  good(await api(admin, "DELETE", `workspace_members?workspace_id=eq.${ws}&user_id=eq.${max.id}`));
  assert.deepEqual([await sees(ana, page), await sees(lee, page), await sees(max, page)], [true, false, false]);
  good(await set(ana, page, { private: false }));
});

test("a copy never opens up what only some could read", async () => {
  const own = await add(kim, { p_title: "Salaries", p_private: true });
  const kept = await add(kim, { p_from: own, p_template: true });
  assert.deepEqual([await sees(kim, kept), await sees(lee, kept), (await row(kept)).template], [true, false, true]);
  assert.equal(await sees(lee, await add(kim, { p_from: kept })), true, "their own template, put in the wiki");
  const p = good(await rpc(kim, "project_create", { p_ws: ws, p_name: "Hush two", p_private: true }));
  const page = await add(kim, { p_project: p, p_title: "Plan" });
  assert.equal(await sees(lee, await add(kim, { p_from: page })), false);
  assert.equal((await row(await add(kim, { p_from: page, p_project: p }))).private, false);
  assert.equal(await sees(lee, await add(kim, { p_from: await add(kim, { p_title: "Open" }), p_template: true })), true);
});

test("a page keeps its people when it leaves a private one, and an admin can't hide someone's page", async () => {
  const own = await add(kim, { p_title: "Mine", p_private: true });
  const max = await join("noor");
  good(await set(kim, own, { people: { [lee.id]: "edit", [max.id]: "view" } }));
  const made = await add(lee, { p_title: "By Lee", p_parent: own }), other = await add(lee, { p_title: "By Lee too", p_parent: own });
  good(await rpc(kim, "page_move", { p_page: made }));
  assert.deepEqual([await sees(kim, made), await sees(lee, made), await sees(max, made), await sees(ana, made)], [true, true, true, false]);
  good(await rpc(kim, "page_trash", { p_page: other }));
  good(await rpc(kim, "page_trash", { p_page: own }));
  good(await rpc(kim, "page_restore", { p_page: other }));
  assert.deepEqual([await sees(kim, other), await sees(lee, other)], [true, true]);
  // Reading only counts for what they made inside it as well.
  good(await set(kim, made, { people: { [lee.id]: "view" } }));
  bad(await write(lee, made, doc(para(text("Still")))), /only be read/);
  const open = await add(lee, { p_title: "Lee's" }), hers = await add(ana, { p_title: "Ana's", p_private: true });
  bad(await rpc(ana, "page_move", { p_page: open, p_parent: hers }), /Only the owner/);
  assert.ok(await sees(lee, open));
});

test("archiving goes together, and what's archived isn't on the link", async () => {
  const top = await add(kim, { p_title: "Offer" }), old = await add(kim, { p_title: "Old prices", p_parent: top }), more = await add(kim, { p_title: "New prices", p_parent: top });
  const key = good(await set(kim, top, { on: true }));
  good(await set(kim, old, { archived: true }));
  const seen = good(await rpc(admin, "page_open", { p_token: key }));
  assert.deepEqual(seen.tree.map((x) => x.title).sort(), ["New prices", "Offer"]);
  assert.equal(good(await rpc(admin, "page_open", { p_token: key, p_page: old })), null);
  good(await set(kim, top, { archived: true }));
  good(await set(kim, top, { archived: false }));
  assert.equal((await row(more)).archived_at, null);
  assert.ok((await row(old)).archived_at);
  good(await set(kim, old, { archived: false }));
  assert.equal((await row(old)).archived_at, null);
});

test("a new title doesn't lose the text of before, and 700 letters later someone can still catch up", async () => {
  const page = await add(kim, { p_title: "Long" });
  good(await write(kim, page, doc(para(text("Kim's words"))), { n: 1 }));
  good(await api(admin, "PATCH", `pages?id=eq.${page}&select=id`, { edited_at: "2026-01-01T00:00:00Z", kept_at: "2025-12-31T00:00:00Z" }));
  good(await set(lee, page, { title: "Longer" }));
  good(await write(lee, page, doc(para(text("Lee's words"))), { version: 1 }));
  assert.equal((await get(kim, `page_versions?page_id=eq.${page}&select=doc`)).filter((v) => JSON.stringify(v.doc).includes("Kim's")).length, 1);
  good(await write(kim, page, doc(para(text("More"))), { version: 2, n: 700 }));
  assert.equal(good(await rpc(lee, "page_since", { p_page: page, p_epoch: 1, p_version: 2 })).steps.length, 700);
});

test("a picture pasted into another page works there, and stays when the first one goes", async () => {
  const first = await add(kim, { p_title: "First" }), second = await add(kim, { p_title: "Second" }), file = cid(), shut = await add(kim, { p_title: "Shut", p_private: true }), hush = cid();
  for (const [page, id] of [[first, file], [shut, hush]]) good(await api(kim, "POST", "page_files", { id, workspace_id: ws, page_id: page, name: "a.png", data: "aGVsbG8=", picture: true }));
  const pic = (id) => doc({ type: "picture", attrs: { file: id, alt: "" } }, para(text("x")));
  good(await write(kim, first, pic(file)));
  good(await write(kim, second, pic(file)));
  const key = good(await set(kim, second, { on: true }));
  assert.equal(good(await rpc(admin, "page_file_open", { p_token: key, p_page: second, p_file: file })).name, "a.png");
  const copy = await add(kim, { p_from: second });
  assert.equal((await get(kim, `page_files?page_id=eq.${copy}&select=id`)).length, 1);
  good(await rpc(kim, "page_trash", { p_page: first }));
  assert.equal((await get(lee, `page_files?id=eq.${file}&select=id`)).length, 1);
  good(await rpc(kim, "page_delete", { p_page: first }));
  assert.equal((await get(lee, `page_files?id=eq.${file}&select=page_id`))[0].page_id, second);
  // Writing the number of a file someone can't see doesn't give it to them.
  const try_ = await add(lee, { p_title: "Try" });
  good(await write(lee, try_, pic(hush)));
  assert.deepEqual(await get(lee, `page_files?id=eq.${hush}&select=id`), []);
});

test("someone who writes for an hour alone has versions to go back to, also of a text that's mostly gone", async () => {
  const page = await add(kim, { p_title: "Alone" }), count = async () => (await get(kim, `page_versions?page_id=eq.${page}&select=doc&order=id`)).map((v) => JSON.stringify(v.doc));
  const ago = async (edited, kept) => good(await api(admin, "PATCH", `pages?id=eq.${page}&select=id`, { edited_at: new Date(Date.now() - edited * 6e4).toISOString(), kept_at: new Date(Date.now() - kept * 6e4).toISOString() }));
  good(await write(kim, page, doc(para(text("One")))));
  // She never stops: the last letter is a second old, the last version 11 minutes.
  await ago(0.02, 11);
  good(await write(kim, page, doc(para(text("One two"))), { version: 1 }));
  assert.deepEqual([(await count()).length, (await count())[0].includes("One")], [1, true]);
  good(await write(kim, page, doc(para(text("One two three"))), { version: 2 }));
  assert.equal((await count()).length, 1, "not one for every letter");
  good(await write(kim, page, doc(para(text("long words ".repeat(40)))), { version: 3 }));
  await ago(0.02, 2);
  good(await write(kim, page, doc(para(text("Oops"))), { version: 4 }));
  assert.ok((await count()).at(-1).includes("long words"), "most of it went at once");
});

test("a page of only a picture is kept too, and 200 versions are the most", async () => {
  const page = await add(kim, { p_title: "Pictures" });
  good(await write(kim, page, doc({ type: "horizontalRule" }, para())));
  good(await api(admin, "PATCH", `pages?id=eq.${page}&select=id`, { edited_at: new Date(Date.now() - 20 * 6e4).toISOString(), kept_at: new Date(Date.now() - 20 * 6e4).toISOString() }));
  good(await write(kim, page, doc(para(text("x"))), { version: 1 }));
  assert.equal((await get(kim, `page_versions?page_id=eq.${page}&select=id`)).length, 1);
  const old = Array.from({ length: 205 }, (_, i) => ({ workspace_id: ws, page_id: page, author_id: kim.id, title: `v${i}`, doc: doc(para()), saved_at: new Date(Date.now() - (600 - i) * 6e5).toISOString() }));
  good(await api(admin, "POST", "page_versions?select=id", old));
  good(await api(admin, "PATCH", `pages?id=eq.${page}&select=id`, { kept_at: new Date(Date.now() - 20 * 6e4).toISOString() }));
  good(await write(kim, page, doc(para(text("xy"))), { version: 2 }));
  const left = await get(kim, `page_versions?page_id=eq.${page}&select=saved_at`), hours = (list) => new Set(list.map((v) => new Date(v.saved_at).toISOString().slice(0, 13)));
  assert.equal(left.length, 200);
  assert.ok([...hours(old)].every((h) => hours(left).has(h)), "the hours of before stay, with fewer in each");
});

test("colleagues keep their pages when the one around them goes private", async () => {
  const top = await add(kim, { p_title: "Plans" }), mine = await add(kim, { p_title: "Draft", p_parent: top }), hers = await add(lee, { p_title: "Lee's notes", p_parent: mine }), below = await add(kim, { p_title: "On Lee's", p_parent: hers });
  good(await set(kim, top, { private: true }));
  assert.deepEqual([await sees(lee, top), await sees(lee, mine), await sees(lee, hers), await sees(lee, below), await sees(ana, hers)], [false, false, true, true, true]);
  const now = await row(hers);
  assert.deepEqual([now.parent_id, now.private, now.owner_id, (await row(below)).parent_id, (await row(mine)).private], [null, false, lee.id, hers, true]);
  good(await write(lee, hers, doc(para(text("Still mine")))));
});
