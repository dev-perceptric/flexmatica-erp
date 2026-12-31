// The agency's own roles, and tasks only some people see (db/051_roles.sql).
// Needs the test database, and .env.local. Run with: npm run test:roles
import assert from "node:assert/strict";
import { before, test } from "node:test";
import { admin, ana, api, ben, person, rpc, today, ws } from "./kit.mjs";

const good = (r) => { assert.ok(r.ok, JSON.stringify(r.data)); return r.data; };
const no = (r, about) => { assert.equal(r.ok, false, "it went through"); if (about) assert.match(r.data.message ?? "", about); };
const ALL = { clients: "edit", sales: "edit", billing: "edit", projects: "edit", wiki: "edit" };
const role = async (name, can) => good(await api(ana, "POST", "roles?select=id", { workspace_id: ws, name, can: { ...ALL, ...can } }))[0].id;
const give = (p, r) => rpc(ana, "member_role", { p_ws: ws, p_user: p.id, p_role: r });
const rows = async (p, path) => good(await api(p, "GET", path));

let max, mia, kim, client, project, page;
before(async () => {
  client = good(await rpc(ana, "record_new", { p_ws: ws, p_type: "company", p_values: { name: "Northwind Dental" } })).id;
  [max, mia, kim] = [await person("max"), await person("mia"), await person("kim")];
  for (const p of [max, mia]) good(await rpc(p, "invite_accept", { p_token: good(await rpc(ana, "invite_create", { p_ws: ws, p_email: p.email, p_role: "member" })) }));
  project = good(await rpc(ana, "project_create", { p_ws: ws, p_name: "Website" }));
  project = project.id ?? project;
  page = good(await rpc(ana, "page_add", { p_ws: ws, p_title: "Handbook" }));
  page = page.id ?? page;
});

test("only owners and admins make roles, and give them out", async () => {
  no(await api(max, "POST", "roles?select=id", { workspace_id: ws, name: "Mine", can: ALL }));
  no(await api(ana, "POST", "roles?select=id", { workspace_id: ws, name: "Half", can: { clients: "edit" } }), /every area/);
  no(await api(ana, "POST", "roles?select=id", { workspace_id: ws, name: "Odd", can: { ...ALL, clients: "none" } }), /view clients/);
  const r = await role("Reader", { clients: "view" });
  no(await rpc(max, "member_role", { p_ws: ws, p_user: max.id, p_role: null }), /admin/i);
  no(await rpc(ben, "member_role", { p_ws: ws, p_user: max.id, p_role: r }), /admin/i);
  no(await rpc(ana, "member_role", { p_ws: ws, p_user: ana.id, p_role: r }), /member first/);
  assert.deepEqual(await rows(ben, `roles?workspace_id=eq.${ws}&select=id`), [], "another agency sees none");
  good(await give(max, r));
  no(await api(ana, "DELETE", `roles?id=eq.${r}&select=id`), /another one first/);
  assert.equal((await api(max, "PATCH", `workspace_members?user_id=eq.${max.id}&select=user_id`, { role_id: null })).ok, false, "nobody widens their own");
  good(await give(max, null));
  good(await api(ana, "DELETE", `roles?id=eq.${r}&select=id`));
});

test("a role with only projects sees no clients, quotes, money or wiki", async () => {
  good(await api(ana, "POST", "notes?select=id", { workspace_id: ws, company_id: client, body: "Secret" }));
  const r = await role("Designer", { clients: "none", sales: "none", billing: "none", wiki: "none" });
  assert.ok((await rows(max, "companies?select=id")).length, "a member without a role sees everything");
  good(await give(max, r));
  for (const t of ["companies", "contacts", "deals", "notes", "quotes", "invoices", "payments", "emails", "forms"]) assert.deepEqual(await rows(max, `${t}?select=id`), [], t);
  assert.deepEqual(await rows(max, `pages?id=eq.${page}&select=id`), []);
  assert.equal((await rows(max, `projects?id=eq.${project}&select=id`)).length, 1);
  const found = good(await rpc(max, "search_all", { p_ws: ws, p_words: "Handbook" }));
  assert.ok(!JSON.stringify(found).includes("Handbook"), "search finds no page");
  const name = (await rows(ana, `companies?id=eq.${client}&select=name`))[0].name;
  assert.ok(!JSON.stringify(good(await rpc(max, "search_all", { p_ws: ws, p_words: name }))).includes(client), "nor a client");
  const home = good(await rpc(max, "home", { p_ws: ws }));
  assert.equal(home.limited, true);
  assert.deepEqual([home.paid, home.needs, home.meetings], [0, [], []]);
  for (const f of ["report_revenue", "report_unpaid", "report_clients"]) no(await rpc(max, f, { p_ws: ws, ...(f === "report_revenue" ? { p_months: 6 } : {}) }), /role/);
  no(await rpc(max, "record_new", { p_ws: ws, p_type: "company", p_values: { name: "Sneaky" } }), /role/);
  good(await api(max, "POST", "tasks?select=id", { workspace_id: ws, title: "Own to-do" }));
  good(await give(max, null));
  assert.equal(good(await rpc(max, "home", { p_ws: ws })).limited, undefined);
});

test("looking isn't changing", async () => {
  const r = await role("Watcher", { clients: "view", sales: "view", billing: "view", projects: "view", wiki: "view" });
  const task = good(await api(ana, "POST", "tasks?select=id", { workspace_id: ws, project_id: project, title: "Write the copy" }))[0].id;
  good(await give(max, r));
  assert.equal((await rows(max, `companies?id=eq.${client}&select=id`)).length, 1);
  no(await rpc(max, "update_record", { p_type: "company", p_id: client, p_key: "name", p_value: "Taken" }), /role/);
  no(await rpc(max, "delete_records", { p_type: "company", p_ids: [client] }), /role/);
  no(await api(max, "POST", "notes?select=id", { workspace_id: ws, company_id: client, body: "Hi" }), /role/);
  no(await api(max, "PATCH", `tasks?id=eq.${task}&select=id`, { title: "Changed" }), /role/);
  no(await api(max, "POST", "tasks?select=id", { workspace_id: ws, project_id: project, title: "New" }), /role/);
  no(await rpc(max, "project_create", { p_ws: ws, p_name: "Mine" }), /role/);
  no(await rpc(max, "page_add", { p_ws: ws, p_title: "Mine" }), /role/);
  good(await api(max, "POST", "task_comments?select=id", { workspace_id: ws, task_id: task, body: "Looks good" }));
  // An own to-do stays theirs, and can't be carried into a project.
  const own = good(await api(max, "POST", "tasks?select=id", { workspace_id: ws, title: "Call home" }))[0].id;
  good(await api(max, "PATCH", `tasks?id=eq.${own}&select=id`, { done_at: new Date().toISOString() }));
  no(await api(max, "PATCH", `tasks?id=eq.${own}&select=id`, { project_id: project }), /role/);
  good(await give(max, null));
  good(await api(max, "PATCH", `tasks?id=eq.${task}&select=id`, { title: "Changed" }));
});

test("an invitation carries its role, and becoming an admin ends it", async () => {
  const r = await role("Freelancer", { clients: "none", sales: "none", billing: "none" });
  const token = good(await rpc(ana, "invite_as", { p_ws: ws, p_email: kim.email, p_role: r }));
  no(await api(ana, "DELETE", `roles?id=eq.${r}&select=id`), /invited/);
  no(await rpc(max, "invite_as", { p_ws: ws, p_email: "x@example.test", p_role: r }));
  good(await rpc(kim, "invite_accept", { p_token: token }));
  assert.deepEqual(await rows(kim, "companies?select=id"), []);
  good(await rpc(ana, "member_set_role", { p_ws: ws, p_user: kim.id, p_role: "admin" }));
  assert.ok((await rows(kim, "companies?select=id")).length);
  assert.equal((await rows(ana, `workspace_members?user_id=eq.${kim.id}&select=role_id`))[0].role_id, null);
  good(await rpc(ana, "member_set_role", { p_ws: ws, p_user: kim.id, p_role: "member" }));
});

test("a hidden task is seen by its people only, everywhere", async () => {
  const make = async (body) => good(await api(ana, "POST", "tasks?select=id", { workspace_id: ws, project_id: project, ...body }))[0].id;
  const secret = await make({ title: "Zebra payroll", due_at: today }), child = await make({ title: "Zebra child", parent_id: secret }), open = await make({ title: "Open one" });
  good(await api(ana, "POST", "task_comments?select=id", { workspace_id: ws, task_id: secret, body: "Zebra comment" }));
  good(await rpc(ana, "task_relate", { p_task: open, p_other: secret, p_kind: "blocked" }));
  good(await api(ana, "PATCH", `tasks?id=eq.${secret}&select=id`, { private: true }));
  assert.deepEqual((await rows(ana, `tasks?id=in.(${secret},${child})&select=private`)).map((t) => t.private), [true, true], "subtasks go along");
  assert.equal((await rows(ana, `tasks?id=eq.${await make({ title: "Zebra late", parent_id: secret })}&select=private`))[0].private, true);
  const blind = async (p) => {
    assert.deepEqual(await rows(p, "tasks?title=like.Zebra*&select=id"), []);
    for (const t of ["task_comments", "task_events", "task_files", "task_people"]) assert.deepEqual(await rows(p, `${t}?task_id=eq.${secret}&select=task_id`), [], t);
    assert.ok(!JSON.stringify(good(await rpc(p, "search_all", { p_ws: ws, p_words: "Zebra" }))).includes("Zebra"), "search");
    assert.ok(!JSON.stringify(good(await rpc(p, "project_activity", { p_project: project, p_before: null }))).includes("Zebra"), "activity");
    assert.deepEqual(good(await rpc(p, "task_around", { p_task: open })).relations.map((r) => r.task), [null], "a related task without its name");
    no(await api(p, "POST", "task_people?select=task_id", { workspace_id: ws, task_id: secret, user_id: p.id }));
    no(await api(p, "POST", "task_comments?select=id", { workspace_id: ws, task_id: secret, body: "Hi" }));
    no(await rpc(p, "update_record", { p_type: "task", p_id: secret, p_key: "title", p_value: "Taken" }));
    const change = await api(p, "PATCH", `tasks?id=eq.${secret}&select=id`, { private: false });
    assert.ok(!change.ok || !change.data.length);
  };
  await blind(max);
  await blind(mia);
  good(await api(ana, "POST", "task_people?select=task_id", { workspace_id: ws, task_id: secret, user_id: mia.id }));
  assert.equal((await rows(mia, `tasks?id=eq.${secret}&select=id`)).length, 1, "picked");
  await blind(max);
  good(await api(ana, "PATCH", `tasks?id=eq.${secret}&select=id`, { assignees: [max.id] }));
  assert.equal((await rows(max, `tasks?id=eq.${secret}&select=id`)).length, 1, "assigned");
  no(await api(ana, "PATCH", `tasks?id=eq.${secret}&select=id`, { project_id: null }), /everyone/);
  // Never for a client.
  good(await api(ana, "PATCH", `tasks?id=eq.${secret}&select=id`, { shared: true }));
  assert.equal((await rows(ana, `tasks?id=eq.${secret}&select=shared`))[0].shared, false);
  good(await api(ana, "PATCH", `tasks?id=eq.${secret}&select=id`, { assignees: [], private: false }));
  assert.equal((await rows(max, `tasks?id=eq.${secret}&select=id`)).length, 1, "shown again");
});

test("whoever hides a task goes on seeing it", async () => {
  const id = good(await api(ana, "POST", "tasks?select=id", { workspace_id: ws, project_id: project, title: "Not Max's" }))[0].id;
  good(await api(max, "PATCH", `tasks?id=eq.${id}&select=id`, { private: true }));
  assert.equal((await rows(max, `tasks?id=eq.${id}&select=id`)).length, 1);
  assert.equal((await rows(mia, `tasks?id=eq.${id}&select=id`)).length, 0);
});

test("sales without billing: quotes work, invoices don't show", async () => {
  const r = await role("Seller", { clients: "view", billing: "none", projects: "none" });
  const who = good(await rpc(ana, "record_new", { p_ws: ws, p_type: "person", p_values: { name: "Ana Ruiz", email: "ruiz@example.test", company_id: client } })).id;
  good(await rpc(ana, "record_new", { p_ws: ws, p_type: "deal", p_values: { name: "SEO", monthly: 1800, company: "Northwind Dental" } }));
  good(await give(max, r));
  good(await api(admin, "POST", "stripe_accounts", { workspace_id: ws, account_id: `acct_roles_${Date.now()}`, charges_enabled: true }));
  const q = good(await api(max, "POST", "quotes?select=id", { workspace_id: ws, company_id: client, contact_id: who, title: "SEO", lines: [{ id: "a", name: "SEO retainer", description: "", qty: 1, price: 180000, every: "month", optional: false, picked: false }] }))[0].id;
  good(await rpc(max, "quote_send", { p_id: q }));
  assert.deepEqual(await rows(max, "sales?select=id"), []);
  assert.deepEqual(await rows(max, `projects?id=eq.${project}&select=id`), []);
  assert.equal(good(await rpc(max, "home", { p_ws: ws })).limited, true);
  no(await api(max, "POST", "sales?select=id", { workspace_id: ws, company_id: client, contact_id: who }));
  good(await give(max, null));
});

test("no role changes nothing for the team", async () => {
  const sent = good(await rpc(max, "home", { p_ws: ws }));
  assert.equal(sent.limited, undefined);
  good(await rpc(max, "update_record", { p_type: "company", p_id: client, p_key: "name", p_value: "Northwind Dental" }));
});

test("what's inside a hidden task goes by it, and nothing around it says its name", async () => {
  const make = async (body, who = ana) => good(await api(who, "POST", "tasks?select=id", { workspace_id: ws, project_id: project, ...body }))[0].id;
  const sees = async (p, id) => (await rows(p, `tasks?id=eq.${id}&select=id`)).length === 1;
  const top = await make({ title: "Quokka plan", private: true }), loose = await make({ title: "Quokka part" });
  assert.ok(await sees(max, loose));
  good(await api(ana, "PATCH", `tasks?id=eq.${loose}&select=id`, { parent_id: top }));
  assert.equal(await sees(max, loose), false, "moved inside, so hidden");
  good(await api(ana, "POST", "task_people?select=task_id", { workspace_id: ws, task_id: top, user_id: max.id }));
  assert.ok(await sees(max, loose), "whoever sees the task sees what's inside");
  // Max logs time and starts the timer, and is taken off again.
  good(await api(ana, "PATCH", `projects?id=eq.${project}&select=id`, { parts: ["time"] }));
  good(await api(max, "POST", "time_entries?select=id", { workspace_id: ws, task_id: top, day: today(), minutes: 30 }));
  good(await rpc(max, "timer_start", { p_task: top }));
  good(await api(ana, "DELETE", `task_people?task_id=eq.${top}&user_id=eq.${max.id}&select=task_id`));
  assert.equal(await sees(max, loose), false);
  const timer = good(await rpc(max, "timer_now", { p_ws: ws }));
  assert.ok(!JSON.stringify(timer).includes("Quokka"), JSON.stringify(timer));
  good(await api(ana, "PATCH", `tasks?id=eq.${top}&select=id`, { private: false }));
  assert.ok(await sees(max, top));
  assert.equal(await sees(max, loose), false, "what's inside stays hidden");
  good(await api(ana, "PATCH", `tasks?id=eq.${top}&select=id`, { private: true }));
  good(await rpc(max, "timer_stop", { p_ws: ws }).then((r) => (r.ok ? r : { ok: true, data: null })));
  good(await api(admin, "DELETE", `tasks?id=eq.${top}&select=id`));
  assert.ok(!JSON.stringify(await rows(max, `time_entries?project_id=eq.${project}&select=title`)).includes("Quokka"), "nor after it's deleted");
});

test("a task leaves its project without its hidden subtasks", async () => {
  const make = async (body) => good(await api(ana, "POST", "tasks?select=id", { workspace_id: ws, project_id: project, ...body }))[0].id;
  const up = await make({ title: "Leaves" }), sub = await make({ title: "Stays", parent_id: up, private: true });
  good(await api(ana, "PATCH", `tasks?id=eq.${up}&select=id`, { project_id: null }));
  assert.deepEqual(await rows(ana, `tasks?id=eq.${sub}&select=project_id,parent_id,private`), [{ project_id: project, parent_id: null, private: true }]);
});

test("a role keeps clients' names out of other lists, and clients with money can't be deleted past it", async () => {
  const owned = good(await rpc(ana, "project_create", { p_ws: ws, p_name: "Yearly work" }));
  good(await api(ana, "PATCH", `projects?id=eq.${owned}&select=id`, { company_id: client }));
  const none = await role("No clients", { clients: "none", sales: "none", billing: "none" }), noMoney = await role("No money", { sales: "none", billing: "none" }), looks = await role("Looks", { clients: "view" });
  good(await give(max, none));
  assert.ok(!JSON.stringify(good(await rpc(max, "search_all", { p_ws: ws, p_words: "Yearly" }))).includes("Northwind"));
  good(await give(max, noMoney));
  no(await rpc(max, "delete_records", { p_type: "company", p_ids: [client] }), /quotes or invoices/);
  good(await give(max, looks));
  good(await rpc(max, "meetings_setup", { p_ws: ws }));
  good(await give(max, null));
});
