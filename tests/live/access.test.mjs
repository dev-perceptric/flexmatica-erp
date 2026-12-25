// Two agencies on the real sign-in service and database API: neither can see or change the other's data.
// Needs npm run db:reset first, and .env.local. Run with: npm run test:live
import assert from "node:assert/strict";
import { before, test } from "node:test";

const { AUTH_URL, REST_URL, SUPABASE_PUBLISHABLE_KEY: KEY } = process.env;
const run = Date.now().toString(36);
let n = 0;

async function person(name) {
  const res = await fetch(`${AUTH_URL}/signup`, { method: "POST", headers: { "Content-Type": "application/json", apikey: KEY }, body: JSON.stringify({ email: `${name}-${run}-${n++}@example.test`, password: "long-enough-password" }) });
  const d = await res.json();
  assert.ok(d.access_token, JSON.stringify(d));
  return { id: d.user.id, email: d.user.email, token: d.access_token };
}
async function api(who, method, path, body, headers = {}) {
  const res = await fetch(`${REST_URL}/${path}`, { method, headers: { "Content-Type": "application/json", apikey: KEY, Authorization: `Bearer ${who?.token ?? KEY}`, Prefer: "return=representation", ...headers }, body: body === undefined ? undefined : JSON.stringify(body) });
  const text = await res.text();
  return { ok: res.ok, status: res.status, data: text ? JSON.parse(text) : null };
}
const rpc = (who, fn, body) => api(who, "POST", `rpc/${fn}`, body);

let ana, ben, wsA, wsB, clientA, personA, dealA;
before(async () => {
  [ana, ben] = [await person("ana"), await person("ben")];
  wsA = (await rpc(ana, "create_workspace", { p_name: "Agency A" })).data;
  wsB = (await rpc(ben, "create_workspace", { p_name: "Agency B" })).data;
  clientA = (await rpc(ana, "record_new", { p_ws: wsA, p_type: "company", p_values: { name: "Northwind Dental", domain: "northwind.example" } })).data.id;
  personA = (await rpc(ana, "record_new", { p_ws: wsA, p_type: "person", p_values: { name: "Ana Ruiz", email: "ana@northwind.example", company_id: clientA } })).data.id;
  dealA = (await rpc(ana, "record_new", { p_ws: wsA, p_type: "deal", p_values: { name: "SEO retainer", monthly: 1800, company: "Northwind Dental" } })).data.id;
});

test("a new record lands where it should", async () => {
  const { data } = await api(ana, "GET", `deals?id=eq.${dealA}&select=name,stage,monthly,owner_id,companies(name)`);
  assert.deepEqual(data, [{ name: "SEO retainer", stage: "lead", monthly: 1800, owner_id: ana.id, companies: { name: "Northwind Dental" } }]);
  assert.equal((await api(ana, "GET", "companies?select=id")).data.length, 1, "the deal used the client that was there");
});

test("another agency reads nothing", async () => {
  for (const t of ["companies", "contacts", "deals", "views", "attributes", "notes", "tasks"]) assert.deepEqual((await api(ben, "GET", `${t}?select=id`)).data, [], t);
  for (const t of ["pipelines", "workspaces"]) assert.equal((await api(ben, "GET", `${t}?select=id`)).data.length, 1, t);
  assert.equal((await api(ben, "GET", "pipeline_stages?select=id")).data.length, 4);
  assert.deepEqual((await rpc(ben, "team", { p_ws: wsA })).data, []);
});

test("another agency changes nothing", async () => {
  assert.equal((await rpc(ben, "update_record", { p_type: "company", p_id: clientA, p_key: "name", p_value: "Taken" })).ok, false);
  assert.equal((await rpc(ben, "bulk_update", { p_type: "deal", p_ids: [dealA], p_key: "stage", p_value: "won" })).ok, false);
  assert.equal((await rpc(ben, "bulk_set_cells", { p_type: "person", p_cells: [{ id: personA, key: "name", value: "Taken" }] })).ok, false);
  assert.equal((await rpc(ben, "delete_records", { p_type: "company", p_ids: [clientA] })).data, 0);
  await rpc(ben, "set_board_positions", { p_ws: wsA, p_object: "deal", p_items: [{ id: dealA, position: 5 }] });
  assert.equal((await rpc(ben, "record_new", { p_ws: wsA, p_type: "company", p_values: { name: "Planted" } })).ok, false);
  assert.equal((await rpc(ben, "invite_create", { p_ws: wsA, p_email: "x@example.test" })).ok, false);
  assert.equal((await rpc(ben, "member_remove", { p_ws: wsA, p_user: ana.id })).ok, false);
  assert.equal((await api(ben, "POST", "companies", { workspace_id: wsA, name: "Planted" })).ok, false);
  assert.equal((await api(ben, "POST", "workspace_members", { workspace_id: wsA, user_id: ben.id, role: "owner" })).ok, false);
  const { data } = await api(ana, "GET", `deals?id=eq.${dealA}&select=stage,board_position`);
  assert.deepEqual(data, [{ stage: "lead", board_position: null }]);
  assert.equal((await api(ana, "GET", "companies?select=name")).data[0].name, "Northwind Dental");
});

test("a record can't point into another agency", async () => {
  assert.equal((await rpc(ben, "record_new", { p_ws: wsB, p_type: "person", p_values: { name: "Spy", company_id: clientA } })).ok, false);
  const mine = (await rpc(ben, "record_new", { p_ws: wsB, p_type: "deal", p_values: { name: "Mine" } })).data.id;
  assert.equal((await rpc(ben, "update_record", { p_type: "deal", p_id: mine, p_key: "company_id", p_value: clientA })).ok, false);
  assert.equal((await rpc(ben, "update_record", { p_type: "deal", p_id: mine, p_key: "owner_id", p_value: ana.id })).ok, false);
  assert.equal((await api(ana, "PATCH", `companies?id=eq.${clientA}`, { workspace_id: wsB })).ok, false);
});

test("someone signed out gets nothing", async () => {
  assert.equal((await api(null, "GET", "companies?select=id")).ok, false);
  for (const [fn, body] of [["team", { p_ws: wsA }], ["create_workspace", { p_name: "x" }], ["is_member", { ws: wsA }], ["delete_records", { p_type: "company", p_ids: [clientA] }]]) assert.equal((await rpc(null, fn, body)).ok, false, fn);
});

test("invites work once, for the right address, and never show their token", async () => {
  const [cy, dee] = [await person("cy"), await person("dee")];
  const token = (await rpc(ana, "invite_create", { p_ws: wsA, p_email: cy.email, p_role: "member" })).data;
  assert.equal((await rpc(dee, "invite_accept", { p_token: token })).ok, false, "someone else's invite");
  assert.equal((await api(ana, "GET", "invites?select=token_hash")).ok, false);
  assert.equal((await rpc(cy, "invite_accept", { p_token: token })).data, wsA);
  assert.equal((await rpc(cy, "invite_accept", { p_token: token })).ok, false, "used already");
  assert.equal((await api(cy, "GET", "companies?select=id")).data.length, 1);
  // A member works on records and can't change the team or its stages.
  assert.equal((await rpc(cy, "invite_create", { p_ws: wsA, p_email: "x@example.test" })).ok, false);
  assert.equal((await rpc(cy, "member_set_role", { p_ws: wsA, p_user: cy.id, p_role: "owner" })).ok, false);
  const pipe = (await api(cy, "GET", "pipelines?select=id")).data[0].id;
  assert.equal((await rpc(cy, "pipeline_stage_remove", { p_pipeline: pipe, p_key: "lost" })).ok, false);
  assert.ok((await rpc(cy, "update_record", { p_type: "company", p_id: clientA, p_key: "owner_id", p_value: cy.id })).ok);
  assert.ok((await rpc(ana, "member_remove", { p_ws: wsA, p_user: cy.id })).ok);
  assert.deepEqual((await api(cy, "GET", "companies?select=id")).data, []);
  assert.equal((await api(ana, "GET", `companies?id=eq.${clientA}&select=owner_id`)).data[0].owner_id, null);
  assert.equal((await rpc(ana, "member_remove", { p_ws: wsA, p_user: ana.id })).ok, false, "the last owner stays");
});

test("fields and stages save, undo and move", async () => {
  await api(ana, "POST", "attributes", { workspace_id: wsA, object: "company", key: "industry", label: "Industry", type: "text" });
  assert.equal((await rpc(ana, "update_record", { p_type: "company", p_id: clientA, p_key: "made_up", p_value: "x" })).ok, false);
  const first = await rpc(ana, "bulk_set_cells", { p_type: "company", p_cells: [{ id: clientA, key: "industry", value: "Dental" }, { id: clientA, key: "domain", value: "northwind.test" }] });
  assert.deepEqual(first.data.map((x) => x.old_value), [null, "northwind.example"]);
  assert.equal((await api(ana, "GET", `companies?id=eq.${clientA}&select=fields`)).data[0].fields.industry, "Dental");
  const pipe = (await api(ana, "GET", "pipelines?select=id")).data[0].id;
  assert.equal((await rpc(ana, "pipeline_stage_remove", { p_pipeline: pipe, p_key: "lead" })).ok, false, "deals need somewhere to go");
  assert.ok((await rpc(ana, "pipeline_stage_remove", { p_pipeline: pipe, p_key: "lead", p_to: "proposal" })).ok);
  assert.equal((await api(ana, "GET", `deals?id=eq.${dealA}&select=stage`)).data[0].stage, "proposal");
});
