// Walks the accounting sync in a real browser: setting it up, a customer two fit, a no from the app, the list and Home.
// Needs what npm run test:pay and npm run test:accounting need. Run with:
// node --env-file=.env.local dev/walk-books.mjs <folder for screenshots>
import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import { createRequire } from "node:module";
import { admin, ana, api, APP, card, client, connect, fake, get, line, pay, post, rpc, signed, ws } from "../tests/live/kit.mjs";

const { chromium } = createRequire(import.meta.url)("playwright");
const out = process.argv[2] ?? "walk";
mkdirSync(out, { recursive: true });
const browser = await chromium.launch();
const errors = [];
const page = await (await browser.newContext({ viewport: { width: 1280, height: 860 } })).newPage();
page.setDefaultTimeout(9000);
page.on("pageerror", (e) => errors.push(e.message));
page.on("console", (m) => m.type() === "error" && !/favicon/.test(m.location().url) && errors.push(`${m.text()} ${m.location().url}`));
const shot = async (name) => { await page.waitForTimeout(450); await page.screenshot({ path: `${out}/${name}.png` }); };
const small = async (name) => {
  await page.setViewportSize({ width: 360, height: 780 });
  await shot(`${name}-phone`);
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth && [...document.querySelectorAll("main")].every((m) => m.scrollWidth <= m.clientWidth + 1)), `${name} fits`);
  await page.setViewportSize({ width: 1280, height: 860 });
};
const button = (name) => page.getByRole("button", { name, exact: true });
const composio = async (body) => (await fetch(`${process.env.COMPOSIO_API}/_test`, { method: "POST", body: JSON.stringify(body) })).json();
const NAMES = ["Summit Roofing", "Harbor Law", "Northwind Dental", "Blue Fern Yoga"];
let failed = null;
try {
  await connect();
  await fake({ saved: null, hold: false, broken: false });
  const all = [];
  for (const [i, name] of NAMES.entries()) {
    const c = await client();
    await rpc(ana, "update_record", { p_type: "company", p_id: c.id, p_key: "name", p_value: name });
    const q = await signed(c, { lines: [line({ price: 120000 + i * 15500 }), ...(i % 2 ? [line({ id: "b", name: "Setup", price: 45000, every: "once" })] : [])], tax_bp: i === 1 ? 825 : 0 });
    await card((await pay(q, { way: "card" })).data.url, "4242424242424242");
    await post(`/api/pay/${q.token}`, { check: true });
    all.push(c);
  }
  await page.goto(`${APP}/settings/accounting`);
  await page.getByLabel("Email", { exact: true }).fill(ana.email);
  await page.getByLabel("Password", { exact: true }).fill(ana.password ?? "long-enough-password");
  await button("Sign in").click();
  await button("Connect").nth(1).click();
  await page.waitForURL(/_page|connect|link/);
  await page.locator("button").first().click();
  await page.getByRole("button", { name: "Start sync" }).waitFor();
  await shot("1-setup");
  await small("1-setup");
  assert.equal(await page.getByLabel("Tax 8.25%").innerText(), "Sales tax 8.25%");

  // Two contacts share an email address, and the app says no once.
  const { email } = (await get(`contacts?id=eq.${all[2].who}&select=email`))[0];
  await composio({ ws, add: { Contact: ["Northwind Dental Group", "Northwind (old)"].map((Name, i) => ({ ContactID: `n${i}`, Name, EmailAddress: email, ContactStatus: "ACTIVE" })) }, set: { refuse: { tool: "CREATE_INVOICE", message: "The document date cannot be before the period lock date." } } });
  await button("Start sync").click();
  await page.getByText("Active", { exact: true }).waitFor();
  await page.waitForFunction(() => !document.body.innerText.includes("Syncing"), null, { timeout: 20000 });
  await shot("2-synced");
  await small("2-synced");

  await page.goto(APP);
  await page.getByRole("link", { name: "Xero" }).waitFor();
  await shot("3-home");
  await small("3-home");
  await page.getByRole("button", { name: "Review, Xero" }).click();
  await page.waitForURL(/view=review/);
  await page.getByText("Invoice 1003").waitFor();
  await shot("4-review");
  await small("4-review");
  await page.getByText("Invoice 1003").click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Contact in Xero").click();
  await shot("5-customer");
  await page.getByRole("option", { name: /^Northwind Dental Group/ }).click();
  await small("5-customer");
  await dialog.getByRole("button", { name: "Save contact" }).click();
  await dialog.waitFor({ state: "detached" });
  await page.getByText("Invoice 1001").click();
  await shot("6-failed");
  await page.getByRole("dialog").getByRole("button", { name: "Retry", exact: true }).click();
  await page.waitForTimeout(2500);
  await page.goto(`${APP}/settings/accounting/entries`);
  await page.getByText("Synced").first().waitFor();
  await shot("7-all");
  await small("7-all");
  assert.equal((await api(admin, "GET", `book_items?workspace_id=eq.${ws}&state=neq.sent&select=kind,state,note`)).data.length, 0);
  await page.goto(`${APP}/settings/accounting`);
  await button("Edit").click();
  await button("Save changes").waitFor();
  await shot("8-edit");
} catch (e) {
  failed = e;
  await shot("failed");
}
await browser.close();
if (failed) throw failed;
assert.deepEqual(errors, []);
console.log("The accounting sync works in the browser");
