// What an agency pays us: the trial, the three plans, their limits and what happens at the end (db/054_plans.sql).
// Needs the test database, the app and the stand-in for Stripe. Run with: npm run test:plan
// The last test takes plans away again, so the other suites find everything unlimited.
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { admin, ana, api, card, client, connect, fake, inbox, job, mailJob, nextMonth, open, paid, person, post, rpc, signed, settled, ws, get } from "./kit.mjs";

const good = (r) => { assert.ok(r.ok, JSON.stringify(r.data)); return r.data; };
const no = (r, about) => { assert.equal(r.ok, false, "it went through"); if (about) assert.match(r.data.message ?? r.data.error ?? "", about); };
const secret = process.env.JOB_SECRET;
const run = async (now) => good(await fetch(`${process.env.APP ?? "http://127.0.0.1:3000"}/api/jobs/plans`, { method: "POST", headers: { Authorization: `Bearer ${secret}` }, body: JSON.stringify({ now }) }).then(async (r) => ({ ok: r.ok, data: await r.json() })));
const now = async (who = ana, w = ws) => good(await rpc(who, "plan_now", { p_ws: w }));
const set = (patch, w = ws) => api(admin, "PATCH", `subscriptions?workspace_id=eq.${w}`, patch);
const trial = (days, w = ws) => api(admin, "PATCH", `workspaces?id=eq.${w}`, { trial_ends_at: new Date(Date.now() + days * 864e5).toISOString() });
const off = () => api(admin, "DELETE", "plan_power?one=eq.true");
const invite = (p) => rpc(ana, "invite_create", { p_ws: ws, p_email: p.email, p_role: "member" });
let max, c, project, share;

before(async () => {
  await off();
  max = await person("max");
  c = await client();
  project = good(await rpc(ana, "project_create", { p_ws: ws, p_name: "Website" }));
  project = project.id ?? project;
  good(await api(admin, "PATCH", `projects?id=eq.${project}`, { parts: ["rules", "time"] }));
});
after(off);

test("nothing is limited, and no trial runs out, until the server can sell a plan", async () => {
  await trial(-30);
  assert.equal((await now()).state, "off");
  good(await rpc(ana, "record_new", { p_ws: ws, p_type: "company", p_values: { name: "Before" } }));
});

test("plans begin once, and an agency that's here already gets a whole trial", async () => {
  await run();
  const p = await now();
  assert.equal(p.state, "trial");
  assert.ok(Date.parse(p.ends) > Date.now() + 13.9 * 864e5);
  await trial(3.5);
  await run();
  assert.ok(Date.parse((await now()).ends) < Date.now() + 4 * 864e5, "a second start gives nothing more");
  await trial(10);
});

test("a trial has everything", async () => {
  good(await api(ana, "POST", "roles?select=id", { workspace_id: ws, name: "Reader", can: { clients: "view", sales: "edit", billing: "edit", projects: "edit", wiki: "edit" } }));
  good(await rpc(ana, "project_share_set", { p_project: project, d: { on: true } }));
  share = (await get(`project_shares?project_id=eq.${project}&select=token`))[0].token;
  assert.ok(good(await rpc(null, "client_open", { p_token: share })));
});

test("only an owner chooses, and outsiders see nothing", async () => {
  good(await rpc(max, "invite_accept", { p_token: good(await invite(max)) }));
  no(await post("/api/plan", { ws, plan: "agency" }, max), /Only an owner/);
  assert.equal(await now(await person("eve")), null);
  assert.equal((await now(max)).state, "trial");
  no(await post("/api/plan", { ws, plan: "free" }, ana), /Choose a plan/);
  no(await api(ana, "PATCH", `workspaces?id=eq.${ws}`, { trial_ends_at: "2099-01-01" }));
  no(await api(ana, "GET", "subscriptions?select=plan"));
  no(await rpc(ana, "plan_gift", { p_email: ana.email, p_plan: "studio" }));
  no(await rpc(ana, "plan_found", { p_customer: "x", p_plan: "studio", p_status: "active", p_subscription: null, p_ends: null, p_cancels: false }));
});

test("choosing during the trial keeps its free days", async () => {
  const { url } = good(await post("/api/plan", { ws, plan: "solo" }, ana));
  const cs = (await fake()).sessions.findLast((x) => x.mode === "subscription");
  assert.equal(Number(cs.asked.subscription_data.trial_end), Math.floor(Date.parse((await now()).ends) / 1000));
  assert.equal((await fake()).prices.find((x) => x.id === cs.asked.line_items[0].price).unit_amount, 4900);
  assert.equal((await card(url, "4000000000009995")).status, 200);
  good(await post("/api/plan", { ws, back: true }, ana));
  assert.equal((await now()).state, "trial", "a refused card buys nothing");
  // A second go closes the first page, so nobody ends up with two subscriptions.
  const again = good(await post("/api/plan", { ws, plan: "solo" }, ana));
  assert.match(await (await card(url, "4242424242424242")).text(), /closed/);
  assert.equal((await card(again.url, "4242424242424242")).status, 303);
  good(await post("/api/plan", { ws, back: true }, ana));
  const p = await now();
  assert.deepEqual([p.state, p.plan, p.people, p.seats], ["active", "solo", 2, 2]);
  assert.equal(p.free, true);
});

test("a smaller plan stops what's new and keeps what's there", async () => {
  no(await invite(await person("third")), /includes 2 people/);
  no(await api(ana, "POST", "roles", { workspace_id: ws, name: "Second", can: { clients: "view", sales: "edit", billing: "edit", projects: "edit", wiki: "edit" } }), /Studio/);
  assert.equal((await get(`roles?workspace_id=eq.${ws}&select=id`)).length, 1);
  no(await rpc(ana, "project_create", { p_ws: ws, p_name: "Secret", p_private: true }), /Studio/);
  no(await api(ana, "POST", "task_rules", { workspace_id: ws, project_id: project, name: "Hello", trigger: "created", actions: [{ do: "comment", text: "Hi" }] }), /Agency/);
  assert.equal((await rpc(null, "client_open", { p_token: share })).data, null, "the client page rests");
  good(await rpc(ana, "project_share_set", { p_project: project, d: { on: false } }));
  no(await rpc(ana, "project_share_set", { p_project: project, d: { on: true } }), /Agency/);
  const task = good(await api(ana, "POST", "tasks?select=id", { workspace_id: ws, project_id: project, title: "Write" }))[0].id;
  no(await rpc(ana, "timer_start", { p_task: task }), /Agency/);
  // One that ran before the plan got smaller can still be stopped and logged.
  good(await api(admin, "POST", "timers", { workspace_id: ws, user_id: ana.id, task_id: task, project_id: project, day: new Date().toISOString().slice(0, 10), seconds: 600 }));
  assert.equal(good(await rpc(ana, "timer_log", { p_ws: ws, p_minutes: null, p_note: "", p_billable: null })), 10);
});

test("a larger plan is there at once, and a refused card changes nothing", async () => {
  await fake({ saved: "insufficient_funds" });
  no(await post("/api/plan", { ws, plan: "agency" }, ana), /card was declined/);
  assert.equal((await now()).plan, "solo");
  await fake({ saved: null });
  assert.deepEqual(good(await post("/api/plan", { ws, plan: "agency" }, ana)), { ok: true });
  assert.equal((await now()).plan, "agency");
  assert.equal((await fake()).subs.length >= 1, true);
  const third = await person("three");
  good(await rpc(third, "invite_accept", { p_token: good(await invite(third)) }));
  good(await rpc(ana, "project_share_set", { p_project: project, d: { on: true } }));
  assert.ok((await rpc(null, "client_open", { p_token: share })).data);
  no(await post("/api/plan", { ws, plan: "solo" }, ana), /your team has 3/);
});

test("a rule rests on Solo and works again on Agency", async () => {
  good(await api(ana, "POST", "task_rules", { workspace_id: ws, project_id: project, name: "Hello", trigger: "created", actions: [{ do: "comment", text: "Welcome" }] }));
  const made = async (title) => { const id = good(await api(ana, "POST", "tasks?select=id", { workspace_id: ws, project_id: project, title }))[0].id; return (await get(`task_comments?task_id=eq.${id}&select=id`)).length; };
  assert.equal(await made("One"), 1);
  await set({ plan: "solo" });
  assert.equal(await made("Two"), 0);
  await set({ plan: "agency" });
  assert.equal(await made("Three"), 1);
});

test("a refused payment: everything goes on, and the owner hears of it once", async () => {
  const { customer } = (await api(admin, "GET", `subscriptions?workspace_id=eq.${ws}&select=customer`)).data[0];
  await fake({ sub: customer, set: { status: "past_due" } });
  await run(new Date(Date.now() + 13 * 36e5).toISOString());
  assert.equal((await now()).state, "late");
  good(await rpc(ana, "record_new", { p_ws: ws, p_type: "company", p_values: { name: "Still fine" } }));
  await run(new Date(Date.now() + 26 * 36e5).toISOString());
  await mailJob(new Date(Date.now() + 60_000).toISOString());
  const got = await settled(async () => { const l = (await inbox(ana.email)).filter((m) => /payment didn't go through/.test(m.subject)); return l.length ? l : null; }, "the email");
  assert.equal(got.length, 1);
});

test("the end of a plan stops new work, and never the clients or their payments", async () => {
  await connect();
  const running = await paid(await client()), sent = await signed(await client());
  const { customer } = (await api(admin, "GET", `subscriptions?workspace_id=eq.${ws}&select=customer`)).data[0];
  const draft = good(await api(ana, "POST", "quotes?select=id", { workspace_id: ws, company_id: c.id, contact_id: c.who, title: "Later", lines: [{ id: "a", name: "SEO", description: "", qty: 1, price: 1000, every: "month", optional: false, picked: false }] }))[0].id;
  await trial(-1);
  await fake({ sub: customer, set: { status: "unpaid" } });
  good(await post("/api/plan", { ws, back: true }, ana));
  const p = await now();
  assert.deepEqual([p.state, p.plan, p.chosen], ["ended", "agency", "agency"]);
  no(await rpc(ana, "record_new", { p_ws: ws, p_type: "company", p_values: { name: "Too late" } }), /has ended/);
  no(await api(ana, "POST", "tasks", { workspace_id: ws, project_id: project, title: "Too late" }), /has ended/);
  no(await rpc(ana, "quote_send", { p_id: draft }), /has ended/);
  good(await api(ana, "PATCH", `quotes?id=eq.${draft}`, { title: "Still mine to write" }));
  assert.ok((await get(`companies?workspace_id=eq.${ws}&select=id`)).length > 2, "everything is still there");
  // A client still pays, and next month's charge still happens.
  const { data } = await post(`/api/pay/${sent.token}`, { statement: (await open(sent)).pay.ways[0].statement, way: "card" });
  assert.equal(data.state, "go");
  assert.equal((await card(data.url, "4242424242424242")).status, 303);
  assert.equal((await post(`/api/pay/${sent.token}`, { check: true })).data.state, "paid");
  const before_ = (await get("invoices?status=eq.paid&select=id")).length;
  good(await job(`${nextMonth()}T18:00:00Z`));
  assert.ok((await get("invoices?status=eq.paid&select=id")).length > before_, "the monthly charge went through");
  assert.ok(running.id);
});

test("choosing again after the end charges at once and opens everything", async () => {
  const { url } = good(await post("/api/plan", { ws, plan: "studio" }, ana));
  assert.equal((await fake()).sessions.findLast((x) => x.mode === "subscription").asked.subscription_data.trial_end, undefined);
  assert.ok(!(await fake()).subs.some((x) => x.status === "unpaid"), "the old one can't start again");
  await card(url, "4242424242424242");
  // The tab was closed too early, so the app asks by itself.
  await run(new Date(Date.now() + 15 * 6e4).toISOString());
  assert.deepEqual([(await now()).state, (await now()).plan], ["active", "studio"]);
  good(await rpc(ana, "record_new", { p_ws: ws, p_type: "company", p_values: { name: "Back" } }));
  // Cancelled at Stripe: the plan stays until its last day.
  const portal = good(await post("/api/plan", { ws, portal: true }, ana));
  await fetch(portal.url, { method: "POST", redirect: "manual", body: new URLSearchParams({ cancel: "1" }) });
  good(await post("/api/plan", { ws, back: true }, ana));
  assert.deepEqual([(await now()).state, (await now()).cancels], ["active", true]);
  good(await post("/api/plan", { ws, plan: "studio" }, ana));
  assert.equal((await now()).cancels, false, "kept after all");
});

test("a free plan is ours to give, and trial emails come once", async () => {
  const [dan, fay] = [await person("dan"), await person("fay")];
  const w = good(await rpc(dan, "create_workspace", { p_name: "Agency D" })), f = good(await rpc(fay, "create_workspace", { p_name: "Agency F" }));
  await trial(2, w);
  await trial(2, f);
  assert.equal(good(await rpc(admin, "plan_gift", { p_email: fay.email, p_plan: "studio" })), "Agency F");
  for (let i = 0; i < 2; i++) await run();
  await trial(-0.5, w);
  await trial(-0.5, f);
  for (let i = 0; i < 2; i++) await run();
  await mailJob(new Date(Date.now() + 60_000).toISOString());
  const got = await settled(async () => { const l = (await inbox(dan.email)).filter((m) => /trial/.test(m.subject)); return l.length >= 2 ? l : null; }, "both emails");
  assert.equal(got.length, 2);
  assert.equal((await inbox(fay.email)).filter((m) => /trial/.test(m.subject)).length, 0);
  assert.equal((await now(fay, f)).state, "gift");
  no(await post("/api/plan", { ws: f, plan: "solo" }, fay), /for free/);
  good(await rpc(admin, "plan_gift", { p_email: fay.email, p_plan: null }));
  assert.equal((await now(fay, f)).state, "ended");
});

test("a free plan never lands on top of a paid one, and Stripe's news doesn't undo it", async () => {
  const gil = await person("gil"), w = good(await rpc(gil, "create_workspace", { p_name: "Agency G" }));
  const cus = `cus_${w.slice(0, 8)}`, gift = (p) => rpc(admin, "plan_gift", { p_email: gil.email, p_plan: p });
  good(await api(admin, "POST", "subscriptions?on_conflict=workspace_id", { workspace_id: w, plan: "solo", status: "active", customer: cus, subscription: "sub_g" }));
  no(await gift("studio"), /would go on paying.*Payment details/);
  assert.deepEqual([(await now(gil, w)).plan, (await now(gil, w)).state], ["solo", "active"]);
  good(await set({ cancels: true }, w));
  good(await gift("studio"));
  good(await rpc(admin, "plan_found", { p_customer: cus, p_plan: "solo", p_status: "active", p_subscription: "sub_g", p_ends: null, p_cancels: true }));
  assert.deepEqual([(await now(gil, w)).plan, (await now(gil, w)).state], ["studio", "gift"]);
  // Taken back, the plan they pay for is read from Stripe at once.
  good(await gift(null));
  const [row] = good(await api(admin, "GET", `subscriptions?workspace_id=eq.${w}&select=gift,checked_at`));
  assert.ok(!row.gift && Date.parse(row.checked_at) < Date.now() - 12 * 36e5);
  await api(admin, "DELETE", `subscriptions?workspace_id=eq.${w}`);
});
