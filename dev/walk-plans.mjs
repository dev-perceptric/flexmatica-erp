// Payment plans on an invoice in a real browser: milestones written in the editor, agreed to and paid on a phone, one milestone
// completed, a date moved, and the rest paid at once. Then twelve equal months. Needs what npm run test:pay needs. Run with:
// node --env-file=.env.local dev/walk-plans.mjs <folder for screenshots>
import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import { createRequire } from "node:module";
import { ana, api, APP, client, connect, fake, ws } from "../tests/live/kit.mjs";

const { chromium } = createRequire(import.meta.url)("playwright");
const out = process.argv[2] ?? "walk";
mkdirSync(out, { recursive: true });
const browser = await chromium.launch();
const errors = [];
const watch = (p, who) => { p.setDefaultTimeout(8000); p.on("pageerror", (e) => errors.push(`${who}: ${e.message}`)); p.on("console", (m) => m.type() === "error" && !/favicon/.test(m.location().url) && errors.push(`${who}: ${m.text()} ${m.location().url}`)); return p; };
const page = watch(await (await browser.newContext({ viewport: { width: 1360, height: 900 }, permissions: ["clipboard-read", "clipboard-write"] })).newPage(), "agency");
const phone = watch(await (await browser.newContext({ viewport: { width: 390, height: 844 } })).newPage(), "client");
const shot = async (p, name) => { await p.waitForTimeout(450); await p.screenshot({ path: `${out}/plan-${name}.png` }); };
const fits = async (p, what) => assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth && [...document.querySelectorAll("main")].every((m) => m.scrollWidth <= m.clientWidth + 1)), `${what} fits`);
const button = (name, p = page) => p.getByRole("button", { name, exact: true });
const choose = async (label, option) => { await page.getByLabel(label, { exact: true }).click(); await page.getByRole("option", { name: option }).first().click(); };
const row = { id: "a", name: "Website redesign", description: "", qty: 1, price: 1000000, every: "once", optional: false, picked: true };
const draft = async (name, more) => { const c = await client(); await api(ana, "PATCH", `companies?id=eq.${c.id}`, { name }); return (await api(ana, "POST", "sales?select=id,token", { workspace_id: ws, company_id: c.id, contact_id: c.who, lines: [row], tax_bp: 0, due_days: 0, ...more })).data[0]; };
const agree = async (pay) => { await phone.getByRole("radio", { name: /^Card/ }).check({ force: true }); await phone.getByRole("button", { name: pay }).click(); await phone.waitForURL(/12112/); await phone.locator("input[name=card]").fill("4242424242424242"); await phone.locator("button, input[type=submit]").first().click(); await phone.waitForURL(/\/p\//); };

let failed = null;
try {
  await connect({});
  await fake({ saved: null, hold: false, broken: false });
  const s = await draft("Harbor Law Group", {});
  await page.goto(`${APP}/login`);
  await page.getByLabel("Email", { exact: true }).fill(ana.email);
  await page.getByLabel("Password").fill("long-enough-password");
  await page.keyboard.press("Enter");
  await page.getByRole("link", { name: "Invoices" }).waitFor();
  await page.goto(`${APP}/invoices/${s.id}`);
  await page.getByRole("radio", { name: "Payment plan" }).click();
  await shot(page, "1-half");
  await choose("Template", "Milestones");
  await button("Add payment").click();
  await page.keyboard.press("ControlOrMeta+A");
  await page.keyboard.type("Handover");
  await choose("Share of Launch", /^\$/);
  await page.getByLabel("Amount of Launch").click();
  await page.waitForTimeout(80);
  await page.keyboard.type("2000");
  await choose("Due time of Handover", "On a date");
  await page.keyboard.press("Escape");
  await button("Send").click();
  await page.getByText("Payment date required").waitFor();
  await choose("Due time of Handover", "After 2 months");
  await page.getByText("Saved", { exact: true }).waitFor();
  await shot(page, "2-milestones");
  await fits(page, "the editor");
  await page.getByLabel("Due time of Handover", { exact: true }).click();
  await shot(page, "3-times");
  await page.keyboard.press("Escape");
  for (const [w, h, n] of [[390, 844, "phone"], [1100, 800, "narrow"]]) { await page.setViewportSize({ width: w, height: h }); await page.getByRole("list", { name: "Payment plan" }).scrollIntoViewIfNeeded(); await shot(page, `2-milestones-${n}`); await fits(page, `the editor, ${n}`); }
  await page.setViewportSize({ width: 1360, height: 900 });
  await button("Send").click();
  await button("Done").click();

  await phone.goto(`${APP}/p/${s.token}`);
  await phone.getByRole("heading", { name: "Deposit due" }).waitFor();
  await phone.waitForTimeout(1000);
  await phone.screenshot({ path: `${out}/plan-4-client.png`, fullPage: true });
  await fits(phone, "the client's page");
  await phone.locator("main").evaluate((m) => m.scrollTo(0, 700));
  await shot(phone, "4-client-lower");
  await agree(/^Pay \$4,000\.00/);
  await phone.getByRole("heading", { name: "Payment received" }).waitFor();
  await shot(phone, "5-client-paid");

  await page.reload();
  await page.getByText("1 of 4 paid", { exact: true }).waitFor();
  await shot(page, "6-sent");
  await fits(page, "the sent invoice");
  await button("Mark Design approved complete").click();
  await page.getByText(/ending in 4242 will be charged now/).waitFor();
  await shot(page, "7-complete");
  await button("Charge payment").click();
  await page.getByText("2 of 4 paid", { exact: true }).waitFor();
  await button("Actions for handover").click();
  await page.getByRole("menuitem", { name: "Change date" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "New date" }).click();
  await shot(page, "8-date");
  await page.getByRole("dialog", { name: "New date" }).locator("input").first().fill(new Date(Date.now() + 90 * 864e5).toISOString().slice(0, 10));
  await page.keyboard.press("Enter");
  await shot(page, "8-date-picked");
  await button("Change date").click();
  await page.getByText("Payment date changed").waitFor();
  await page.goto(`${APP}/invoices`);
  await page.getByText("2 of 4 paid", { exact: true }).waitFor();

  // Twelve equal months, all of it at once from the phone.
  const y = await draft("Granite Fitness", { plan: [] });
  await page.goto(`${APP}/invoices/${y.id}`);
  await page.getByRole("radio", { name: "Payment plan" }).click();
  await choose("Template", "Monthly");
  await choose("Payments", "12");
  await page.getByText("Saved", { exact: true }).waitFor();
  await shot(page, "9-monthly");
  await button("Send").click();
  await button("Done").click();
  await page.goto(`${APP}/invoices`);
  await page.getByText("2 of 4 paid", { exact: true }).waitFor();
  await shot(page, "10-list");
  await page.getByRole("navigation", { name: "Invoices" }).getByText("Scheduled").click();
  await page.getByText("Handover").waitFor();
  await shot(page, "11-scheduled");

  await phone.goto(`${APP}/p/${s.token}`);
  await button("Pay full balance", phone).click();
  await shot(phone, "12-client-rest");
  await agree(/^Pay \$3,000\.00/);
  await phone.getByRole("heading", { name: "Paid", exact: true }).waitFor();
  await shot(phone, "13-client-done");
  await phone.goto(`${APP}/p/${y.token}`);
  await phone.getByRole("radio", { name: /Full balance/ }).check({ force: true });
  await shot(phone, "14-client-twelve");
  assert.deepEqual(errors, []);
} catch (e) {
  failed = e;
  await page.screenshot({ path: `${out}/plan-stuck-agency.png` });
  await phone.screenshot({ path: `${out}/plan-stuck-client.png` });
}
await browser.close();
if (failed) { console.error(errors.join("\n")); throw failed; }
console.log("plan walk: done");
