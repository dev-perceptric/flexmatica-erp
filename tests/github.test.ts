import assert from "node:assert/strict";
import { test } from "node:test";
import { namedIn, pullIn } from "../src/lib/github.ts";

const codes = (t: string, b = "", x = "") => namedIn(t, b, x).map((n) => `${n.code}${n.moves ? "!" : ""}`);
test("codes in a title and a branch", () => {
  assert.deepEqual(codes("WEB-4: New home page (WEB-5)"), ["WEB-4!", "WEB-5!"]);
  assert.deepEqual(codes("New page", "max/web-4-home_page"), ["WEB-4!"]);
  assert.deepEqual(codes("New page", "feature/WEB_4"), []);
  assert.deepEqual(codes("web-4 in small letters, XWEB-4x and A-1"), []);
  assert.deepEqual(codes("[WEB-4][WEB-4] twice", "web-4"), ["WEB-4!"]);
});
test("in the text a code only shows, unless it's closed there", () => {
  assert.deepEqual(codes("x", "", "See WEB-1. Closes WEB-2, fixes: WEB-3 and Resolves [WEB-4](https://x.test)"), ["WEB-1", "WEB-2!", "WEB-3!", "WEB-4!"]);
  assert.deepEqual(codes("x", "", "<!-- Closes WEB-9 --> encloses WEB-1 <!-- open WEB-8"), ["WEB-1"]);
  assert.deepEqual(codes("WEB-1", "", "about WEB-1"), ["WEB-1!"]);
  assert.equal(codes("x", "", Array.from({ length: 50 }, (_, i) => `WEB-${i}`).join(" ")).length, 20);
});
const news = (more = {}, repo = {}) => ({ repository: { id: 7, full_name: "acme/site", private: false, ...repo }, pull_request: { number: 3, title: "WEB-4", body: null, html_url: "https://github.com/acme/site/pull/3", state: "open", draft: false, merged: false, updated_at: "2026-12-31T10:00:00Z", user: { login: "max" }, head: { ref: "x", repo: { id: 7 } }, base: { repo: { id: 7 } }, ...more } });
test("the state of a pull request", () => {
  assert.equal(pullIn(news())!.state, "open");
  assert.equal(pullIn(news({ draft: true }))!.state, "draft");
  assert.equal(pullIn(news({ state: "closed" }))!.state, "closed");
  assert.equal(pullIn(news({ state: "closed", merged: true }))!.state, "merged");
});
test("one from outside a public repository counts once it's merged", () => {
  for (const head of [{ ref: "x", repo: { id: 8 } }, { ref: "x", repo: null }]) {
    assert.equal(pullIn(news({ head })), null);
    assert.equal(pullIn(news({ head, state: "closed", merged: true }))!.state, "merged");
    assert.equal(pullIn(news({ head }, { private: true }))!.state, "open");
  }
});
test("what isn't a pull request is left alone", () => {
  for (const x of [null, 1, {}, { pull_request: null }, news({ html_url: "javascript:x" }), news({ updated_at: "soon" }), news({ number: "3" })]) assert.equal(pullIn(x), null);
});
