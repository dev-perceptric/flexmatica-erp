import { test } from "node:test";
import assert from "node:assert/strict";
import { decodeView, encodeView, withViewParams, type UrlView } from "../src/lib/viewUrl.ts";

test("filters, groups, sorts and search go into the address and come back the same", () => {
  const s: UrlView = {
    filters: [{ key: "f:status", op: "in", values: ["Customer", "Prospect", ""] }],
    where: { op: "or", items: [{ key: "amount", op: "gt", value: "1000" }, { op: "and", items: [{ key: "name", op: "contains", value: "Café ü" }, { key: "path:b:company:name", op: "is", value: "x", quant: "none" }] }] },
    sorts: [{ key: "amount", dir: "desc" }, { key: "name", dir: "asc" }],
    search: "ana",
  };
  const part = encodeView(s);
  assert.match(part, /^[A-Za-z0-9_-]+$/);
  assert.deepEqual(decodeView(part), s);
});

test("nothing to keep is an empty part, and no filters or sorts are kept as none", () => {
  assert.equal(encodeView({ search: "  " }), "");
  assert.deepEqual(decodeView(encodeView({ sorts: [], filters: [] })), { sorts: [], filters: [] });
});

test("an address that isn't ours reads as nothing, or drops what doesn't fit", () => {
  assert.equal(decodeView("not base64 !!"), null);
  assert.equal(decodeView(""), null);
  const odd = Buffer.from(JSON.stringify({ f: [{ key: "a", op: "drop table" }, { key: "b", op: "is", value: 3 }, "x"], s: [{ key: "a", dir: "sideways" }, { nope: 1 }] })).toString("base64url");
  assert.deepEqual(decodeView(odd), { filters: [{ key: "b", op: "is" }], sorts: [{ key: "a", dir: "asc" }] });
});

test("groups deeper than three and more than thirty rules are cut", () => {
  const deep = { op: "and", items: [{ op: "and", items: [{ op: "and", items: [{ op: "and", items: [{ key: "a", op: "empty" }] }] }] }] };
  const back = decodeView(Buffer.from(JSON.stringify({ w: deep })).toString("base64url"));
  assert.deepEqual(back?.where, { op: "and", items: [{ op: "and", items: [{ op: "and", items: [] }] }] });
  const many = Array.from({ length: 50 }, (_, i) => ({ key: `k${i}`, op: "empty" }));
  assert.equal(decodeView(Buffer.from(JSON.stringify({ f: many })).toString("base64url"))?.filters?.length, 30);
});

test("the list's part of the address leaves the rest alone", () => {
  assert.equal(withViewParams("https://app.test/companies?q=abc", "v1", "xyz"), "/companies?q=abc&view=v1&f=xyz");
  assert.equal(withViewParams("https://app.test/companies?q=abc&view=v1&f=xyz", null, ""), "/companies?q=abc");
});
