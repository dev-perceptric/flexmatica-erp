// The less happy moments of written invoices in a real browser: overdue, a failed card, a bank payment on its way, a cancelled
// one, and all of them on Home. Needs what npm run test:pay needs. Run with:
// node --env-file=.env.local dev/walk-invoice-states.mjs <folder for screenshots>
import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import { createRequire } from "node:module";
import { admin, ana, api, APP, client, connect, fake, rpc, ws } from "../tests/live/kit.mjs";

const { chromium } = createRequire(import.meta.url)("playwright");
const out = process.argv[2] ?? "walk";
mkdirSync(out, { recursive: true });
const browser = await chromium.launch();
const errors = [];
const watch = (p, who) => { p.setDefaultTimeout(8000); p.on("pageerror", (e) => errors.push(`${who}: ${e.message}`)); return p; };
const page = watch(await (await browser.newContext({ viewport: { width: 1280, height: 860 }, permissions: ["clipboard-read", "clipboard-write"] })).newPage(), "agency");
const phone = watch(await (await browser.newContext({ viewport: { width: 390, height: 844 } })).newPage(), "client");
const shot = async (p, name) => { await p.waitForTimeout(450); await p.screenshot({ path: `${out}/state-${name}.png` }); };
const fits = async (p, what) => assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth && [...document.querySelectorAll("main")].every((m) => m.scrollWidth <= m.clientWidth + 1)), `${what} fits`);
const button = (name, p = page) => p.getByRole("button", { name, exact: true });
const day = (n) => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10);
const row = { id: "a", name: "Website redesign", description: "", qty: 1, price: 400000, every: "once", optional: false, picked: true };
async function make(name, more = {}) {
  const c = await client();
  await api(ana, "PATCH", `companies?id=eq.${c.id}`, { name });
  const s = (await api(ana, "POST", "sales?select=id,token", { workspace_id: ws, company_id: c.id, contact_id: c.who, lines: [row], tax_bp: 0, ...more })).data[0];
  const r = await rpc(ana, "sale_send", { p_id: s.id });
  assert.ok(r.ok, JSON.stringify(r.data));
  return { ...s, c };
}
async function pay(s, way) {
  await phone.goto(`${APP}/p/${s.token}`);
  await phone.getByRole("radio", { name: way }).check({ force: true });
  await phone.getByRole("button", { name: /^Pay / }).click();
  await phone.waitForURL(/12112/);
  await phone.locator("button, input[type=submit]").first().click();
  await phone.waitForURL(/\/p\//);
}
let failed = null;
try {
  await connect({});
  await fake({ saved: null, hold: false, broken: false });
  const late = await make("Harbor Law Group");
  await api(admin, "PATCH", `invoices?sale_id=eq.${late.id}`, { due_on: day(-4) });
  const bad = await make("Granite Fitness", { plan: [{ id: "p1", name: "Deposit", percent: 40, when: "start" }, { id: "p2", name: "Balance", when: "done" }] });
  await pay(bad, /^Card/);
  await phone.getByRole("heading", { name: "Payment received" }).waitFor();
  const bank = await make("Orchard Eyecare");
  await pay(bank, /^Bank/);
  await phone.getByRole("heading", { name: "Payment processing" }).waitFor();
  await shot(phone, "client-bank");
  const gone = await make("Lakeside Dental");

  await page.goto(`${APP}/login`);
  await page.getByLabel("Email", { exact: true }).fill(ana.email);
  await page.getByLabel("Password").fill("long-enough-password");
  await page.keyboard.press("Enter");
  await page.getByRole("link", { name: "Invoices" }).waitFor();

  await fake({ saved: "insufficient_funds" });
  await page.goto(`${APP}/invoices/${bad.id}`);
  await button("Mark complete").click();
  await button("Charge payment").click();
  const alarm = page.getByRole("alert", { name: "Failed payment" });
  await alarm.waitFor();
  await alarm.getByText(/Next attempt/).waitFor();
  await shot(page, "failed");
  await fits(page, "a failed invoice");
  await phone.goto(`${APP}/p/${bad.token}`);
  await phone.getByRole("heading", { name: "Balance due" }).waitFor();
  await shot(phone, "client-failed");
  await fits(phone, "the client's failed invoice");

  await page.goto(`${APP}/invoices/${gone.id}`);
  await button("More actions").click();
  await shot(page, "menu");
  await page.getByRole("menuitem", { name: "Cancel invoice" }).click();
  await shot(page, "cancel");
  await button("Cancel invoice").last().click();
  await page.getByText("Cancelled", { exact: true }).first().waitFor();
  await phone.goto(`${APP}/p/${gone.token}`);
  await phone.getByText("Invoice cancelled").waitFor();
  await shot(phone, "client-cancelled");

  await page.goto(`${APP}/invoices`);
  await page.getByText("Overdue", { exact: true }).waitFor();
  await shot(page, "list");
  await page.goto(APP);
  await page.getByText("Overdue", { exact: true }).waitFor();
  await shot(page, "home");
  assert.equal(await page.locator("main li, main [role=listitem]").filter({ hasText: "Harbor Law Group" }).filter({ hasText: "New lead" }).count(), 0, "a client with an invoice isn't a lead");
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`${APP}/invoices/${bad.id}`);
  await alarm.waitFor();
  await shot(page, "failed-phone");
  await fits(page, "a failed invoice on a phone");
  await page.goto(`${APP}/invoices/scheduled`);
  await page.getByRole("navigation", { name: "Invoices" }).waitFor();
  await shot(page, "scheduled-phone");
  await fits(page, "the scheduled list on a phone");
  assert.deepEqual(errors, []);
} catch (e) {
  failed = e;
  await page.screenshot({ path: `${out}/state-stuck-agency.png` });
  await phone.screenshot({ path: `${out}/state-stuck-client.png` });
} finally {
  await fake({ saved: null }).catch(() => {}); // The next walk's cards must work again.
}
await browser.close();
if (failed) { console.error(errors.join("\n")); throw failed; }
console.log("invoice states: done");
