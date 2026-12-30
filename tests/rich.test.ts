import assert from "node:assert/strict";
import { test } from "node:test";
import { isBlank, linkTo, picturesIn, plainDoc, taskFromLink, withoutPictures, type Doc } from "../src/lib/rich.ts";

test("plain text becomes a paragraph per line", () => {
  assert.equal(plainDoc(" \n "), null);
  assert.deepEqual(plainDoc("a\r\n\nb")!.content, [{ type: "paragraph", content: [{ type: "text", text: "a" }] }, { type: "paragraph" }, { type: "paragraph", content: [{ type: "text", text: "b" }] }]);
});
test("what counts as empty, and pictures", () => {
  const pic: Doc = { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: " " }] }, { type: "blockquote", content: [{ type: "picture", attrs: { file: "f1" } }] }] };
  assert.deepEqual([isBlank(null), isBlank({ type: "doc", content: [{ type: "paragraph" }] }), isBlank(pic)], [true, true, false]);
  assert.deepEqual(picturesIn(pic), ["f1"]);
  assert.equal(isBlank(withoutPictures(pic)), true);
});
test("only web and email addresses are links", () => {
  assert.deepEqual(["example.com", "https://a.b/c", "sam@example.com", "localhost:3000/x", "javascript:alert(1)", "data:text/html,x", "two words.com", "word", ""].map(linkTo), ["https://example.com", "https://a.b/c", "mailto:sam@example.com", null, null, null, null, null, null]);
});
test("a link fills in a new task, and what isn't valid is left out", () => {
  const from = (q: string) => taskFromLink(new URLSearchParams(q), "me-id", ["none", "low", "high"]);
  assert.equal(from("title=x"), null);
  assert.deepEqual(from("new=task&title=Fix%20it&priority=HIGH&assignee=me&due_date=2026-02-28"), { title: "Fix it", priority: "high", assignee: "me-id", due_at: "2026-02-28" });
  assert.deepEqual(from("new=task&priority=huge&assignee=sam&due_date=2026-02-30&start_date=soon"), {});
  assert.deepEqual(from("new=task&start_date=2026-03-02&due_date=2026-03-01"), { due_at: "2026-03-01" });
});
