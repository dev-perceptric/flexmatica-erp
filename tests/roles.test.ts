import assert from "node:assert/strict";
import { test } from "node:test";
import { areaOf, FULL, may, roleText, withArea } from "../src/lib/roles.ts";

test("no role means everything", () => {
  assert.ok(may(null, "billing", true));
  assert.ok(may({ ...FULL, wiki: "view" }, "wiki"));
  assert.ok(!may({ ...FULL, wiki: "view" }, "wiki", true));
  assert.ok(!may({ ...FULL, wiki: "none" }, "wiki"));
});
test("quotes and invoices come with clients", () => {
  const none = withArea(FULL, "clients", "none");
  assert.deepEqual([none.sales, none.billing], ["none", "none"]);
  assert.equal(withArea(none, "sales", "edit").clients, "view");
});
test("a role in one line", () => {
  assert.equal(roleText(FULL), "Edits everything");
  assert.equal(roleText({ clients: "view", sales: "none", billing: "none", projects: "edit", wiki: "edit" }), "Edits projects and wiki. Views clients");
  assert.equal(roleText({ clients: "none", sales: "none", billing: "none", projects: "none", wiki: "none" }), "Own tasks only");
});
test("which area a page is in", () => {
  assert.deepEqual(["/clients/1", "/reports", "/reports/quotes", "/reports/dashboards", "/tasks", "/", "/peoples"].map(areaOf), ["clients", "billing", "sales", null, null, null, null]);
});
