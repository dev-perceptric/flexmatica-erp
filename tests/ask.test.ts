import assert from "node:assert/strict";
import { test } from "node:test";
import { blocks, pieces } from "../src/lib/ask.ts";

const home = "https://app.example.com";
test("links in an answer stay inside the app", () => {
  assert.deepEqual(pieces("See [WEB-4](/tasks/1) and [client](https://app.example.com/clients/2)", home), [{ text: "See " }, { text: "WEB-4", to: "/tasks/1" }, { text: " and " }, { text: "client", to: "/clients/2" }]);
  for (const bad of ["https://evil.test/x", "//evil.test/x", "javascript:alert`1`", "/api/token", "/\\evil.test", "data:text/html,x"]) assert.deepEqual(pieces(`[a](${bad})`, home), [{ text: "a" }], bad);
});
test("bold words, also around a link", () => {
  assert.deepEqual(pieces("**3 tasks** left, **[A](/tasks/1)**", home), [{ text: "3 tasks", bold: true }, { text: " left, " }, { text: "A", to: "/tasks/1", bold: true }]);
});
test("headings, lists and tables", () => {
  assert.deepEqual(blocks("# Late\n\n- one\n2. two\nplain\n| A | B |\n|---|:-:|\n| 1 | x \\| y |\n\n| C |\n|---|"), [
    { kind: "head", line: "Late" }, { kind: "item", line: "one", mark: "•" }, { kind: "item", line: "two", mark: "2." }, { kind: "text", line: "plain" },
    { kind: "table", rows: [["A", "B"], ["1", "x | y"]] }, { kind: "table", rows: [["C"]] }]);
});

test("a link that hides another website stays words", () => {
  for (const to of ["/x/..//evil.test", "//evil.test", "/\\evil.test", "https://app.test//evil.test"]) assert.equal(pieces(`[Go](${to})`, "https://app.test")[0]!.to, undefined, to);
});
