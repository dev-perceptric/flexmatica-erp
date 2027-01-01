// The pictures on the website's own pages (public/site/<page>.html). Run it after dev/site-pictures.mjs, which fills the sample agency:
// this finds that agency again, gives it what those pages show, and takes them.
// Run with: APP=http://localhost:3000 node --env-file=.env.local dev/site-pictures-pages.mjs <folder> [only these, with commas]
import { mkdirSync } from "node:fs";
import { createRequire } from "node:module";
import { TEMPLATES } from "../src/lib/forms/templates.ts";
const { chromium } = createRequire(import.meta.url)("playwright");
const { AUTH_URL, REST_URL, SUPABASE_PUBLISHABLE_KEY: KEY, SUPABASE_SECRET_KEY: SECRET } = process.env, APP = process.env.APP ?? "http://localhost:3000";
const dir = process.argv[2] ?? "pictures", only = (process.argv[3] ?? "").split(",").filter(Boolean);
mkdirSync(dir, { recursive: true });

const json = async (r) => { const t = await r.text(); if (!r.ok) throw new Error(`${r.url.replace(/\?.*/, "")}: ${t.slice(0, 300)}`); return t ? JSON.parse(t) : null; };
const ask = (token) => (method, path, body) => fetch(`${REST_URL}/${path}`, { method, headers: { "Content-Type": "application/json", apikey: token === SECRET ? SECRET : KEY, Authorization: `Bearer ${token}`, Prefer: "return=representation" }, body: body && JSON.stringify(body) }).then(json);
const root = ask(SECRET);
const { users } = await fetch(`${AUTH_URL}/admin/users?per_page=1000`, { headers: { Authorization: `Bearer ${SECRET}` } }).then(json);
const newest = (name) => users.filter((u) => u.email.startsWith(name)).sort((a, b) => b.created_at.localeCompare(a.created_at))[0];
const maya = newest("maya.torres@"), tail = maya.email.split("@")[1], who = Object.fromEntries(["maya.torres", "sam.okoye", "priya.nair"].map((n) => [n[0], users.find((u) => u.email === `${n}@${tail}`).id]));
const { access_token } = await fetch(`${AUTH_URL}/token?grant_type=password`, { method: "POST", headers: { "Content-Type": "application/json", apikey: KEY }, body: JSON.stringify({ email: maya.email, password: "long-enough-password" }) }).then(json);
const me = ask(access_token), rpc = (fn, d) => me("POST", `rpc/${fn}`, d);
const day = (n) => new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York" }).format(new Date(Date.now() + n * 864e5));

const [{ id: ws }] = await me("GET", "workspaces?select=id&limit=1");
const clients = Object.fromEntries((await me("GET", `companies?workspace_id=eq.${ws}&select=id,name,contacts(id)`)).map((c) => [c.name, { id: c.id, who: c.contacts[0]?.id }]));
const [web] = await me("GET", `projects?workspace_id=eq.${ws}&name=eq.Website%20relaunch&select=id`);
const tasks = await me("GET", `tasks?project_id=eq.${web.id}&select=id,title,state_id`), task = (title) => tasks.find((t) => t.title === title).id;
const states = Object.fromEntries((await me("GET", `project_states?project_id=eq.${web.id}&select=id,name`)).map((s) => [s.name, s.id]));
const text = (t) => ({ type: "text", text: t }), para = (t) => ({ type: "paragraph", content: [text(t)] }), head = (t) => ({ type: "heading", attrs: { level: 2 }, content: [text(t)] }), list = (...l) => ({ type: "bulletList", content: l.map((t) => ({ type: "listItem", content: [para(t)] })) });

// What the pages show, once.
const [had] = await me("GET", `quotes?workspace_id=eq.${ws}&title=eq.Monthly%20SEO&select=id,token`);
let pack = had;
if (!had) {
  // A run that stopped halfway starts over.
  for (const t of ["time_entries", "task_rules"]) await root("DELETE", `${t}?workspace_id=eq.${ws}`);
  for (const [t, d, minutes, who_] of [["Homepage design", -1, 145, "m"], ["Homepage design", -3, 90, "m"], ["Edit the homepage copy", 0, 70, "p"], ["Edit the homepage copy", -2, 55, "p"], ["Photo selection", -2, 40, "p"], ["Design the attorney profiles", 0, 120, "m"], ["Design the attorney profiles", -1, 75, "m"], ["Build the contact form", -1, 50, "s"], ["Agree on the page list", -4, 60, "m"], ["Move the domain", -4, 95, "s"]])
    await root("POST", "time_entries", { workspace_id: ws, project_id: web.id, task_id: task(t), user_id: who[who_], day: day(d), minutes, billable: t !== "Agree on the page list" });
  await rpc("update_record", { p_type: "project", p_id: web.id, p_key: "parts", p_value: ["time", "cycles", "milestones", "pages", "requests", "rules"] });
  for (const [name, trigger, conditions, actions, more] of [
    ["Hand finished work to Maya", "state", [{ field: "state", values: [states.Review] }], [{ do: "assign", people: [who.m] }, { do: "due", in: 2 }]],
    ["Flag urgent tasks", "created", [{ field: "priority", values: ["urgent"] }], [{ do: "labels", labels: ["Needs attention"] }]],
    ["Remind us before a due date", "due", [], [{ do: "comment", text: "{code} is due in two days." }], { days: 2 }],
  ]) await me("POST", "task_rules", { workspace_id: ws, project_id: web.id, name, trigger, conditions, actions, ...more });
  for (const t of ["Homepage design", "Photo selection", "Design the attorney profiles", "Edit the homepage copy", "Build the contact form", "Agree on the page list", "Move the domain"]) await rpc("update_record", { p_type: "task", p_id: task(t), p_key: "shared", p_value: true }).catch(() => root("PATCH", `tasks?id=eq.${task(t)}`, { shared: true }));
  await rpc("project_share_set", { p_project: web.id, d: { on: true, comments: true } });
  const line = (x) => ({ description: "", qty: 1, every: "month", optional: true, picked: false, ...x });
  [pack] = await me("POST", "quotes?select=id,token", { workspace_id: ws, company_id: clients["Northwind Dental"].id, contact_id: clients["Northwind Dental"].who, title: "Monthly SEO",
    packages: [["b", "Basic", "One location", false], ["s", "Standard", "Up to three locations", true], ["p", "Premium", "Content and links included", false]].map(([id, name, text, best]) => ({ id, name, text, best })),
    lines: [line({ id: "b1", package: "b", name: "Local SEO", price: 90000 }), line({ id: "s1", package: "s", name: "SEO retainer", price: 180000 }), line({ id: "p1", package: "p", name: "SEO retainer", price: 180000 }), line({ id: "p2", package: "p", name: "Content, 4 articles", price: 120000 }), line({ id: "k", name: "Site audit", price: 50000, every: "once", optional: false }), line({ id: "x", name: "Monthly call", price: 15000 })] });
  await rpc("quote_send", { p_id: pack.id });
  const sale = async (client, name, price, more = {}) => (await me("POST", "sales?select=id,token", { workspace_id: ws, company_id: clients[client].id, contact_id: clients[client].who, lines: [{ id: "a", name, description: "", qty: 1, price, every: "once", optional: false, picked: true }], ...more }))[0];
  const plan = await sale("Harbor Law Group", "Website relaunch", 960000, { plan: [{ id: "p1", name: "Start", when: "start", percent: 40 }, { id: "p2", name: "Design approved", when: "done", percent: 30 }, { id: "p3", name: "Launch", when: "done" }] });
  await rpc("sale_send", { p_id: plan.id });
  const late = await sale("Lakeside Vets", "Landing page", 240000); await rpc("sale_send", { p_id: late.id }); await root("PATCH", `invoices?sale_id=eq.${late.id}`, { due_on: day(-4) });
  const [pipe] = await me("GET", `pipelines?workspace_id=eq.${ws}&select=id&limit=1`), stages = await me("GET", `pipeline_stages?pipeline_id=eq.${pipe.id}&select=key&order=position`);
  for (const [i, [name, client, monthly, at]] of [["Fern Accounting, website care", "Fern Accounting", 900, 0], ["Maple Street, local SEO", "Maple Street Bakery", 600, 0], ["Riverside, second location", "Riverside Physio", 1500, 1], ["Oak & Iron, paid search", "Oak & Iron Furniture", 1800, 1], ["Summit Plumbing, content", "Summit Plumbing", 1200, 2]].entries())
    await me("POST", "deals", { workspace_id: ws, company_id: clients[client].id, contact_id: clients[client].who, name, monthly, pipeline_id: pipe.id, stage: stages[at].key, close_date: day(6 + i * 4) });
  await rpc("forms_setup", { p_ws: ws, p_forms: TEMPLATES.filter((t) => ["lead", "questionnaire"].includes(t.id)).map((t) => ({ key: `fieldnote-${t.id}-${Date.now().toString(36)}`, name: t.name, kind: t.kind, draft: t.form() })) });
  const page = async (title, kids, more = {}) => { const id = await rpc("page_add", { p_ws: ws, ...more }); await rpc("page_set", { p_page: id, d: { title } }); await rpc("page_write", { p_page: id, p_epoch: 1, p_version: 0, p_steps: [{ stepType: "replace", from: 0, to: 0 }], p_doc: { type: "doc", content: kids }, p_client: "pictures" }); return id; };
  for (const title of ["Monthly report checklist", "How we name files"]) await page(title, [para("Keep this page short, so people read it.")]);
  await page("How we start a new client", [para("Follow these steps in the first week, so every client gets the same good start."), head("Before the first call"), list("Read the signed quote and the client's questionnaire", "Check that we have access to the website", "Write down three questions about their goals"), head("After the call"), list("Send a short summary the same day", "Turn each promise into a task with an owner")]);
}
// A year of clients, so the revenue report has something to tell: they start one after the other, and two agree to a higher price.
const START = { "Harbor Law Group": [-340, 280000, -120], "Blue Peak Roofing": [-300, 200000, -60], "Cedar Yoga Studio": [-262, 95000], "Lakeside Vets": [-230, 145000], "Summit Plumbing": [-190, 120000], "Maple Street Bakery": [-150, 85000], "Riverside Physio": [-112, 165000], "Oak & Iron Furniture": [-84, 210000], "Brightside Pediatrics": [-50, 275000], "Fern Accounting": [-20, 150000] }, FULL = { "Harbor Law Group": 320000, "Blue Peak Roofing": 240000 };
if (!(await root("GET", `revenue_days?workspace_id=eq.${ws}&day=lt.${day(-10)}&select=day&limit=1`)).length)
  for (const [name, [from, cents, raised]] of Object.entries(START)) for (const [at, monthly] of [[from, cents], ...(raised ? [[raised, FULL[name]]] : [])]) await root("POST", "revenue_days", { company_id: clients[name].id, workspace_id: ws, day: day(at), status: "active", monthly, currency: "USD" });
for (const c of await root("GET", `contacts?workspace_id=eq.${ws}&email=like.*-*@example.test&select=id,name,companies(name)`)) await root("PATCH", `contacts?id=eq.${c.id}`, { email: `${c.name.split(" ")[0].toLowerCase()}@${c.companies.name.toLowerCase().replace(/[^a-z]/g, "")}.example` });
if (!(await me("GET", `contracts?workspace_id=eq.${ws}&select=id&limit=1`)).length) await me("POST", "contracts", { workspace_id: ws, name: "Service agreement", body: "## Services\n{{agency}} provides {{client}} with the services listed in quote {{number}}.\n\n## Fees and payment\nThe monthly fee is {{monthly}}.\n- Due on the same day of each month\n- Paid by card or bank account, automatically\n\n## Confidentiality\nBoth parties keep each other's information private, during the work and after it ends." });
const [contract] = await me("GET", `contracts?workspace_id=eq.${ws}&select=id&limit=1`);
const [booking] = await me("GET", `meeting_types?owner_id=eq.${maya.id}&select=*&limit=1`), [lead] = await me("GET", `forms?workspace_id=eq.${ws}&kind=eq.lead&select=*&limit=1`);
const [plan] = await me("GET", `sales?workspace_id=eq.${ws}&company_id=eq.${clients["Harbor Law Group"].id}&select=id,token&order=created_at.desc&limit=1`);
const [guide] = await me("GET", `pages?workspace_id=eq.${ws}&title=eq.How%20we%20start%20a%20new%20client&select=id&limit=1`);
const [share] = await root("GET", `project_shares?project_id=eq.${web.id}&select=token`).catch(() => [{}]);

const browser = await chromium.launch(), bad = [];
const open = async (viewport) => { const p = await (await browser.newContext({ viewport, deviceScaleFactor: 2, timezoneId: "America/New_York" })).newPage(); p.on("pageerror", (e) => bad.push(e.message)); return p; };
const settle = async (p) => { await p.locator("h1, h2, form").first().waitFor({ timeout: 15e3 }); await p.waitForFunction(() => !document.querySelector('[aria-label="Loading"]'), null, { timeout: 8000 }).catch(() => bad.push(`${p.url()}: still loading`)); await p.waitForTimeout(900); };
const team = await open({ width: 1360, height: 720 });
await team.goto(`${APP}/login`);
await team.getByLabel("Email", { exact: true }).fill(maya.email);
await team.getByLabel("Password").fill("long-enough-password");
await team.keyboard.press("Enter");
await team.getByRole("link", { name: "Clients" }).first().waitFor();
const storageState = await team.context().storageState();
const inside = { quote: `/quotes/${pack.id}`, invoice: `/invoices/${plan.id}`, invoices: "/invoices", scheduled: "/invoices/scheduled", deals: "/deals", client: `/clients/${clients["Harbor Law Group"].id}`, forms: `/forms/${lead?.id}`, meetings: "/meetings", hours: "/meetings/availability",
  time: `/projects/${web.id}/time`, timereport: "/reports/time", rules: `/projects/${web.id}`, revenue: "/reports", forecast: "/reports/forecast", quotes: "/reports/quotes", unpaid: "/reports/unpaid", wiki: `/wiki/${guide?.id}`, calendar: `/projects/${web.id}`, import: "/projects/import", moves: "/clients/moves/new", increases: "/clients/increases/new", ai: "/settings/chatgpt", contract: `/contracts/${contract.id}` };
const outside = { packages: `/q/${pack.token}`, portal: `/c/${share?.token}`, book: `/book/${booking.slug}`, lead: `/f/${lead?.key}`, bill: `/p/${plan.token}` };
const jobs = [...Object.entries(inside).map((x) => ["in", ...x]), ...Object.entries(outside).map((x) => ["out", ...x]), ...Object.entries(outside).map(([n, a]) => ["phone", `m-${n}`, a])].filter(([, n]) => !only.length || only.includes(n));
await Promise.all(Array.from({ length: 4 }, async () => {
  for (let j = jobs.shift(); j; j = jobs.shift()) {
    const [kind, name, path] = j, p = await (await browser.newContext({ viewport: kind === "phone" ? { width: 390, height: 800 } : { width: 1360, height: 720 }, deviceScaleFactor: 2, timezoneId: "America/New_York", ...(kind === "in" ? { storageState } : {}) })).newPage();
    try { await p.goto(APP + path, { timeout: 40e3 }); await settle(p); if (name === "calendar") { await p.getByRole("button", { name: "Calendar", exact: true }).first().click(); await p.mouse.move(700, 712); await p.waitForTimeout(700); } 
      if (name === "increases") { await p.getByLabel("Percentage").fill("5"); await p.keyboard.press("Tab"); await p.waitForTimeout(700); }
      if (name === "rules") { await p.getByRole("button", { name: "More actions", exact: true }).first().click(); await p.getByRole("menuitem", { name: "Project settings", exact: true }).click(); await p.getByRole("button", { name: "Add automation", exact: true }).scrollIntoViewIfNeeded(); await p.waitForTimeout(600); }
      await p.screenshot({ path: `${dir}/${name}.png` }); }
    catch (e) { bad.push(`${name} ${path}: ${e.message.split("\n")[0]}`); }
    await p.close();
  }
}));
await browser.close();
console.log(bad.length ? bad.join("\n") : "Pictures taken.");
