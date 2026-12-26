// Walks bank payments in a real browser: the switches in Settings, a client who signs and pays from their bank on a phone,
// the days of waiting, a confirmed month, a refused one, one the bank takes back, and paying another way. Needs what
// npm run test:pay needs. Run with: node --env-file=.env.local dev/walk-bank.mjs <folder for screenshots>
import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import { createRequire } from "node:module";
import { admin, ana, api, APP, client, connect, fake, job, line, rpc, settled, ws } from "../tests/live/kit.mjs";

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
const shot = async (p, name) => { await p.waitForTimeout(450); await p.screenshot({ path: `${out}/bank-${name}.png` }); };
const fits = async (p, what) => assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth && [...document.querySelectorAll("main")].every((m) => m.scrollWidth <= m.clientWidth + 1)), `${what} fits`);
const button = (name, p = page) => p.getByRole("button", { name, exact: true });
const clip = () => page.evaluate(() => navigator.clipboard.readText());
const at = (day) => `${day}T15:00:00Z`;
let c;
/** The bank's answer to the newest payment. */
const bankSays = async (end, code) => {
  const [y] = (await api(admin, "GET", `payments?company_id=eq.${c.id}&state=eq.${end === "returned" ? "paid" : "processing"}&select=intent&order=created_at.desc&limit=1`)).data;
  await fake({ bank: y.intent, end, code });
};
let failed = null;
try {
  await connect({});
  await fake({ saved: null, hold: false, broken: false });
  await page.goto(`${APP}/login`);
  await page.getByLabel("Email", { exact: true }).fill(ana.email);
  await page.getByLabel("Password").fill("long-enough-password");
  await page.keyboard.press("Enter");
  await page.getByRole("link", { name: "Invoices" }).waitFor();
  await page.goto(`${APP}/settings/payments`);
  const [banks, cards] = ["Bank accounts", "Cards"].map((name) => page.getByRole("switch", { name, exact: true }));
  await banks.waitFor();
  await page.getByText("Payment methods").scrollIntoViewIfNeeded();
  await shot(page, "1-settings");
  await cards.click();
  await settled(async () => (await api(ana, "GET", `workspaces?id=eq.${ws}&select=pay_card`)).data[0].pay_card === false, "cards off");
  assert.ok(await banks.isDisabled(), "one always stays on");
  await cards.click();
  await settled(async () => (await api(ana, "GET", `workspaces?id=eq.${ws}&select=pay_card`)).data[0].pay_card, "cards on");

  c = await client();
  const q = (await api(ana, "POST", "quotes?select=id,token", { workspace_id: ws, company_id: c.id, contact_id: c.who, title: "SEO and reporting", lines: [line({}), line({ id: "b", name: "Setup", price: 50000, every: "once" })] })).data[0];
  await rpc(ana, "quote_send", { p_id: q.id });
  await rpc(null, "quote_sign", { p_token: q.token, p_version: 1, p_name: "Ana Ruiz", p_picked: [], p_consent: null });
  await phone.goto(`${APP}/q/${q.token}/pay`);
  await phone.getByText("debit this bank account $2,300.00 today").waitFor();
  await shot(phone, "2-choice");
  await fits(phone, "the payment step");
  await phone.getByRole("radio", { name: /^Card/ }).check();
  await phone.getByText("charge this card $2,300.00 today").waitFor();
  await phone.getByRole("radio", { name: /^Bank account/ }).check();
  await button("Pay $2,300.00", phone).click();
  await button("First Harbor Bank", phone).click();
  await phone.getByRole("heading", { name: "Payment submitted" }).waitFor();
  await phone.getByText("First Harbor Bank ending in 6789").waitFor();
  await shot(phone, "3-submitted");
  await fits(phone, "the receipt");
  await button("Billing page", phone).click();
  await phone.getByText("Expected confirmation").waitFor();
  await shot(phone, "4-client-processing");
  await fits(phone, "the billing page");

  await page.goto(`${APP}/`);
  await page.getByRole("region", { name: "Processing payments" }).waitFor();
  await shot(page, "5-home");
  await page.goto(`${APP}/quotes/${q.id}`);
  await page.getByText(/^Processing, expected/).waitFor();
  await shot(page, "6-quote");
  await page.goto(`${APP}/clients/${c.id}/billing`);
  await page.getByText("Processing", { exact: true }).waitFor();
  await shot(page, "7-billing-processing");
  await bankSays("paid");
  await page.reload();
  await page.getByText("Paid", { exact: true }).waitFor();

  // A month without money in the account.
  await api(admin, "PATCH", `billing?company_id=eq.${c.id}`, { next_on: "2035-02-10", anchor: 10 });
  await job(at("2035-02-10"));
  await bankSays("failed", "insufficient_funds");
  await page.reload();
  const alarm = page.getByRole("alert", { name: "Failed payment" });
  await alarm.getByText(/Bank payment failed: insufficient funds. Next attempt/).waitFor();
  await shot(page, "8-failed");
  await button("Try again").click();
  await page.getByText("Payment processing", { exact: true }).waitFor();
  await alarm.waitFor({ state: "detached" });
  await bankSays("paid");
  // And one the client takes back.
  await job(at("2035-03-10"));
  await bankSays("paid");
  await bankSays("returned", "debit_not_authorized");
  await page.reload();
  await alarm.getByText("Bank payment returned: payment not authorized. New payment method required.").waitFor();
  assert.equal(await button("Try again").count(), 0);
  await shot(page, "9-returned");
  await button("Copy payment link").click();
  await phone.goto(await clip());
  await phone.getByRole("heading", { name: "Payment due" }).waitFor();
  await shot(phone, "10-client-due");
  await fits(phone, "the payment page");
  await phone.getByRole("radio", { name: /^Card/ }).check();
  await button("Pay $1,800.00", phone).click();
  await phone.getByLabel("Card number").fill("4242 4242 4242 4242");
  await button("Pay", phone).click();
  await phone.getByText("Visa ending in 4242").waitFor();
  await button("Change payment method", phone).click();
  await phone.getByRole("radio", { name: /^Bank account/ }).check();
  await button("Continue to bank details", phone).waitFor();
  await shot(phone, "11-client-change");
  await phone.setViewportSize({ width: 320, height: 640 });
  await fits(phone, "the choice on a small phone");
  await shot(phone, "12-small");

  await page.goto(`${APP}/payments`);
  await page.getByText("Returned by bank").first().waitFor();
  await shot(page, "13-payments");
  await page.goto(`${APP}/clients/${c.id}`);
  await page.getByText(/^Returned payment of/).waitFor();
  await shot(page, "14-client");
  await page.setViewportSize({ width: 375, height: 740 });
  for (const [path, what] of [["settings/payments", "settings"], ["", "home"], [`clients/${c.id}/billing`, "billing"]]) {
    await page.goto(`${APP}/${path}`);
    await page.waitForTimeout(700);
    await fits(page, `${what} on a phone`);
    if (what === "settings") await page.getByRole("switch", { name: "Bank accounts" }).scrollIntoViewIfNeeded();
    await shot(page, `15-phone-${what}`);
  }
  console.log("walked it all");
} catch (e) {
  failed = e;
  console.log("STOPPED:", e.message);
  await shot(page, "stopped").catch(() => {});
  await shot(phone, "stopped-phone").catch(() => {});
}
await fake({ saved: null, hold: false, broken: false }).catch(() => {});
console.log(errors.length ? errors.join("\n") : "no errors in the browser");
await browser.close();
process.exit(failed || errors.length ? 1 : 0);
