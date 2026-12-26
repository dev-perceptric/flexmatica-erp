// Walks forms in a real browser: the tables, building one with a condition and a page rule, preview, publishing, a visitor on
// a phone, the embed and popup on another website, a client's questionnaire with a file, and what the agency sees after.
// Run with: node --env-file=.env.local dev/walk-forms.mjs <folder for screenshots>
import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import { createServer } from "node:http";
import { createRequire } from "node:module";
import { admin, ana, api, APP, client, ws } from "../tests/live/kit.mjs";

const { chromium, devices } = createRequire(import.meta.url)("playwright");
const out = process.argv[2] ?? "walk";
mkdirSync(out, { recursive: true });
const browser = await chromium.launch();
const errors = [];
const watch = async (context) => {
  const p = await context.newPage();
  p.setDefaultTimeout(8000);
  p.on("pageerror", (e) => errors.push(e.message));
  p.on("console", (m) => m.type() === "error" && !/favicon/.test(m.location().url) && errors.push(`${m.text()} ${m.location().url}`));
  return p;
};
const page = await watch(await browser.newContext({ viewport: { width: 1360, height: 880 }, permissions: ["clipboard-read", "clipboard-write"] }));
const net = `2001:db8:${Math.floor(Math.random() * 65536).toString(16)}:${Math.floor(Math.random() * 65536).toString(16)}::`;
let ip = 0;
const guest = async (more = {}) => watch(await browser.newContext({ viewport: { width: 1280, height: 860 }, extraHTTPHeaders: { "X-Forwarded-For": `${net}${++ip}` }, ...more }));
const shot = async (p, name) => { await p.waitForTimeout(450); await p.screenshot({ path: `${out}/f-${name}.png` }); };
const fits = async (p, what) => assert.deepEqual(await p.evaluate(() => (document.documentElement.scrollWidth > innerWidth + 1 ? [document.documentElement.scrollWidth, innerWidth] : [])), [], `${what} is wider than the screen`);
const clip = () => page.evaluate(() => navigator.clipboard.readText());
const button = (p, name) => p.getByRole("button", { name, exact: true });
const saved = () => page.getByText("Saved", { exact: true }).waitFor();
// Someone else's website, on another origin.
const site = createServer((q, r) => { r.setHeader("Content-Type", "text/html"); r.end(q.url === "/favicon.ico" ? "" : site.html); });
await new Promise((ok) => site.listen(0, "127.0.0.1", ok));
const SITE = `http://localhost:${site.address().port}`;
let failed = null;
try {
  await api(admin, "PATCH", `workspaces?id=eq.${ws}`, { name: "Bright Search Agency" });
  await page.goto(`${APP}/login`);
  await page.getByLabel("Email", { exact: true }).fill(ana.email);
  await page.getByLabel("Password").fill("long-enough-password");
  await page.keyboard.press("Enter");
  await page.waitForURL(APP + "/**");
  await page.getByRole("link", { name: "Forms", exact: true }).first().click();

  // The starters are there without doing anything.
  await page.getByRole("link", { name: "Client questionnaire" }).or(page.getByText("Client questionnaire")).first().waitFor();
  await shot(page, "1-forms");
  await page.goto(`${APP}/forms/templates`);
  await page.getByText("Website audit request").or(page.getByText("audit", { exact: false })).first().waitFor();
  await shot(page, "2-templates");
  await page.goto(`${APP}/forms/submissions`);
  await page.getByText("No submissions yet").waitFor();

  // A lead form gets a second page, a condition and a rule.
  await page.goto(`${APP}/forms`);
  await page.getByText("Lead form", { exact: true }).first().click();
  await page.getByRole("tab", { name: "Build" }).or(button(page, "Preview")).first().waitFor();
  await shot(page, "3-build");
  await button(page, "Edit Monthly budget").click();
  await page.getByRole("complementary", { name: "Editor" }).getByLabel("Choice 1", { exact: true }).waitFor();
  await shot(page, "4-question");
  await button(page, "Back").click();
  await button(page, "Add question").first().click();
  await page.getByRole("menu", { name: "Question types" }).waitFor();
  await shot(page, "5-types");
  await page.getByRole("menuitem", { name: "Long answer" }).or(page.getByRole("menuitem", { name: "Long text" })).click();
  const side = page.getByRole("complementary", { name: "Editor" });
  await side.getByLabel("Question", { exact: true }).fill("Biggest SEO challenge");
  await button(side, "Add condition").click();
  await side.getByRole("group", { name: "Condition choices" }).getByRole("button").first().click();
  await page.getByText(/^Shown if/).waitFor();
  await shot(page, "6-condition");
  await saved();
  await button(page, "Undo").click();
  assert.equal(await page.getByText(/^Shown if Monthly budget is \S/).count(), 0);
  await button(page, "Redo").click();
  await page.getByText(/^Shown if/).waitFor();
  await button(page, "Add page").first().click();
  await button(side, "Add question").last().click();
  await page.getByRole("menuitem", { name: "Date", exact: true }).click();
  await button(page, "Publish").click();
  const need = page.getByRole("dialog", { name: "Required before publishing" });
  await need.waitFor();
  await shot(page, "7-required");
  await need.getByRole("button").filter({ hasText: /Question/ }).first().click();
  await side.getByLabel("Question", { exact: true }).fill("Preferred start date");
  await button(page, "Thank-you page").first().click();
  await side.getByRole("radio", { name: "Booking" }).or(button(side, "Booking")).first().click();
  await shot(page, "8-thanks");
  await button(side, "Back").click();
  await side.getByText("Design", { exact: true }).click();
  await side.getByRole("radio", { name: "Editorial" }).click();
  await shot(page, "9-design");

  // Rules, and the way they lead.
  await page.getByText("Logic", { exact: true }).click();
  await button(page, "Add rule").click();
  await page.getByRole("group", { name: "Condition choices" }).getByRole("button").first().click();
  await button(page, "Start test").click();
  await shot(page, "10-logic");
  await button(page, "Preview").click();
  await page.getByRole("dialog", { name: "Preview" }).getByText("Project inquiry").waitFor();
  await shot(page, "11-preview");
  await page.keyboard.press("Escape");
  await button(page, "Publish").click();
  await page.getByText("Published", { exact: true }).first().waitFor();
  await page.getByText("Share", { exact: true }).click();
  await page.getByRole("img", { name: "QR code" }).waitFor();
  await shot(page, "12-share");
  await page.getByRole("region", { name: "Website embed" }).or(page.locator("section").filter({ hasText: "Website embed" })).getByRole("button", { name: "Copy code" }).first().click();
  const embed = await clip();
  assert.match(embed, /data-flexmatica-form="[\w-]+"/);
  const key = embed.match(/form="([\w-]+)"/)[1];
  await page.getByText("Settings", { exact: true }).last().click();
  await page.getByText("Availability", { exact: true }).waitFor();
  await shot(page, "13-settings");

  // Another website, with the form inside and a button that opens it.
  site.html = `<!doctype html><meta name=viewport content="width=device-width"><title>Harbor</title><body style="font-family:sans-serif;margin:40px"><h1>Contact</h1>${embed}<p><button data-flexmatica-popup="${key}">Contact us</button></p>`;
  const v = await guest();
  await v.goto(`${SITE}/contact?utm_source=google&utm_campaign=spring`);
  const inside = v.frameLocator("iframe").first();
  await inside.getByLabel("Full name").waitFor();
  await v.waitForTimeout(700);
  const size = await v.locator("iframe").first().evaluate((f) => [f.getBoundingClientRect().height, f.contentWindow !== null]);
  assert.ok(size[0] > 400, `the frame grew to fit: ${size[0]}`);
  await shot(v, "14-embed");
  await v.getByRole("button", { name: "Contact us" }).click();
  await v.waitForTimeout(800);
  await shot(v, "15-popup");
  await v.keyboard.press("Escape");
  await inside.getByLabel("Full name").fill("Maya Lin");
  await inside.getByLabel("Work email").fill("maya@harborboats.test");
  await inside.getByLabel("Company").fill("Harbor Boats");
  await inside.getByLabel("Website").fill("harborboats.test");
  await inside.getByText("SEO", { exact: true }).first().click();
  await inside.getByLabel("Monthly budget").click();
  await inside.getByRole("option", { name: "Over $10,000" }).click();
  await v.waitForTimeout(2500);
  const next = inside.locator(".f-go");
  await next.click();
  await v.waitForTimeout(600);
  if (await inside.getByText("Preferred start date").count()) await next.click();
  await inside.getByText(/Thank/).first().waitFor();
  await v.waitForTimeout(900);
  await shot(v, "16-booking");

  // The same link on a phone.
  const ph = await guest({ ...devices["iPhone 13"], defaultBrowserType: undefined });
  await ph.goto(`${APP}/f/${key}`);
  await ph.getByLabel("Full name").waitFor();
  await fits(ph, "the public form on a phone");
  await shot(ph, "17-phone");
  await ph.locator(".f-go").click();
  await ph.getByText("Required", { exact: false }).or(ph.getByText("required", { exact: false })).first().waitFor();
  await shot(ph, "18-phone-errors");

  // What the agency gets.
  await page.goto(`${APP}/forms/submissions`);
  await page.getByText("Harbor Boats").first().waitFor();
  await shot(page, "19-submissions");
  await page.getByText("Maya Lin").first().click();
  await page.getByRole("dialog").waitFor();
  await shot(page, "20-submission");
  await page.keyboard.press("Escape");
  const [s] = (await api(admin, "GET", `form_submissions?workspace_id=eq.${ws}&email=eq.maya@harborboats.test&select=source,company_id,form_id`)).data;
  assert.equal(s.source.utm_source, "google");
  assert.ok(s.source.page.startsWith(`${SITE}/contact`));
  await page.goto(`${APP}/forms/${s.form_id}/submissions`);
  await page.getByText("Conversion").or(page.getByText("Views", { exact: true })).first().waitFor();
  await shot(page, "21-funnel");

  // A client's questionnaire, sent from their page.
  const c = await client("Northside Dental");
  await page.goto(`${APP}/clients/${c.id}/forms`);
  await button(page, "Send form").click();
  await page.getByRole("dialog", { name: "Send form" }).getByRole("button", { name: "Send form" }).click();
  const [r] = await (async () => { for (let i = 0; i < 20; i++) { const d = (await api(admin, "GET", `form_requests?company_id=eq.${c.id}`)).data; if (d.length) return d; await page.waitForTimeout(200); } return []; })();
  await page.waitForTimeout(500);
  await shot(page, "22-sent");
  const cl = await guest({ ...devices["iPhone 13"], defaultBrowserType: undefined });
  await cl.goto(`${APP}/r/${r.token}`);
  await cl.getByLabel("Priority products or services").waitFor().catch(() => {});
  await fits(cl, "the questionnaire on a phone");
  await shot(cl, "23-questionnaire");
  const desk = await guest();
  await desk.goto(`${APP}/r/${r.token}`);
  await shot(desk, "24-questionnaire-wide");

  // The builder on a phone.
  await page.setViewportSize({ width: 390, height: 844 });
  for (const [path, name] of [["/forms", "25-m-forms"], [`/forms/${s.form_id}`, "26-m-build"], [`/forms/${s.form_id}/logic`, "27-m-logic"], [`/forms/${s.form_id}/share`, "28-m-share"], [`/clients/${c.id}/forms`, "29-m-client"]]) {
    await page.goto(APP + path);
    await page.waitForTimeout(900);
    await fits(page, name);
    await shot(page, name);
  }
  assert.deepEqual(errors, []);
  console.log("ok");
} catch (e) {
  failed = e;
  await page.screenshot({ path: `${out}/f-failed.png` }).catch(() => {});
}
site.close();
await browser.close();
if (failed) { console.error(failed); console.error(errors); process.exit(1); }
