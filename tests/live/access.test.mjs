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
  for (const t of ["companies", "contacts", "deals", "views", "notes", "tasks", "projects", "project_states", "task_comments", "favorites", "stickies", "task_files", "task_events", "time_entries", "requests", "request_files", "project_guests", "cycles", "modules", "milestones", "task_repeats", "task_templates", "project_templates", "project_updates", "project_links", "project_files", "task_labels", "task_links", "task_versions", "task_reactions", "task_drafts", "notices", "task_types", "task_fields", "task_rules", "rule_runs", "dashboards", "pages", "page_collections", "page_versions", "page_comments", "page_files", "project_stages", "project_labels", "teams", "goals", "releases", "imports", "ai_chats", "pulls"]) assert.deepEqual((await api(ben, "GET", `${t}?select=id`)).data, [], t);
  assert.deepEqual((await api(ben, "GET", "page_people?select=user_id")).data, [], "page_people");
  for (const t of ["controls", "changes", "scripts", "script_runs", "roles", "task_people", "github", "pull_tasks", "team_members", "team_projects", "goal_projects", "goal_tasks", "quote_versions"]) assert.deepEqual((await api(ben, "GET", `${t}?select=workspace_id`)).data, [], t);
  for (const who of [ana, ben]) {
    assert.equal((await api(who, "GET", "stripe_before?select=account_id")).ok, false, "an earlier Stripe account is for the server only");
    for (const [fn, body] of [["mail_still", { p_id: wsA }], ["mail_lost", { p_ws: wsA }], ["mail_refused", { p_ws: wsA }], ["account_full", { p_to: "a@b.test", p_act: "signup" }], ["signup_room", { p_ip: "x" }], ["request_missing", { p_request: wsA, p_names: [] }], ["ask_open_tasks", { p_company: wsA }], ["ask_attention", { p_ws: wsA }], ["care_tick", { p_now: new Date().toISOString() }], ["cards_moved", {}], ["refund_next", {}], ["on_hold", {}], ["try_forget", { p_door: "bill", p_id: wsA }], ["try_trouble", { p_door: "bill", p_id: wsA, p_problem: "x" }], ["intents_unknown", { p_account: "a", p_intents: [] }]]) assert.equal((await rpc(who, fn, body)).ok, false, fn);
  }
  for (const t of ["github?select=id", "github?select=secret", "ai_uses?select=id", "ai_chats?select=messages", "rule_queue?select=id", "page_steps?select=version", "pages?select=token", "signed_files?select=id", "quote_numbers?select=last", "book_marks?select=mark", "task_closings?select=task_id"]) assert.equal((await api(ben, "GET", t)).ok, false, t);
  assert.deepEqual((await api(ben, "GET", "cycle_days?select=cycle_id")).data, []);
  assert.deepEqual((await api(ben, "GET", "project_shares?select=project_id")).data, []);
  assert.deepEqual((await api(ben, "GET", "project_slack?select=project_id")).data, []);
  assert.deepEqual((await api(ben, "GET", "view_people?select=view_id")).data, []);
  assert.equal((await api(ana, "GET", "recent_items?select=item")).ok, false, "only through recent_list, which looks at what can be opened");
  // Every agency has fields from the start, so only its own.
  assert.deepEqual([...new Set((await api(ben, "GET", "attributes?select=workspace_id")).data.map((a) => a.workspace_id))], [wsB]);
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

test("a new agency starts with its fields, and a deleted one stays away", async () => {
  const fields = async (object) => (await api(ana, "GET", `attributes?workspace_id=eq.${wsA}&object=eq.${object}&select=key,id&order=position`)).data;
  assert.deepEqual((await fields("company")).map((f) => f.key), ["client_type", "services", "client_since", "contract_end"]);
  assert.deepEqual((await fields("person")).map((f) => f.key), ["role"]);
  assert.deepEqual((await fields("deal")).map((f) => f.key), ["services", "start_date", "source"]);
  assert.equal((await rpc(ana, "starter_fields", { p_ws: wsA })).ok, false, "only the database adds them");
  const role = (await fields("person"))[0].id;
  assert.ok((await api(ana, "DELETE", `attributes?id=eq.${role}`)).ok);
  assert.deepEqual(await fields("person"), []);
});

test("many rows are added at once, in order, and a bad one doesn't stop the rest", async () => {
  const rows = [
    { name: "Sheet One", domain: "one.sheet.test", client_type: "Retainer", services: ["SEO", "Content"], contract_end: "2027-03-31" },
    { name: "Sheet Two", domain: "one.sheet.test" },
    { name: "Sheet Three", made_up: "x" },
    { name: " " },
    { name: "Sheet Four" },
  ];
  const out = (await rpc(ana, "records_new", { p_ws: wsA, p_type: "company", p_rows: rows })).data;
  assert.deepEqual(out.map((r) => [r.n, Boolean(r.id)]), [[1, true], [2, false], [3, false], [4, false], [5, true]]);
  assert.match(out[1].error, /companies_domain/);
  const made = (await api(ana, "GET", "companies?name=like.Sheet*&select=name,fields,paid_total&order=created_at")).data;
  assert.deepEqual(made.map((c) => c.name), ["Sheet One", "Sheet Four"], "a refused row leaves nothing behind");
  assert.deepEqual(made[0].fields, { client_type: "Retainer", services: ["SEO", "Content"], contract_end: "2027-03-31" });
  assert.equal(made[0].paid_total, 0);
  const people = (await rpc(ana, "records_new", { p_ws: wsA, p_type: "person", p_rows: [{ name: "P1", company: "sheet one" }, { name: "P2", company: "Brand New" }, { name: "P3", company: "brand new" }] })).data;
  const at = (await api(ana, "GET", `contacts?id=in.(${people.map((p) => p.id)})&select=name,companies(name)&order=created_at`)).data;
  assert.deepEqual(at.map((p) => p.companies.name), ["Sheet One", "Brand New", "Brand New"]);
  assert.equal((await rpc(ben, "records_new", { p_ws: wsA, p_type: "company", p_rows: [{ name: "Spy" }] })).ok, false);
  assert.equal((await rpc(null, "records_new", { p_ws: wsA, p_type: "company", p_rows: [{ name: "Spy" }] })).ok, false);
  assert.equal((await rpc(ana, "records_new", { p_ws: wsA, p_type: "company", p_rows: Array(201).fill({ name: "x" }) })).ok, false);
  for (const c of ["Sheet One", "Sheet Four", "Brand New"]) await api(ana, "DELETE", `companies?name=eq.${encodeURIComponent(c)}&workspace_id=eq.${wsA}`);
});

const add = async (type, values, who = ana, ws = wsA) => rpc(who, "record_new", { p_ws: ws, p_type: type, p_values: values });
const one = async (path, who = ana) => (await api(who, "GET", path)).data[0];

test("the same record sent twice is added once, with what was typed since", async () => {
  const ids = [crypto.randomUUID(), crypto.randomUUID()];
  const send = (names) => rpc(ana, "records_new", { p_ws: wsA, p_type: "company", p_rows: names.map((name, i) => ({ id: ids[i], name, domain: `twice${i}.test` })) });
  assert.deepEqual((await send(["Twice A", "Twice B"])).data.map((r) => r.id), ids);
  const again = await send(["Twice A", "Twice B2"]);
  assert.deepEqual(again.data.map((r) => [r.id, r.error]), ids.map((id) => [id, null]));
  assert.deepEqual((await api(ana, "GET", "companies?name=like.Twice*&select=name&order=name")).data.map((c) => c.name), ["Twice A", "Twice B2"]);
  const deal = crypto.randomUUID();
  for (const company of ["Twice A", "twice a"]) assert.equal((await add("deal", { id: deal, name: "D", company, stage: "won" })).data.id, deal);
  assert.equal((await one(`deals?id=eq.${deal}&select=stage`)).stage, "won");
  assert.equal((await add("company", { id: ids[0], name: "Spy" }, ben, wsB)).ok, false, "another agency's id is no way in");
  assert.equal((await one(`companies?id=eq.${ids[0]}&select=name`)).name, "Twice A");
  await api(ana, "DELETE", `deals?id=eq.${deal}`);
  await api(ana, "DELETE", `companies?id=in.(${ids})`);
});

test("a website is saved one way however it comes in, and a page on a shared site is each client's own", async () => {
  const made = [];
  for (const [domain, saved] of [["https://www.Clean.test/about", "clean.test"], ["n/a", null], ["TBD", null], ["https://facebook.com/one/", "facebook.com/one"], ["facebook.com/two", "facebook.com/two"], ["facebook.com", "facebook.com"], ["www.facebook.com", "facebook.com"]]) {
    const r = await add("company", { name: `Site ${made.length}`, domain });
    assert.ok(r.ok, JSON.stringify(r.data));
    made.push(r.data.id);
    assert.equal((await one(`companies?id=eq.${r.data.id}&select=domain`)).domain, saved, domain);
  }
  for (const domain of ["call first", "foo", "a@b.test"]) assert.match((await add("company", { name: "Bad", domain })).data.message, /Website isn't valid/, domain);
  assert.match((await add("company", { name: "Same", domain: "http://clean.test" })).data.message, /companies_domain/);
  assert.match((await rpc(ana, "update_record", { p_type: "company", p_id: made[1], p_key: "domain", p_value: "nope" })).data.message, /Website isn't valid/);
  await api(ana, "DELETE", `companies?id=in.(${made})`);
});

test("a likely duplicate is pointed out, by name or website, and never to another agency", async () => {
  const ask = (rows, who = ana) => rpc(who, "client_twins", { p_ws: wsA, p_rows: rows });
  const { data } = await ask([{ name: "NORTHWIND DENTAL, LLC" }, { name: "Something else", domain: "https://www.northwind.example/home" }, { name: "Northwind" }, { name: "Northwind Dentál" }, { name: " " }, { id: clientA, name: "Northwind Dental" }]);
  assert.deepEqual(data.map((t) => [t.n, t.id, t.archived]), [1, 2, 4].map((n) => [n, clientA, false]));
  for (const who of [ben, null]) assert.equal((await ask([{ name: "Northwind Dental" }], who)).ok, false);
});

test("a client name two clients have is asked about, not guessed", async () => {
  const [a, b] = [(await add("company", { name: "Same Name" })).data.id, (await add("company", { name: "Same Name" })).data.id];
  assert.match((await add("person", { name: "P", company: "same name" })).data.message, /2 clients are called same name\. Please pick one/);
  const p = (await add("person", { name: "P", company_id: b })).data.id;
  assert.equal((await one(`contacts?id=eq.${p}&select=company_id`)).company_id, b);
  await rpc(ana, "clients_archive", { p_ids: [b], p_on: true });
  const q = (await add("person", { name: "Q", company: "Same Name" })).data.id;
  assert.equal((await one(`contacts?id=eq.${q}&select=company_id`)).company_id, a, "the one that isn't archived");
  await api(ana, "DELETE", `contacts?id=in.(${[p, q]})`);
  await api(ana, "DELETE", `companies?id=in.(${[a, b]})`);
});

test("a client is archived only when nothing is open, and anything new brings them back", async () => {
  const admin = { token: process.env.SUPABASE_SECRET_KEY };
  const id = (await add("company", { name: "Old Client" })).data.id;
  const put = (on, who = ana) => rpc(who, "clients_archive", { p_ids: [id], p_on: on });
  const archived = async () => Boolean((await one(`companies?id=eq.${id}&select=archived_at`)).archived_at);
  assert.equal((await put(true, ben)).data, 0);
  assert.equal((await put(true, null)).ok, false);
  assert.equal((await put(true)).data, 1);
  assert.equal(await archived(), true);
  assert.match((await rpc(ana, "search_all", { p_ws: wsA, p_words: "Old Client" })).data.find((x) => x.id === id).sub, /archived/, "still found");
  assert.equal((await put(false)).data, 1);
  const back = async (what, go) => { await put(true); assert.equal(await archived(), true, what); const r = await go(); assert.ok(r.ok, `${what}: ${JSON.stringify(r.data)}`); assert.equal(await archived(), false, what); return r.data; };
  await back("a deal", () => add("deal", { name: "New deal", company_id: id }));
  const [q] = await back("a quote", () => api(ana, "POST", "quotes?select=id", { workspace_id: wsA, company_id: id, title: "SEO" }));
  await api(ana, "DELETE", `quotes?id=eq.${q.id}`);
  const [sale] = (await api(admin, "POST", "sales?select=id", { workspace_id: wsA, company_id: id, number: 9001, status: "sent" })).data;
  const inv = await api(admin, "POST", "invoices?select=id", { workspace_id: wsA, company_id: id, number: 9001, sale_id: sale.id, status: "due", due_on: "2026-12-01", client: "Old Client", currency: "USD", lines: [], subtotal: 100, tax: 0, amount: 100 });
  assert.ok(inv.ok, JSON.stringify(inv.data));
  assert.match((await put(true)).data.message, /can't be archived while a payment is open/);
  assert.match((await api(ana, "PATCH", `companies?id=eq.${id}`, { archived_at: new Date().toISOString() })).data.message, /payment is open/, "no way around it");
  await api(admin, "DELETE", `invoices?id=eq.${inv.data[0].id}`);
  assert.equal((await put(true)).data, 1, "once it's settled");
  await api(admin, "DELETE", `companies?id=eq.${id}`);
});

test("who can't be deleted is named, only to their own agency", async () => {
  const admin = { token: process.env.SUPABASE_SECRET_KEY };
  const [a, b] = [(await add("company", { name: "Keep Me" })).data.id, (await add("company", { name: "Let Me Go" })).data.id];
  const [q] = (await api(ana, "POST", "quotes?select=id", { workspace_id: wsA, company_id: a, title: "SEO" })).data;
  const sign = await api(admin, "PATCH", `quotes?id=eq.${q.id}&select=id`, { status: "signed", signed_at: new Date().toISOString(), signature: {}, expires_on: "2030-01-01" });
  assert.ok(sign.ok, JSON.stringify(sign.data));
  assert.deepEqual((await rpc(ana, "clients_kept", { p_ids: [a, b] })).data, [{ id: a, name: "Keep Me" }]);
  assert.deepEqual((await rpc(ben, "clients_kept", { p_ids: [a, b] })).data, []);
  assert.equal((await rpc(null, "clients_kept", { p_ids: [a] })).ok, false);
  await api(ana, "DELETE", `companies?id=eq.${b}`);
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

test("what goes to the books is for owners and admins to see, and for nobody to change", async () => {
  const admin = { token: process.env.SUPABASE_SECRET_KEY };
  const { data: item } = await api(admin, "POST", "book_items?select=id", { workspace_id: wsA, kind: "fee", ref: "po_a", day: "2026-12-01", amount: 100, currency: "USD" });
  const account = { id: "1", name: "Bank" };
  assert.ok((await api(admin, "POST", "books", { workspace_id: wsA, provider: "xero", company_id: "t1", company_name: "Agency A", currency: "USD", start_on: "2026-12-01", income: account, clearing: account, fees: account, bank: account, manual: account, active: false })).ok);
  for (const t of ["books", "book_items"]) {
    assert.equal((await api(ana, "GET", `${t}?select=workspace_id`)).data.length, 1, t);
    for (const who of [ben, null]) assert.deepEqual((await api(who, "GET", `${t}?select=workspace_id&workspace_id=eq.${wsA}`)).data?.length ?? 0, 0, t);
    for (const who of [ana, ben]) assert.equal((await api(who, "PATCH", `${t}?workspace_id=eq.${wsA}`, { currency: "EUR" })).ok, false, t);
  }
  for (const who of [ana, ben, null]) {
    for (const t of ["stripe_moves", "stripe_payouts"]) assert.equal((await api(who, "GET", `${t}?select=id`)).ok, false, t);
    for (const [fn, body] of [["books_tick", { p_ws: wsA }], ["books_next", { p_ws: wsA }], ["books_skip", { p_ws: wsA, p_ids: [item[0].id] }], ["books_retry", { p_ws: wsA }], ["books_save", { p_ws: wsA, p: {} }], ["books_rates", { p_ws: wsA }]]) assert.equal((await rpc(who, fn, body)).ok, false, fn);
  }
});

test("an agency's accounting is for its owners and admins, and its sign-in for nobody", async () => {
  const admin = { token: process.env.SUPABASE_SECRET_KEY };
  assert.ok((await api(admin, "POST", "accounting_connections", { workspace_id: wsA, provider: "xero", account: "ca_a", status: "connected", company_id: "t1", company_name: "Agency A" })).ok);
  assert.ok((await api(admin, "POST", "accounting_attempts", { id: crypto.randomUUID(), workspace_id: wsA, user_id: ana.id, provider: "xero", account: "ca_b" })).ok);
  const read = async (who) => (await api(who, "GET", "accounting_connections?select=company_name,status")).data;
  assert.deepEqual(await read(ana), [{ company_name: "Agency A", status: "connected" }]);
  assert.deepEqual(await read(ben), []);
  assert.equal((await api(null, "GET", "accounting_connections?select=status")).ok, false);
  const kim = await person("kim");
  const token = (await rpc(ana, "invite_create", { p_ws: wsA, p_email: kim.email })).data;
  assert.ok((await rpc(kim, "invite_accept", { p_token: token })).ok);
  assert.deepEqual(await read(kim), [], "a member");
  for (const who of [ana, ben, kim]) {
    assert.equal((await api(who, "GET", "accounting_connections?select=account")).ok, false, "the sign-in stays on the server");
    assert.equal((await api(who, "GET", "accounting_attempts?select=id")).ok, false);
    assert.equal((await api(who, "PATCH", `accounting_connections?workspace_id=eq.${wsA}`, { company_name: "Taken" })).ok, false);
    assert.equal((await api(who, "DELETE", `accounting_connections?workspace_id=eq.${wsA}`)).ok, false);
    assert.equal((await rpc(who, "accounting_save", { p_attempt: crypto.randomUUID(), p_company_id: null, p_company_name: null, p_choices: [] })).ok, false);
  }
});

test("price increases and renewals: only the agency's own owners and admins, and nobody runs the inside parts", async () => {
  const day = new Date(Date.now() + 40 * 864e5).toISOString().slice(0, 10);
  const calls = { price_raise: { p_id: crypto.randomUUID(), p_ws: wsA, p_from: day, p_rows: [] }, price_remind: { p_ws: wsA }, quote_renew: { p_company: clientA }, billing_yearly_stop: { p_quote: crypto.randomUUID() } };
  for (const [fn, body] of Object.entries(calls)) for (const who of [ben, null]) assert.equal((await rpc(who, fn, body)).ok, false, fn);
  const inside = { parts_ahead: { p_company: clientA, p_day: day }, billing_ahead: { p_company: clientA, p_day: day }, billing_turn: { p_company: clientA, p_day: day }, billing_now: { p_company: clientA }, increase_tick: { p_now: new Date().toISOString() }, week_tick: { p_now: new Date().toISOString() } };
  for (const [fn, body] of Object.entries(inside)) for (const who of [ana, null]) assert.equal((await rpc(who, fn, body)).ok, false, fn);
});

test("clients who were moved in are for their agency to see, and change only by its functions", async () => {
  const admin = { token: process.env.SUPABASE_SECRET_KEY };
  assert.ok((await api(admin, "POST", "stripe_accounts?on_conflict=workspace_id", { workspace_id: wsA, account_id: `acct_${crypto.randomUUID()}`, charges_enabled: true })).ok);
  const sent = await rpc(ana, "moves_send", { p_id: crypto.randomUUID(), p_ws: wsA, p_stop: "agency", p_rows: [{ client: "Moved Client", person: "Dana Reyes", email: "moved@example.test", on: new Date(Date.now() + 12 * 86_400_000).toISOString().slice(0, 10), tax_bp: 0, lines: [{ name: "SEO", price: 90000 }] }] });
  assert.deepEqual(sent.data, { made: 1, left: [] });
  const [{ quote_id: id }] = (await api(ana, "GET", "moves?select=quote_id")).data;
  for (const who of [ben, null]) assert.equal((await api(who, "GET", "moves?select=quote_id")).data?.length ?? 0, 0);
  for (const who of [ana, ben, null]) {
    assert.equal((await api(who, "PATCH", `moves?quote_id=eq.${id}`, { ended_at: "2026-01-01" })).ok, false);
    assert.equal((await api(who, "DELETE", `moves?quote_id=eq.${id}`)).ok, false);
  }
  for (const who of [ben, null]) for (const [fn, body] of [["moves_send", { p_id: crypto.randomUUID(), p_ws: wsA, p_stop: "agency", p_rows: [{}] }], ["move_change", { p_quote: id, p_row: {} }], ["moves_remind", { p_ws: wsA, p_quotes: null }], ["moves_withdraw", { p_ws: wsA, p_quotes: [id] }], ["moves_ended", { p_ws: wsA, p_quotes: [id], p_on: true }]]) assert.equal((await rpc(who, fn, body)).ok, false, fn);
  assert.equal((await rpc(ana, "moves_withdraw", { p_ws: wsA, p_quotes: [id] })).data, 1);
});

test("variable amounts are only their agency's, and nobody writes them by hand", async () => {
  // A month as the billing would have made it.
  const [c] = (await api(ana, "POST", "companies?select=id", { workspace_id: wsA, name: "Variable Client" })).data;
  const [q] = (await api(ana, "POST", "quotes?select=id", { workspace_id: wsA, company_id: c.id, title: "Ads" })).data;
  const admin = { token: process.env.SUPABASE_SECRET_KEY };
  const [i] = (await api(admin, "POST", "invoices?select=id", { workspace_id: wsA, company_id: c.id, client: "", status: "open", due_on: "2031-01-10", lines: [], subtotal: 100, tax: 0, amount: 100, currency: "USD" })).data;
  const [u] = (await api(admin, "POST", "usages?select=id", { workspace_id: wsA, company_id: c.id, invoice_id: i.id, quote_id: q.id, line: "a", name: "Ads", rate: { kind: "range", most: 900 }, least: 100, tax_bp: 0, currency: "USD", from_on: "2031-01-10", to_on: "2031-02-09" })).data;
  assert.equal((await api(ana, "GET", "usages?select=id")).data.length, 1);
  for (const who of [ben, null]) assert.equal((await api(who, "GET", "usages?select=id")).data?.length ?? 0, 0);
  for (const who of [ana, ben, null]) {
    assert.equal((await api(who, "PATCH", `usages?id=eq.${u.id}`, { count: 1 })).ok, false);
    assert.equal((await api(who, "DELETE", `usages?id=eq.${u.id}`)).ok, false);
    for (const [fn, body] of [["usage_tick", { p_now: new Date().toISOString(), p_limit: 5 }], ["usage_open", { p_company: c.id, p_invoice: i.id, p_from: "2031-01-01", p_to: "2031-02-01" }], ["usage_tell", { p_ids: [u.id] }], ["usage_due", { p_ws: wsA, p_today: "2031-02-09" }]]) assert.equal((await rpc(who, fn, body)).ok, false, fn);
  }
  for (const who of [ben, null]) for (const [fn, body] of [["usages_enter", { p_ws: wsA, p_rows: [{ id: u.id, count: 1 }] }], ["usage_cap", { p_id: u.id }], ["usage_remind", { p_id: u.id }]]) assert.equal((await rpc(who, fn, body)).ok, false, fn);
  assert.equal((await rpc(null, "usage_answer", { p_token: "x", p_id: u.id, p_yes: true, p_statement: "", p_name: "Ana Ruiz" })).ok, false);
});

test("webhooks, events and deliveries: only the owners and admins of that agency, and nobody writes them", async () => {
  const id = crypto.randomUUID();
  assert.ok((await api({ token: process.env.SUPABASE_SECRET_KEY }, "POST", "hooks", { id, workspace_id: wsA, kind: "web", types: ["client.added"], url: "https://example.com/hook", secret: "whsec_x" })).ok);
  const seen = async (who, t) => (await api(who, "GET", `${t}?workspace_id=eq.${wsA}&select=id`)).data.length;
  assert.ok((await api(ana, "POST", "companies", { workspace_id: wsA, name: "Told to others" })).ok);
  for (const t of ["hooks", "events", "deliveries"]) {
    assert.equal(await seen(ana, t), 1, t);
    assert.equal(await seen(ben, t), 0, t);
    for (const [method, path, body] of [["POST", t, { workspace_id: wsA }], ["PATCH", `${t}?workspace_id=eq.${wsA}`, { workspace_id: wsB }], ["DELETE", `${t}?workspace_id=eq.${wsA}`]]) assert.equal((await api(ana, method, path, body)).ok, false, `${method} ${t}`);
  }
  for (const c of ["secret", "old_secret", "old_secrets", "account"]) assert.equal((await api(ana, "GET", `hooks?select=${c}`)).ok, false, c);
  for (const fn of ["hook_replace", "deliveries_next", "events_tick", "event_test", "delivery_sent", "deliveries_retry"]) assert.equal((await rpc(ana, fn, {})).ok, false, fn);
});

test("the days of monthly revenue: the agency's own, and nobody writes them", async () => {
  const row = { company_id: clientA, workspace_id: wsA, day: "2026-01-01", status: "active", monthly: 100, currency: "USD" };
  assert.ok((await api({ token: process.env.SUPABASE_SECRET_KEY }, "POST", "revenue_days", row)).ok);
  assert.equal((await api(ana, "GET", "revenue_days?select=day")).data.length, 1);
  assert.deepEqual((await api(ben, "GET", "revenue_days?select=day")).data, []);
  for (const [method, path, body] of [["POST", "revenue_days", { ...row, day: "2026-02-01" }], ["PATCH", `revenue_days?company_id=eq.${clientA}`, { monthly: 1 }], ["DELETE", `revenue_days?company_id=eq.${clientA}`]]) assert.equal((await api(ana, method, path, body)).ok, false, method);
});

test("what hands meetings over and keeps answers can't be called from outside", async () => {
  for (const [fn, args] of [
    ["meetings_hand", { p_ws: wsA, p_from: ana.id }], ["hours_ready", { p_ws: wsA, p_user: ana.id }], ["shared_host", { p_host: "gmail.com" }],
    ["form_keep_part", { p_token: "x", p_set: {}, p_drop: [] }],
  ]) for (const who of [ana, ben, null]) assert.equal((await rpc(who, fn, args)).ok, false, fn);
  for (const who of [ben, null]) assert.equal((await rpc(who, "member_leave", { p_ws: wsA, p_user: ana.id })).ok, false);
});
