import assert from "node:assert/strict";
import { test } from "node:test";
import { pagesToMarkdown, toMarkdown } from "../src/lib/markdown.ts";
import { above, inside, nudge, ofOthers, treeOf, type PageRow } from "../src/lib/pages.ts";
import { changesIn, headingsOf, refFrom, type Doc, type Rich } from "../src/lib/rich.ts";

const t = (text: string, ...marks: string[]): Rich => ({ type: "text", text, ...(marks.length ? { marks: marks.map((type) => ({ type })) } : {}) });
const p = (...content: Rich[]): Rich => ({ type: "paragraph", ...(content.length ? { content } : {}) });
const doc = (...content: Rich[]): Doc => ({ type: "doc", content });
const li = (...content: Rich[]): Rich => ({ type: "listItem", content });
const page = (id: string, more: Partial<PageRow> = {}): PageRow => ({ id, project_id: null, collection_id: null, parent_id: null, root_id: id, position: 1, title: id, owner_id: null, private: false, template: false, is_on: false, locked_at: null, archived_at: null, edited_at: "", edited_by: null, ...more });

test("a text becomes Markdown that reads the same", () => {
  const d = doc(
    { type: "heading", attrs: { level: 2 }, content: [t("Plan")] },
    p(t("Be "), t("bold ", "bold"), t("and "), t("a`b", "code"), t(" 2*3 #1")),
    { type: "bulletList", content: [li(p(t("one")), { type: "bulletList", content: [li(p(t("in")))] }), li(p(t("two")))] },
    { type: "orderedList", attrs: { start: 3 }, content: [li(p(t("three")))] },
    { type: "taskList", content: [{ type: "taskItem", attrs: { checked: true }, content: [p(t("done"))] }] },
    { type: "callout", attrs: { tone: "red" }, content: [p(t("Mind")), p(t("this"))] },
    { type: "codeBlock", content: [t("```js")] },
    { type: "table", content: [{ type: "tableRow", content: [{ type: "tableHeader", content: [p(t("a|b"))] }, { type: "tableHeader", content: [p()] }] }, { type: "tableRow", content: [{ type: "tableCell", attrs: { colspan: 2 }, content: [p(t("x")), p(t("y"))] }] }] },
    p({ type: "ref", attrs: { kind: "page", id: "1" } }, t(" "), { type: "ref", attrs: { kind: "task", id: "2" } }, t(" "), { type: "mention", attrs: { id: "k", label: "Kim" } }),
  );
  assert.equal(toMarkdown(d, { ref: (k) => (k === "page" ? "Brief" : null) }), [
    "## Plan", "Be **bold** and `` a`b `` 2\\*3 #1", "- one\n  - in\n- two", "3. three", "- [x] done", "> Mind\n>\n> this", "````\n```js\n````", "| a\\|b |  |\n| --- | --- |\n| x<br>y |  |", "Brief Private task @Kim",
  ].join("\n\n"));
  assert.equal(toMarkdown(doc(p(t("# not a title")), p(t("1. nor a list")))), "\\# not a title\n\n1\\. nor a list");
  assert.equal(pagesToMarkdown([{ title: "", doc: null }, { title: "B", doc: doc(p(t("b"))) }]), "# Untitled\n\n# B\n\nb\n");
});

test("the changes between two texts are found block by block", () => {
  const how = (a: Doc | null, b: Doc | null) => changesIn(a, b).map((c) => `${c.how[0]}:${(c.n.content?.[0]?.text) ?? ""}`).join(" ");
  assert.equal(how(doc(p(t("a")), p(t("b")), p(t("c"))), doc(p(t("a")), p(t("x")), p(t("c")), p(t("d")))), "s:a g:b a:x s:c a:d");
  assert.equal(how(null, doc(p(t("a")))), "a:a");
  assert.equal(how(doc(p(t("a"))), doc(p({ type: "text", text: "a", marks: [{ type: "comment", attrs: { id: "1" } }] }))), "s:a", "a comment changes nothing");
  const long = (x: string) => doc(...Array.from({ length: 2500 }, (_, i) => p(t(`${x}${i}`))));
  assert.equal(changesIn(long("a"), long("b")).length, 5000);
});

test("headings make the outline, and our own addresses become links with a title", () => {
  assert.deepEqual(headingsOf(doc({ type: "heading", attrs: { level: 3 }, content: [t("A "), t("b", "bold")] }, p(t("x")))), [{ level: 3, text: "A b" }]);
  const id = "0f0f0f0f-0000-4000-8000-000000000000", at = "https://app.test";
  assert.deepEqual([refFrom(`${at}/tasks/${id}`, at), refFrom(`${at}/wiki/${id}/`, at)], [{ kind: "task", id }, { kind: "page", id }]);
  for (const no of [`https://app.test.evil/tasks/${id}`, `${at}/tasks/all`, `${at}/quotes/${id}`, ""]) assert.equal(refFrom(no, at), null, no);
});

test("the tree shows what's open, keeps orphans on top and finds by words", () => {
  const all = [page("b", { position: 2 }), page("a"), page("a1", { parent_id: "a", root_id: "a" }), page("a2", { parent_id: "a1", root_id: "a" }), page("lost", { parent_id: "gone", position: 3 })];
  assert.deepEqual(treeOf(all, () => false).map((x) => [x.p.id, x.depth, x.kids]), [["a", 0, 1], ["b", 0, 0], ["lost", 0, 0]]);
  assert.deepEqual(treeOf(all, () => true).map((x) => `${x.depth}${x.p.id}`), ["0a", "1a1", "2a2", "0b", "0lost"]);
  assert.deepEqual(treeOf(all, () => false, "A 2").map((x) => x.p.id), ["a2"]);
  assert.deepEqual([inside(all, "a").map((x) => x.id), above(all, all[3]!).map((x) => x.id)], [["a", "a1", "a2"], ["a", "a1"]]);
  assert.deepEqual([nudge(all, all[1]!, -1), nudge(all, all[1]!, 1), nudge(all, all[0]!, -1)], [null, 2 + 1024, 1 - 1024], "between its neighbors, or past the last one");
});

test("markdown keeps code as it is, and words with a comment in one piece", () => {
  const d = (...content: object[]) => ({ type: "doc", content }) as never;
  assert.equal(toMarkdown(d({ type: "codeBlock", content: [{ type: "text", text: "a\n\n\n\nb" }] }, { type: "paragraph" }, { type: "paragraph", content: [{ type: "text", text: "End" }] })), "```\na\n\n\n\nb\n```\n\nEnd");
  assert.equal(toMarkdown(d({ type: "paragraph", content: [{ type: "text", text: "100", marks: [{ type: "bold" }] }, { type: "text", text: "€", marks: [{ type: "comment", attrs: { id: "x" } }, { type: "bold" }] }] })), "**100€**");
  assert.equal(toMarkdown(d({ type: "paragraph", content: [{ type: "text", text: "One" }, { type: "hardBreak" }, { type: "text", text: "- two" }] })), "One\\\n\\- two");
  assert.equal(toMarkdown(d({ type: "paragraph", content: [{ type: "text", text: "---" }] })), "\\---");
});

test("only the topmost pages of others move out of one that goes private", () => {
  const all = [page("a", { owner_id: "me" }), page("mine", { parent_id: "a", owner_id: "me" }), page("hers", { parent_id: "mine", owner_id: "her" }), page("in hers", { parent_id: "hers", owner_id: "him" }), page("his", { parent_id: "a", owner_id: "him" })];
  assert.deepEqual(ofOthers(all, "a", "me").map((x) => x.id), ["hers", "his"]);
  assert.deepEqual(ofOthers(all, "hers", "her").map((x) => x.id), ["in hers"]);
});
