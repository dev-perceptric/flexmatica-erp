// Walks AI proposals in a real browser: templates by looks, a new proposal for a client, the three questions, the slides as
// they write themselves, a change, undo, a stop, folders, and the same on a phone. Needs npm run db:reset, npm run ai and the
// app. Run with: node --env-file=.env.local dev/walk-studio.mjs <folder for the pictures>
import { createRequire } from "node:module";
import assert from "node:assert/strict";
import { ana, api, get, rpc, ws } from "../tests/live/kit.mjs";
const { chromium } = createRequire("/")("playwright");
const out = process.argv[2] ?? ".";
const base = process.env.APP ?? "http://localhost:3000";

const c = (await rpc(ana, "record_new", { p_ws: ws, p_type: "company", p_values: { name: "Northwind Dental" } })).data.id;
await rpc(ana, "record_new", { p_ws: ws, p_type: "person", p_values: { name: "Dana Reyes", email: "dana@northwind.example", company_id: c } });
await api(ana, "POST", "notes", { workspace_id: ws, company_id: c, body: "Three locations share one page. Implants have the best margins." });
await api(ana, "POST", "services", [["SEO retainer", 180000, "month"], ["Content", 90000, "month"], ["Site audit", 50000, "once"]].map(([name, price, every]) => ({ workspace_id: ws, name, description: "", price, every })));
await api(ana, "PATCH", `workspaces?id=eq.${ws}`, { setup: null, brand: { colors: { primary: "#1f5c4a", accent: "#e8b84a" }, fonts: { heading: "Inter", body: "Inter" }, radius: 10, style: process.env.STYLE ?? "modern", about: "Agency A helps dental groups get found." } });

const browser = await chromium.launch();
const problems = [];
async function open(options) {
  const page = await (await browser.newContext(options)).newPage();
  page.setDefaultTimeout(15_000);
  page.on("pageerror", (e) => problems.push(`page: ${e.message}`));
  page.on("console", (m) => m.type() === "error" && !/favicon/.test(m.location().url) && problems.push(`console: ${m.text()}`));
  page.on("response", (r) => r.status() >= 400 && !/favicon/.test(r.url()) && problems.push(`${r.status()} ${r.url().slice(0, 160)}`));
  await page.goto(`${base}/login`);
  await page.getByLabel("Email", { exact: true }).fill(ana.email);
  await page.getByLabel("Password").fill("long-enough-password");
  await page.getByRole("button", { name: "Sign in" }).click();
  await page.waitForURL((u) => !u.pathname.startsWith("/login"));
  return page;
}
const shot = async (p, name, wait = 450) => { await p.waitForTimeout(wait); await p.screenshot({ path: `${out}/${name}.png` }); };
const fits = async (p, where) => {
  const wide = await p.evaluate(() => [...document.querySelectorAll("body *")].filter((e) => { const r = e.getBoundingClientRect(); return r.width && r.right > innerWidth + 1 && !e.closest("[aria-hidden], table"); }).slice(0, 3).map((e) => e.outerHTML.slice(0, 160)));
  assert.deepEqual(wide, [], `${where} runs off the side`);
};
const page = await open({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 });
const button = (name, p = page) => p.getByRole("button", { name, exact: true });
const finished = (p = page) => button("Stop", p).waitFor({ state: "detached", timeout: 40_000 });
process.on("uncaughtException", async (e) => { console.error(e.message); await page.screenshot({ path: `${out}/studio-broken.png` }).catch(() => {}); console.error(problems); process.exit(1); });

// Templates by looks, and a starter on its own.
await page.goto(`${base}/proposals/templates`);
await page.getByText("Audit findings").first().waitFor();
await fits(page, "templates");
await shot(page, "studio-templates", 900);
await page.getByText("Renewal proposal").first().click();
await shot(page, "studio-template-look");
await button("Add to templates").click();
await page.waitForURL(/proposals\/[0-9a-f-]{36}$/);
await page.getByLabel("AI instructions").fill("Thank the client first.");
await page.getByText("Saved", { exact: true }).waitFor();
await shot(page, "studio-template-edit");

// A folder and a new proposal in it.
await page.goto(`${base}/proposals`);
await button("Folder: All folders").click();
await page.getByRole("menuitem", { name: "New folder" }).click();
await page.getByRole("dialog").getByRole("textbox").fill("Dental groups");
await page.getByRole("dialog").getByRole("button", { name: "Create" }).click();
await page.waitForURL(/folder=/);
await button("Folder: Dental groups").waitFor();
await page.getByRole("button", { name: /^Add (quote|proposal|contract|template)$/ }).waitFor();
await shot(page, "studio-folder-empty");
await button("New proposal").click();
await page.waitForURL(/proposals\/new/);
await page.getByPlaceholder("Client name").fill("North");
await page.getByText("Northwind Dental").first().click();
await page.getByRole("radio", { name: /SEO proposal/ }).click();
await fits(page, "new proposal");
await shot(page, "studio-new", 900);
await button("Create with AI").click();
await page.waitForURL(/proposals\/build\//);

// The questions.
await page.getByLabel("Client goals").fill("More implant patients at all three locations.");
await shot(page, "studio-question");
await button("Next").click();
await page.getByLabel("Call notes").fill("Dana said: people never find the practice nearest to them. Budget agreed in principle.");
await button("Next").click();
await page.getByText("SEO retainer").click();
await page.getByText("Site audit").click();
await shot(page, "studio-services");
await button("Create").click();

// Watching it.
await page.getByRole("status").getByText("1 note").waitFor();
await shot(page, "studio-thinking", 250);
await page.locator("[data-writing]").first().waitFor();
await page.getByText(/Slide [3-9] of/).first().waitFor();
await shot(page, "studio-writing", 200);
await fits(page, "writing");
await finished();
await page.getByText("Missing details").waitFor();
await shot(page, "studio-done", 700);
const id = page.url().match(/build\/([0-9a-f-]{36})/)[1];
let q = (await get(`quotes?id=eq.${id}&select=title,proposal,lines,folder_id`))[0];
assert.equal(q.title, "SEO retainer for Northwind Dental");
assert.deepEqual(q.lines.map((l) => l.name), ["SEO retainer", "Site audit"]);
assert.ok(q.folder_id);
assert.match(q.proposal[0].heading, /Northwind Dental/);

// A change, and back.
const was = q.proposal;
await page.getByLabel("Change request").fill("Shorter overview");
await page.keyboard.press("Enter");
await button("Stop").waitFor();
await finished();
await page.getByText("The overview is shorter.").waitFor();
await shot(page, "studio-change", 700);
await button("Undo").click();
await page.getByText("Undone").waitFor();
assert.deepEqual((await get(`quotes?id=eq.${id}&select=proposal`))[0].proposal, was);

// A stop halfway.
await page.getByLabel("Change request").fill("test-slow please");
await button("Send").click();
await button("Stop").click();
await page.getByText("Stopped", { exact: true }).waitFor();
assert.deepEqual((await get(`quotes?id=eq.${id}&select=proposal`))[0].proposal, was);

// Closing the page while it writes: it's there after a reload.
await page.getByLabel("Change request").fill("Timeline");
await button("Send").click();
await button("Stop").waitFor();
await page.reload();
await page.getByText("The overview is shorter.").last().waitFor({ timeout: 25_000 });
await shot(page, "studio-back", 700);

await button("Open proposal").click();
await page.waitForURL(/quotes\//);
await button("AI assistant").waitFor();
await shot(page, "studio-editor");

// Where it's kept: in the folder, in the list, on the client.
await page.goto(`${base}/proposals`);
await page.getByText("SEO retainer for Northwind Dental").waitFor();
await fits(page, "proposals");
await shot(page, "studio-projects", 700);
await button("Folder: All folders").click();
await page.getByRole("menuitemradio", { name: /Dental groups\s*1/ }).waitFor();
await shot(page, "studio-folder-menu");
await page.getByRole("menuitemradio", { name: /Dental groups/ }).click();
await button("Folder: Dental groups").waitFor();
await page.getByText("SEO retainer for Northwind Dental").waitFor();
await shot(page, "studio-folder");
await page.goto(`${base}/clients/${c}/proposals`);
await page.getByText("SEO retainer for Northwind Dental").waitFor();
await shot(page, "studio-client", 700);

// On a phone.
const phone = await open({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
for (const [path, name] of [["/proposals", "studio-phone-projects"], ["/proposals/templates", "studio-phone-templates"]]) {
  await phone.goto(`${base}${path}`);
  await phone.getByText(name.endsWith("projects") ? "Dental groups" : "Audit findings").first().waitFor();
  await fits(phone, name);
  await shot(phone, name, 900);
}
await phone.goto(`${base}/proposals/new?client=${c}&template=audit`);
await button("Create with AI", phone).click();
await phone.waitForURL(/proposals\/build\//);
await phone.getByLabel("Client goals").waitFor();
await fits(phone, "phone question");
await shot(phone, "studio-phone-question");
await button("Skip all", phone).click();
await phone.locator("[data-writing]").first().waitFor();
await shot(phone, "studio-phone-writing", 900);
await fits(phone, "phone writing");
await phone.getByText(/Slide \d+ of/).first().waitFor({ state: "detached", timeout: 40_000 });
await phone.getByRole("radio", { name: "Assistant" }).or(button("Assistant", phone)).first().click();
await phone.getByText("Missing details").waitFor();
await fits(phone, "phone done");
await shot(phone, "studio-phone-done");

await browser.close();
assert.deepEqual(problems, []);
console.log("AI proposals: all good");
