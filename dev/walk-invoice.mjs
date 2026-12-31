// Writes an invoice in a real browser: a deposit and a balance paid on a phone, then one that repeats, one recorded by hand,
// and the Scheduled list. Needs what npm run test:pay needs. Run with:
// node --env-file=.env.local dev/walk-invoice.mjs <folder for screenshots>
import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import { createRequire } from "node:module";
import { ana, api, APP, client, connect, fake, inbox, mailJob, rpc, settled, ws } from "../tests/live/kit.mjs";

const { chromium } = createRequire(import.meta.url)("playwright");
const out = process.argv[2] ?? "walk";
mkdirSync(out, { recursive: true });
const browser = await chromium.launch();
const errors = [];
const watch = (p, who) => {
  p.setDefaultTimeout(8000);
  p.on("pageerror", (e) => errors.push(`${who}: ${e.message}`));
  p.on("console", (m) => m.type() === "error" && !/favicon/.test(m.location().url) && errors.push(`${who}: ${m.text()} ${m.location().url}`));
  return p;
};
const desk = await browser.newContext({ viewport: { width: 1280, height: 860 }, permissions: ["clipboard-read", "clipboard-write"] });
const page = watch(await desk.newPage(), "agency");
const phone = watch(await (await browser.newContext({ viewport: { width: 390, height: 844 } })).newPage(), "client");
const shot = async (p, name) => { await p.waitForTimeout(450); await p.screenshot({ path: `${out}/invoice-${name}.png` }); };
const fits = async (p, what) => assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth && [...document.querySelectorAll("main")].every((m) => m.scrollWidth <= m.clientWidth + 1)), `${what} fits`);
const button = (name, p = page) => p.getByRole("button", { name, exact: true });
const pick = async (menu, item) => { await button(menu).click(); await page.getByRole("menuitem", { name: item }).click(); };
const choose = async (label, option) => { await page.getByLabel(label, { exact: true }).click(); await page.getByRole("option", { name: option }).first().click(); };
const clip = () => page.evaluate(() => navigator.clipboard.readText());
async function service(name, price) {
  await button("Add service").click();
  const custom = page.getByRole("menuitem", { name: "Custom service" });
  if (await custom.isVisible().catch(() => false)) await custom.click();
  await page.getByPlaceholder("Service name").last().fill(name);
  await page.getByLabel("Price").last().click();
  await page.waitForTimeout(80);
  await page.keyboard.type(price);
}
async function create(name) {
  await page.getByRole("link", { name: "Invoices" }).click();
  await button("New invoice").click();
  await page.getByPlaceholder("Client name").fill(name);
  await page.getByRole("option", { name }).first().click();
  await button("Create invoice").click();
  await page.waitForURL(/\/invoices\/[0-9a-f-]{36}$/);
}
async function send() {
  await button("Send").click();
  await button("Done").click();
  await page.getByText("Payment due", { exact: true }).first().waitFor();
}

let failed = null;
try {
  await connect({});
  await fake({ saved: null, hold: false, broken: false });
  await api(ana, "POST", "services", { workspace_id: ws, name: "Hosting", description: "Managed hosting and updates", price: 9900, every: "month" });
  const names = ["Harbor Law Group", "Granite Fitness", "Orchard Eyecare"];
  const all = [];
  for (const name of names) { const c = await client(); await api(ana, "PATCH", `companies?id=eq.${c.id}`, { name }); all.push(c); }

  await page.goto(`${APP}/login`);
  await page.getByLabel("Email", { exact: true }).fill(ana.email);
  await page.getByLabel("Password").fill("long-enough-password");
  await page.keyboard.press("Enter");
  await page.getByRole("link", { name: "Invoices" }).click();
  await page.getByRole("navigation", { name: "Invoices" }).getByText("Scheduled").waitFor();
  await shot(page, "0-empty");

  // A deposit now, the balance when the work is done.
  await create(names[0]);
  await button("Send").click();
  await page.getByText("Service required").waitFor();
  await service("Website redesign", "3200");
  await service("Copywriting", "800");
  await page.getByRole("radio", { name: "Payment plan" }).click();
  await page.getByLabel("Name of payment 2").waitFor();
  await page.getByLabel("Tax", { exact: true }).fill("8.25");
  await page.getByRole("textbox", { name: "Note", exact: true }).fill("Thank you for choosing us. The deposit confirms your start date.");
  await page.getByText("Saved", { exact: true }).waitFor();
  await shot(page, "1-editor");
  await fits(page, "the editor");
  await page.setViewportSize({ width: 390, height: 844 });
  await shot(page, "1-editor-phone");
  await fits(page, "the editor on a phone");
  await page.setViewportSize({ width: 1280, height: 860 });
  await button("Send").click();
  await button("Done").waitFor();
  await shot(page, "2-sent");
  await button("Done").click();
  await page.getByText("Payment due", { exact: true }).first().waitFor();
  await button("Copy payment link").click();
  const link = await clip();
  assert.match(link, /\/p\/[0-9a-f]{64}$/);
  const to = (await api(ana, "GET", `contacts?id=eq.${all[0].who}&select=email`)).data[0].email;
  await mailJob();
  await settled(async () => (await inbox(to)).length === 1, "the invoice by email");

  await phone.goto(link);
  await phone.getByRole("heading", { name: "Deposit due" }).waitFor();
  await phone.getByRole("radio", { name: /^Card/ }).check({ force: true });
  await phone.getByText(/\$2,165\.00 today and \$2,165\.00 when the work is complete/).waitFor();
  await phone.waitForTimeout(1200);
  await shot(phone, "3-client");
  await fits(phone, "the client's page");
  await phone.getByRole("button", { name: /^Pay \$2,165\.00/ }).click();
  await phone.waitForURL(/12112/);
  await phone.locator("input[name=card]").fill("4242424242424242");
  await phone.locator("button, input[type=submit]").first().click();
  await phone.getByRole("heading", { name: "Payment received" }).waitFor();
  await shot(phone, "4-client-paid");

  await page.reload();
  await page.getByText("1 of 2 paid", { exact: true }).first().waitFor();
  await page.getByText("Viewed").waitFor();
  await shot(page, "5-deposit-paid");
  await button("Mark complete").click();
  await page.getByText(/ending in 4242 will be charged now/).waitFor();
  await shot(page, "6-complete");
  await button("Charge payment").click();
  await page.getByText("Payment received").waitFor();
  await page.getByText("Balance completed").waitFor();
  await shot(page, "7-paid");
  await fits(page, "the sent invoice");

  // Every month, from a service on the list.
  await create(names[1]);
  await button("Add service").click();
  await page.getByRole("menuitem", { name: /Hosting/ }).click();
  await choose("Repeat", "Monthly");
  await choose("Payment due", "On receipt");
  await page.getByText("Saved", { exact: true }).waitFor();
  await shot(page, "8-repeat");
  await send();
  await button("Copy payment link").click();
  await phone.goto(await clip());
  await phone.getByRole("radio", { name: /^Card/ }).check({ force: true });
  await phone.getByText(/every month from .+ until cancelled/).waitFor();
  await shot(phone, "9-client-repeat");
  await phone.getByRole("button", { name: /^Pay / }).click();
  await phone.waitForURL(/12112/);
  await phone.locator("input[name=card]").fill("4242424242424242");
  await phone.locator("button, input[type=submit]").first().click();
  await phone.getByRole("heading", { name: "Payment received" }).waitFor();
  await phone.getByRole("button", { name: "Change payment method" }).waitFor();
  await page.reload();
  await page.getByText("Next payment").first().waitFor();
  await shot(page, "10-repeat-paid");

  // Paid by check, and a draft left for later.
  await create(names[2]);
  await service("Site audit", "500");
  await page.getByText("Saved", { exact: true }).waitFor();
  await send();
  await pick("More actions", "Record payment");
  await button("Record $541.25").click();
  await page.getByText("Payment recorded").waitFor();
  await create(names[2]);
  await service("Landing page", "1200");
  await page.getByText("Saved", { exact: true }).waitFor();

  await page.getByRole("link", { name: "Invoices" }).click();
  await page.getByText("Draft", { exact: true }).waitFor();
  await page.waitForTimeout(500);
  await shot(page, "11-list");
  await page.getByRole("navigation", { name: "Invoices" }).getByText("Scheduled").click();
  await page.getByText("Monthly", { exact: true }).first().waitFor();
  await shot(page, "12-scheduled");
  await page.goto(`${APP}/clients/${all[0].id}/billing`);
  await page.getByText("Balance", { exact: true }).waitFor();
  await shot(page, "13-client-billing");
  assert.equal((await rpc(ana, "scheduled", { p_ws: ws })).data.length, 1);
  assert.deepEqual(errors, []);
} catch (e) {
  failed = e;
  await page.screenshot({ path: `${out}/invoice-stuck-agency.png` });
  await phone.screenshot({ path: `${out}/invoice-stuck-client.png` });
}
await browser.close();
if (failed) { console.error(errors.join("\n")); throw failed; }
console.log("invoice walk: done");
