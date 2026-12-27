// Walks months of billing in a real browser: the card fails, the client pays on a phone, a price rises with their yes,
// then a refund, a pause and the end. Needs what npm run test:pay needs. Run with:
// node --env-file=.env.local dev/walk-billing.mjs <folder for screenshots>
import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import { createRequire } from "node:module";
import { admin, ana, api, APP, client, connect, fake, job, line, paid, rpc } from "../tests/live/kit.mjs";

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
const shot = async (p, name) => { await p.waitForTimeout(450); await p.screenshot({ path: `${out}/${name}.png` }); };
const fits = async (p, what) => assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth && [...document.querySelectorAll("main")].every((m) => m.scrollWidth <= m.clientWidth + 1)), `${what} fits`);
const button = (name, p = page) => p.getByRole("button", { name, exact: true });
const pick = async (menu, item) => { await button(menu).click(); await page.getByRole("menuitem", { name: item }).click(); };
/** Types over an amount the way a person does: click it, then type. */
const amount = async (label, text) => {
  await page.getByLabel(label).click();
  await page.waitForTimeout(80);
  await page.keyboard.type(text);
  assert.equal(await page.getByLabel(label).inputValue(), text);
};
const clip = () => page.evaluate(() => navigator.clipboard.readText());
const at = (day) => `${day}T15:00:00Z`;
let failed = null;
try {
  await connect();
  await fake({ saved: null, hold: false, broken: false });
  const c = await client();
  await rpc(ana, "update_record", { p_type: "company", p_id: c.id, p_key: "name", p_value: "Northwind Dental" }).catch(() => {});
  await paid(c, { lines: [line({}), line({ id: "b", name: "Link building", price: 45000 })], tax_bp: 825, min_months: 6 });
  await api(admin, "PATCH", `billing?company_id=eq.${c.id}`, { next_on: "2027-02-10", anchor: 10 });

  await page.goto(`${APP}/login`);
  await page.getByLabel("Email", { exact: true }).fill(ana.email);
  await page.getByLabel("Password").fill("long-enough-password");
  await page.keyboard.press("Enter");
  await page.getByRole("link", { name: "Invoices" }).waitFor();

  await job(at("2027-02-10"));
  await fake({ saved: "insufficient_funds" });
  await job(at("2027-03-10"));
  await page.getByRole("link", { name: "Invoices" }).click();
  await page.getByText("Payment failed").first().waitFor();
  await shot(page, "1-invoices");
  await page.getByText("1003", { exact: true }).click();
  await page.waitForURL(/\/billing$/);
  const alarm = page.getByRole("alert", { name: "Failed payment" });
  await alarm.getByText("Next attempt: Mar 13").waitFor();
  await shot(page, "2-failed");
  await button("Try again").click();
  await page.getByText("Card declined: insufficient funds", { exact: true }).waitFor();
  await button("Copy payment link").click();
  const link = await clip();
  assert.match(link, /\/b\/[0-9a-f]{64}$/);

  await phone.goto(link);
  await phone.getByRole("heading", { name: "Payment due" }).waitFor();
  await shot(phone, "3-client-due");
  await fits(phone, "the payment page");
  await button("Pay $2,435.63", phone).click();
  await phone.getByRole("link", { name: "Back" }).click();
  await button("Pay $2,435.63", phone).click();
  await phone.getByLabel("Card number").fill("5555 5555 5555 4444");
  await button("Pay", phone).click();
  await phone.getByRole("heading", { name: "Billing", exact: true }).waitFor();
  await phone.getByText("Mastercard ending in 4444").waitFor();
  await shot(phone, "4-client-paid");
  await fits(phone, "the billing page");
  await fake({ saved: null });

  await page.reload();
  await page.getByRole("region", { name: "Invoices" }).waitFor();
  await alarm.waitFor({ state: "detached" });
  await shot(page, "5-billing");
  // A higher price needs the client.
  await button("Price of SEO retainer").click();
  await amount("Monthly price", "2000");
  await page.getByText("Client approval required").waitFor();
  await shot(page, "6-price");
  await button("Request approval").click();
  await page.getByText("Approval pending: $2,000.00").waitFor();
  await phone.goto(await clip());
  await phone.getByRole("heading", { name: "Price change" }).waitFor();
  await phone.getByLabel("Full name").fill("Ana Ruiz");
  await shot(phone, "7-client-approve");
  await fits(phone, "the approval");
  await button("Approve", phone).click();
  await phone.getByRole("heading", { name: "Price change" }).waitFor({ state: "detached" });
  await phone.getByText("$2,652.13").first().waitFor();
  await page.reload();
  await page.getByRole("region", { name: "Recurring billing" }).getByText("$2,652.13").waitFor();
  // A lower one doesn't.
  await button("Price of Link building").click();
  await amount("Monthly price", "400");
  await button("Change price").click();
  await page.getByRole("region", { name: "Recurring billing" }).getByText("$2,598.00").waitFor();

  await pick("Actions for invoice 1002", "Refund");
  await amount("Refund amount", "abc");
  await button("Refund").click();
  await page.getByText(/^Amount between/).waitFor();
  await page.getByLabel("Refund amount").click();
  await page.keyboard.press("ControlOrMeta+A");
  await page.keyboard.type("100");
  await shot(page, "8-refund");
  await button("Refund $100.00").click();
  await page.getByText("Partially refunded").waitFor();

  await pick("Billing actions", "Pause");
  await button("Pause").click();
  await page.getByRole("region", { name: "Recurring billing" }).getByText("Paused").waitFor();
  await shot(page, "9-paused");
  await pick("Billing actions", "Resume");
  await page.getByText(/^Billing resumed/).waitFor();

  await fake({ saved: "lost_card" });
  const next = (await api(ana, "GET", `billing?company_id=eq.${c.id}&select=next_on`)).data[0].next_on;
  await job(at(next));
  await page.reload();
  await alarm.getByText("New payment method required").waitFor();
  assert.equal(await button("Try again").count(), 0);
  await pick("Actions for invoice 1004", "Record payment");
  await shot(page, "10-paid-another-way");
  await page.getByRole("button", { name: /^Record \$/ }).click();
  await page.getByText("Bank transfer").waitFor();
  await alarm.waitFor({ state: "detached" });

  await pick("Billing actions", "End billing");
  const hold = page.getByRole("button", { name: "Hold to end billing" });
  await hold.click();
  await page.waitForTimeout(300);
  assert.ok(await page.getByRole("dialog").isVisible(), "a quick press does nothing");
  await page.getByText("Immediately").click();
  await shot(page, "11-end");
  await hold.focus();
  await page.keyboard.down("Enter");
  await page.waitForTimeout(1500);
  await page.keyboard.up("Enter");
  await page.getByRole("region", { name: "Recurring billing" }).getByText("Ended").waitFor();
  await shot(page, "12-ended");
  await phone.reload();
  await phone.getByText("Ended").waitFor();
  await shot(phone, "13-client-ended");

  const [got] = await Promise.all([page.waitForEvent("download"), pick("Actions for invoice 1003", "Download PDF")]);
  await got.saveAs(`${out}/invoice.pdf`);
  // The narrowest phone, for both sides.
  await phone.setViewportSize({ width: 320, height: 640 });
  await fits(phone, "the billing page on a small phone");
  await page.setViewportSize({ width: 375, height: 740 });
  await fits(page, "the billing tab on a phone");
  await shot(page, "14-agency-phone");
  console.log("walked it all");
} catch (e) {
  failed = e;
  console.log("STOPPED:", e.message);
  await shot(page, "stopped").catch(() => {});
  await shot(phone, "stopped-phone").catch(() => {});
}
// The next walk's cards must work again.
await fake({ saved: null, hold: false, broken: false }).catch(() => {});
console.log(errors.length ? errors.join("\n") : "no errors in the browser");
await browser.close();
process.exit(failed || errors.length ? 1 : 0);
