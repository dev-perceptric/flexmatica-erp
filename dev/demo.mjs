// Fills one agency with a bit of everything, so every screen has something on it, and writes who and where to a file for
// dev/shots.mjs. Needs what npm run test:pay needs. Run with: node --env-file=.env.local dev/demo.mjs <file.json>
import { writeFileSync } from "node:fs";
import { admin, ana, api, bank, client, connect, fake, job, line, paid, pay, person, rpc, signed, ws } from "../tests/live/kit.mjs";

const bad = [];
const good = (r, what) => { if (!r.ok) bad.push(`${what}: ${JSON.stringify(r.data)?.slice(0, 200)}`); return r.data; };
const add = async (table, body, who = ana) => good(await api(who, "POST", `${table}?select=${{ sales: "id,token", quotes: "id,token", agreements: "id,token" }[table] ?? "id"}`, body), table)?.[0] ?? {};
const set = async (path, body) => good(await api(admin, "PATCH", path, body), path);
const call = async (fn, body, who = ana) => good(await rpc(who, fn, body), fn);
const day = (n) => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10);
const at = (n, h = 15) => `${day(n)}T${String(h).padStart(2, "0")}:00:00Z`;

await connect({ pay_bank: false, name: "Fieldnote" });
await fake({ saved: null, hold: false, broken: false });
const kim = await person("kim"), lee = await person("lee");
for (const who of [kim, lee]) await call("invite_accept", { p_token: await call("invite_create", { p_ws: ws, p_email: who.email, p_role: "member" }) }, who);

const NAMES = ["Northwind Dental", "Harbor Law Group", "Cedar Yoga Studio", "Blue Peak Roofing", "Lakeside Vets", "Summit Plumbing", "Maple Street Bakery", "Granite Fitness", "Riverside Physio", "Fern Accounting", "Brightside Pediatrics", "Oak & Iron Furniture"];
const PEOPLE = ["Dana Reyes", "Miles Okafor", "Priya Nair", "Tom Becker", "Ella Sørensen", "Luis Ortega", "June Park", "Omar Haddad", "Nina Weiss", "Theo Grant", "Maya Lindqvist", "Sam Whitlock"];
const C = [];
for (const [i, name] of NAMES.entries()) {
  const c = await client();
  await set(`companies?id=eq.${c.id}`, { name });
  await set(`contacts?id=eq.${c.who}`, { name: PEOPLE[i] });
  C.push({ ...c, name });
}
const SEO = line({ name: "SEO retainer", description: "Technical fixes, content and links" }), ADS = line({ name: "Google Ads management", price: 120000 }), SITE = line({ id: "b", name: "Site audit", price: 50000, every: "once" });
await Promise.all([["SEO retainer", 180000, "month"], ["Google Ads management", 120000, "month"], ["Local SEO", 60000, "month"], ["Site audit", 50000, "once"], ["Website", 480000, "once"]].map(([name, price, every]) => add("services", { workspace_id: ws, name, description: "", price, every })));

// Billing: seven who pay, one refused, one from a bank, quotes in every state.
for (const i of [1, 2, 3, 4, 8, 9, 10]) await paid(C[i], { title: "SEO retainer", lines: i % 2 ? [SEO, SITE] : [ADS], min_months: i % 3 ? 6 : 0 });
await call("billing_end", { p_company: C[2].id, p_now: false });
await set(`billing?company_id=eq.${C[1].id}`, { min_until: day(35) });
await paid(C[5], { title: "Google Ads", lines: [ADS] });
await set(`billing?company_id=eq.${C[5].id}`, { next_on: day(-1) });
await fake({ saved: "insufficient_funds" });
await job(`${day(0)}T23:30:00Z`);
await fake({ saved: null });
await set(`workspaces?id=eq.${ws}`, { pay_bank: true });
const slow = await signed(C[11], { title: "Website", lines: [SITE] });
const { data: go } = await pay(slow, { way: "bank" });
if (go?.url) await bank(go.url);
const quote = async (c, more = {}) => add("quotes", { workspace_id: ws, company_id: c.id, contact_id: c.who, title: "SEO retainer", lines: [SEO, SITE], ...more });
const draft = await quote(C[0], { title: "SEO retainer and audit" });
const seen = await quote(C[7]); await call("quote_send", { p_id: seen.id }); await rpc(null, "quote_seen", { p_token: seen.token }); await set(`quotes?id=eq.${seen.id}`, { viewed_at: at(-3) });
const old = await quote(C[6], { title: "Local SEO" }); await call("quote_send", { p_id: old.id }); await set(`quotes?id=eq.${old.id}`, { sent_at: at(-33), expires_on: day(-3) });
const no = await quote(C[6], { title: "Google Ads" }); await call("quote_send", { p_id: no.id }); await rpc(null, "quote_decline", { p_token: no.token, p_version: 1, p_reason: "The budget moved to next year" });
const wait = await signed(C[0], { title: "Site audit", lines: [SITE] });

const sale = async (c, more = {}) => add("sales", { workspace_id: ws, company_id: c.id, contact_id: c.who, lines: [line({ name: "Landing page", price: 240000, every: "once" })], ...more });
const bill = await sale(C[4]); await call("sale_send", { p_id: bill.id }); await set(`invoices?sale_id=eq.${bill.id}`, { due_on: day(-9) });
const plan = await sale(C[8], { plan: [{ id: "p1", name: "Start", when: "start", percent: 50 }, { id: "p2", name: "Launch", when: "done" }] }); await call("sale_send", { p_id: plan.id });
const billDraft = await sale(C[9]);

// Sales work: deals, contracts, forms, meetings.
const pipeline = (await api(ana, "GET", "pipelines?select=id&limit=1")).data?.[0]?.id;
const stages = (await api(ana, "GET", `pipeline_stages?pipeline_id=eq.${pipeline}&select=key&order=position`)).data ?? [];
await Promise.all([["Northwind Dental, SEO", 0, 1800], ["Granite Fitness, ads", 7, 1200], ["Maple Street, local SEO", 6, 600], ["Fern Accounting, website", 9, 900], ["Oak & Iron, SEO", 11, 1800], ["Riverside, ads", 8, 1500]].map(([name, c, monthly], i) => add("deals", { workspace_id: ws, company_id: C[c].id, contact_id: C[c].who, name, monthly, pipeline_id: pipeline, stage: stages[i % Math.max(1, stages.length)]?.key, close_date: day(5 + i * 4) })));
const terms = await add("contracts", { workspace_id: ws, name: "Service agreement", body: "## Services\nThe services are listed in quote {{number}} for {{client}}.\n\n## Fees and payment\n{{monthly}} per month.\n- Due on the first day of each month\n- Paid by card, automatically" });
const nda = await add("agreements", { workspace_id: ws, company_id: C[1].id, contact_id: C[1].who, name: "Confidentiality", body: "## Purpose\n{{client}} and {{agency}} agree to keep shared information private." });
const nda2 = await add("agreements", { workspace_id: ws, company_id: C[3].id, contact_id: C[3].who, name: "Confidentiality", body: "## Purpose\n{{client}} and {{agency}} agree." }); await call("agreement_send", { p_id: nda2.id });
await call("meetings_setup", { p_ws: ws });
const [type] = (await api(ana, "GET", `meeting_types?owner_id=eq.${ana.id}&select=*&limit=1`)).data ?? [];
for (const [i, c, n, h] of [[0, 0, 0, 23], [1, 7, 1, 15], [2, 6, 2, 18], [3, 11, -2, 16]]) await add("meetings", { workspace_id: ws, type_id: type?.id, host_id: ana.id, company_id: C[c].id, contact_id: C[c].who, title: ["Intro call", "Strategy call", "Quote review", "Intro call"][i], minutes: 30, place: "video", place_at: "https://meet.example.test/abc", name: PEOPLE[c], email: "guest@example.test", timezone: "America/New_York", start_at: at(n, h), end_at: at(n, h).replace(":00:00Z", ":30:00Z"), free_at: at(n, h).replace(":00:00Z", ":30:00Z") }, admin);
for (const body of ["Prefers email over calls. Budget is set each quarter.", "Asked for a report on the first Monday of the month."]) await add("notes", { workspace_id: ws, company_id: C[1].id, author_id: ana.id, body });

// Work: projects with every part, goals, releases, teams, pages, time.
const project = async (p_name, more = {}) => { const id = await call("project_create", { p_ws: ws, p_name, ...more }); return { id, s: (await api(ana, "GET", `project_states?project_id=eq.${id}&select=id,kind&order=position`)).data }; };
const web = await project("Website relaunch", { p_company: C[1].id }), ads = await project("Spring campaign", { p_company: C[4].id }), inner = await project("Agency handbook");
await call("update_record", { p_type: "project", p_id: web.id, p_key: "parts", p_value: ["time", "cycles", "modules", "milestones", "pages", "requests"] });
const cycle = await add("cycles", { workspace_id: ws, project_id: web.id, name: "Cycle 1", start_on: day(-4), end_on: day(9) });
await add("cycles", { workspace_id: ws, project_id: web.id, name: "Cycle 2", start_on: day(10), end_on: day(23) });
const stone = await add("milestones", { workspace_id: ws, project_id: web.id, name: "Design approved", due_on: day(12) });
await add("modules", { workspace_id: ws, project_id: web.id, name: "Checkout", status: "active", lead_id: kim.id });
const TITLES = ["Write the About page", "Draw the header", "Check links", "Build the contact form", "Pick photos", "Set up redirects", "Review page speed", "Write service pages", "Test on phones", "Plan the launch", "Update the sitemap", "Collect testimonials"];
const T = [];
for (const [i, title] of TITLES.entries()) {
  const p = [web, web, ads, inner][i % 4], s = p.s[(i * 2) % p.s.length];
  T.push(await add("tasks", { workspace_id: ws, project_id: p.id, title, state_id: s?.id, priority: ["none", "low", "medium", "high", "urgent"][i % 5], due_at: day(i - 4), estimate: (i % 5) + 1, assignees: [[ana, kim, lee][i % 3].id], ...(p === web ? { cycle_id: i % 2 ? cycle.id : null, milestone_id: i % 3 ? null : stone.id } : {}) }));
}
await add("tasks", { workspace_id: ws, company_id: C[1].id, title: "Send the monthly report", due_at: day(0) });
await add("task_comments", { workspace_id: ws, task_id: T[0].id, body: "The first draft is ready for a look." }, kim);
for (let i = 0; i < 8; i++) await add("time_entries", { workspace_id: ws, task_id: T[[0, 1, 4, 5][i % 4]].id, day: day(-i), minutes: 45 + i * 20, billable: i % 3 !== 0 });
await add("project_updates", { workspace_id: ws, project_id: web.id, health: "on_track", doc: { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "Design is on track. Content comes next week." }] }] } });
const goal = await add("goals", { workspace_id: ws, name: "Ten new retainers this quarter", due_on: day(60), lead_id: ana.id });
const release = await add("releases", { workspace_id: ws, name: "Spring launch", due_on: day(30) });
const team = await add("teams", { workspace_id: ws, name: "Design", lead_id: kim.id });
const page = await call("page_add", { p_ws: ws });
const dash = await add("dashboards", { workspace_id: ws, name: "Weekly overview" });
const form = (await api(ana, "GET", `forms?workspace_id=eq.${ws}&select=id&limit=1`)).data?.[0];
if (!form) await call("forms_setup", { p_ws: ws, p_forms: [] });

const co = (n) => `/clients/${C[n].id}`;
const pages = {
  home: "/", clients: "/clients", people: "/people", deals: "/deals", meetings: "/meetings", "meetings-types": "/meetings/types", "meetings-availability": "/meetings/availability",
  forms: "/forms", "forms-submissions": "/forms/submissions", "forms-templates": "/forms/templates",
  "client-activity": co(1), ...Object.fromEntries(["billing", "quotes", "contracts", "forms", "notes", "tasks", "proposals", "projects"].map((t) => [`client-${t}`, `${co(1)}/${t}`])), "client-lead": co(0),
  increases: "/clients/increases", "increases-new": "/clients/increases/new", moves: "/clients/moves", "moves-new": "/clients/moves/new",
  quotes: "/quotes", "quote-draft": `/quotes/${draft.id}`, "quote-seen": `/quotes/${seen.id}`, "quote-signed": `/quotes/${wait.id}`, proposals: "/proposals", "proposals-templates": "/proposals/templates", "proposals-new": "/proposals/new",
  contracts: "/contracts", "contracts-templates": "/contracts/templates", contract: `/contracts/${terms.id}`, "agreement-draft": `/contracts/sign/${nda.id}`, "agreement-sent": `/contracts/sign/${nda2.id}`,
  invoices: "/invoices", "invoices-scheduled": "/invoices/scheduled", invoice: `/invoices/${bill.id}`, "invoice-plan": `/invoices/${plan.id}`, "invoice-draft": `/invoices/${billDraft.id}`, payments: "/payments", "payments-variable": "/payments/variable",
  inbox: "/inbox", projects: "/projects", "projects-templates": "/projects/templates", "projects-import": "/projects/import", goals: "/projects/goals", goal: `/projects/goals/${goal.id}`, releases: "/projects/releases", release: `/projects/releases/${release.id}`, teams: "/projects/teams", team: `/projects/teams/${team.id}`, cycles: "/projects/cycles",
  project: `/projects/${web.id}`, ...Object.fromEntries(["overview", "cycles", "modules", "milestones", "pages", "requests", "time", "settings"].map((t) => [`project-${t}`, `/projects/${web.id}/${t}`])),
  tasks: "/tasks", "tasks-all": "/tasks/all", task: `/tasks/${T[0].id}`, wiki: "/wiki", "wiki-page": `/wiki/${page?.id ?? page}`,
  reports: "/reports", ...Object.fromEntries(["quotes", "forecast", "unpaid", "clients", "tasks", "time", "workload", "dashboards"].map((t) => [`reports-${t}`, `/reports/${t}`])), dashboard: `/reports/dashboards/${dash.id}`,
  ...Object.fromEntries(["", "brand", "signature", "payments", "services", "team", "projects", "fields", "chatgpt", "accounting", "integrations", "controls"].map((t) => [`settings-${t || "agency"}`, `/settings/${t}`])),
};
const out = { email: ana.email, ws, pages, open: { login: "/login", "quote-client": `/q/${seen.token}`, "sign-client": `/s/${nda2.token}`, "invoice-client": `/p/${bill.token}`, "bill-client": `/b/${(await api(admin, "GET", `billing?company_id=eq.${C[1].id}&select=token`)).data?.[0]?.token}` } };
writeFileSync(process.argv[2] ?? "demo.json", JSON.stringify(out, null, 1));
console.log(`${Object.keys(pages).length} screens`, bad.length ? `\n${bad.join("\n")}` : "");
