// Takes the app's pictures on the website again, from a sample agency it fills first. Needs what npm run test:pay needs, on the
// local database. Run with: node --env-file=.env.local dev/site-pictures.mjs <folder>, then turn the PNGs into public/site/*.webp.
import { execFileSync } from "node:child_process";
import { mkdirSync } from "node:fs";
import { createRequire } from "node:module";
import { admin, ana, api, APP, client, connect, fake, line, paid, person, rpc, ws } from "../tests/live/kit.mjs";
const { chromium } = createRequire(import.meta.url)("playwright");
const dir = process.argv[2] ?? "pictures";
mkdirSync(dir, { recursive: true });

const good = (r, what) => { if (!r.ok) throw new Error(`${what}: ${JSON.stringify(r.data)?.slice(0, 200)}`); return r.data; };
const add = async (table, body, who = ana) => good(await api(who, "POST", `${table}?select=${table === "quotes" ? "id,token" : "id"}`, body), table)?.[0] ?? {};
const set = async (path, body) => good(await api(admin, "PATCH", path, body), path);
const call = async (fn, body, who = ana) => good(await rpc(who, fn, body), fn);
const day = (n) => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10);

// Three people with names worth showing. The names come from their addresses.
const sam = await person("sam"), priya = await person("priya");
for (const who of [sam, priya]) await call("invite_accept", { p_token: await call("invite_create", { p_ws: ws, p_email: who.email, p_role: "member" }) }, who);
const mark = Date.now().toString(36);
const mail = { [ana.id]: `maya.torres@${mark}.test`, [sam.id]: `sam.okoye@${mark}.test`, [priya.id]: `priya.nair@${mark}.test` };
execFileSync("docker", ["compose", "-f", "dev/compose.yml", "exec", "-T", "db", "psql", "-qX", "-U", "postgres", "-d", "flexmatica"], { input: Object.entries(mail).map(([id, m]) => `update auth.users set email='${m}' where id='${id}'; update auth.identities set identity_data=jsonb_set(identity_data,'{email}','"${m}"') where user_id='${id}';`).join("\n") });

await connect({ pay_bank: false, name: "Fieldnote" });
await fake({ saved: null, hold: false, broken: false });
const LIST = [["Northwind Dental", "Dana Reyes"], ["Harbor Law Group", "Miles Okafor", 3200], ["Cedar Yoga Studio", "June Park", 950], ["Blue Peak Roofing", "Tom Becker", 2400], ["Lakeside Vets", "Ella Sorensen", 1450], ["Summit Plumbing", "Luis Ortega", 1200], ["Maple Street Bakery", "Nina Weiss", 850], ["Riverside Physio", "Theo Grant", 1650], ["Oak & Iron Furniture", "Cora Whitlock", 2100], ["Brightside Pediatrics", "Omar Haddad", 2750], ["Fern Accounting", "Iris Lindqvist", 1500], ["Granite Fitness", "Ravi Shah"]];
const SERVICE = ["SEO retainer", "Google Ads management", "Content retainer", "Local SEO"];
const C = [];
for (const [i, [name, who, fee]] of LIST.entries()) {
  const c = await client();
  await set(`companies?id=eq.${c.id}`, { name });
  await set(`contacts?id=eq.${c.who}`, { name: who });
  C.push({ ...c, name });
  if (!fee) continue;
  const lines = [line({ name: SERVICE[i % 4], price: fee * 100 }), ...(i % 4 ? [] : [line({ id: "b", name: "Site audit", price: 50000, every: "once" })])];
  await paid(c, { title: SERVICE[i % 4], lines });
  await set(`billing?company_id=eq.${c.id}`, { next_on: day(2 + i * 2) });
}
const quote = async (c, title, price, sent, viewed) => {
  const q = await add("quotes", { workspace_id: ws, company_id: c.id, contact_id: c.who, title, lines: [line({ name: title, price })] });
  await call("quote_send", { p_id: q.id });
  if (viewed) await rpc(null, "quote_seen", { p_token: q.token });
  await set(`quotes?id=eq.${q.id}`, { sent_at: `${day(-sent)}T14:00:00Z`, ...(viewed ? { viewed_at: `${day(-viewed)}T15:00:00Z` } : {}) });
};
await quote(C[11], "Local SEO", 110000, 6, 4);
await quote(C[0], "SEO retainer", 180000, 5);

await call("meetings_setup", { p_ws: ws });
const [type] = (await api(ana, "GET", `meeting_types?owner_id=eq.${ana.id}&select=*&limit=1`)).data;
// The next full hour, or 10 in the morning when it's still night in New York.
const hour = Number(new Intl.DateTimeFormat("en-GB", { timeZone: "America/New_York", hour: "2-digit" }).format(new Date()));
const soon = (more) => new Date(Math.ceil(Date.now() / 36e5) * 36e5 + Math.max(0, 9 - hour) * 36e5 + more * 6e4).toISOString();
const today = new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York" }).format(new Date());
await add("meetings", { workspace_id: ws, type_id: type.id, host_id: ana.id, company_id: C[8].id, contact_id: C[8].who, title: "Monthly review", minutes: 30, place: "video", place_at: "https://meet.example.test/abc", name: "Cora Whitlock", email: "guest@example.test", timezone: "America/New_York", start_at: soon(0), end_at: soon(30), free_at: soon(30) }, admin);

// Work.
const project = async (p_name, p_company) => { const id = await call("project_create", { p_ws: ws, p_name, p_company }); return { id, s: (await api(ana, "GET", `project_states?project_id=eq.${id}&select=id,name&order=position`)).data }; };
const web = await project("Website relaunch", C[1].id), seo = await project("Local search launch", C[7].id);
await call("update_record", { p_type: "project", p_id: web.id, p_key: "parts", p_value: ["time", "cycles", "milestones", "pages", "requests"] });
await add("milestones", { workspace_id: ws, project_id: web.id, name: "Design approved", due_on: day(9) });
const people = { m: ana.id, s: sam.id, p: priya.id };
const task = (p, title, column, who, priority, from, to, estimate = 3) => add("tasks", { workspace_id: ws, project_id: p.id, title, state_id: p.s.find((x) => x.name === column).id, priority, start_on: day(from), due_at: day(to), estimate, assignees: [...who].map((k) => people[k]) });
const T = [];
for (const t of [
  ["Collect client testimonials", "Backlog", "p", "low", 12, 16], ["Write the launch email", "Backlog", "m", "medium", 14, 18], ["Set up page redirects", "Backlog", "s", "none", 17, 20],
  ["Build the contact form", "To do", "s", "high", 5, 8], ["Write the services pages", "To do", "p", "medium", 6, 12], ["Test on phones and tablets", "To do", "s", "medium", 13, 16],
  ["Design the attorney profiles", "In progress", "m", "high", 0, 5], ["Edit the homepage copy", "In progress", "p", "medium", 1, 4],
  ["Homepage design", "Review", "m", "urgent", -4, 2], ["Photo selection", "Review", "p", "low", -2, 3],
]) T.push(await task(web, ...t));
for (const t of [["Agree on the page list", "Done", "m", "medium", -10, -6], ["Move the domain", "Done", "s", "high", -7, -4]]) await task(web, ...t);
for (const t of [["Claim the map listing", "In progress", "s", "high", 0, 3], ["Write three location pages", "To do", "p", "medium", 4, 11], ["Check directory listings", "To do", "s", "low", 6, 13], ["Plan the review requests", "Backlog", "m", "medium", 9, 17]]) await task(seo, ...t);
await add("tasks", { workspace_id: ws, company_id: C[3].id, title: "Send the monthly report", due_at: today, assignees: [ana.id] });

for (const [title, name] of [["Add a page about our new office", "Miles Okafor"], ["Swap the photo at the top of the homepage", "Miles Okafor"], ["Can we show opening hours in the footer?", "Rosa Delgado"], ["Add two new attorneys to the team page", "Rosa Delgado"]]) await call("request_add", { p_project: web.id, d: { title, name, email: `${name.split(" ")[0].toLowerCase()}@harborlaw.test` } });

const asked = (await api(ana, "GET", `requests?project_id=eq.${web.id}&select=id&order=created_at.desc`)).data;
for (const [i, r] of asked.entries()) await set(`requests?id=eq.${r.id}`, { source: "page", created_at: new Date(Date.now() - (2 + i * 21) * 36e5).toISOString() });

// The pictures. Everything twice as sharp as it's shown.
const browser = await chromium.launch(), bad = [];
const context = await browser.newContext({ viewport: { width: 1240, height: 775 }, deviceScaleFactor: 2, timezoneId: "America/New_York" });
const page = await context.newPage();
page.on("pageerror", (e) => bad.push(e.message));
await page.goto(`${APP}/login`);
await page.getByLabel("Email", { exact: true }).fill(mail[ana.id]);
await page.getByLabel("Password").fill("long-enough-password");
await page.keyboard.press("Enter");
await page.getByRole("link", { name: "Clients" }).first().waitFor();
const go = async (path, width = 1240, height = 775) => {
  await page.setViewportSize({ width, height });
  await page.goto(APP + path);
  await page.locator("h1, h2").first().waitFor();
  await page.waitForFunction(() => !document.querySelector('[aria-label="Loading"]'), null, { timeout: 8000 }).catch(() => bad.push(`${path}: still loading`));
  await page.waitForTimeout(700);
};
const shot = (name, clip) => page.screenshot({ path: `${dir}/${name}.png`, ...(clip ? { clip } : {}) });
await go("/", 1240, 808); await shot("home");
await go(`/projects/${web.id}`, 1360, 720); await shot("board");
await page.getByRole("button", { name: "Timeline", exact: true }).first().click();
await page.mouse.move(700, 712);
await page.waitForTimeout(900); await shot("timeline");
await go("/reports/workload", 1360, 720); await shot("workload");
await go(`/projects/${web.id}/requests`, 1360, 720); await shot("requests");
const crop = { x: 215, y: 0, width: 550, height: 416 };
await go("/clients"); await shot("clients", crop);
await go("/proposals/templates"); await shot("templates", crop);
await go("/payments"); await shot("payments", crop);
await browser.close();
console.log(bad.length ? bad.join("\n") : "Pictures taken.");
