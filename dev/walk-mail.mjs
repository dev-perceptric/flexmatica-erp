// Walks what the app shows about its emails, in a real browser: a sent quote, reminders by hand and automatic, an address that
// doesn't exist, a failed card, an invitation, and each email on a phone. Needs what npm run test:mail needs.
// Run with: node --env-file=.env.local dev/walk-mail.mjs <folder for screenshots>
import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import { createRequire } from "node:module";
import { admin, ana, api, APP, client, connect, fake, job, mails, MONTH, paid, ws } from "../tests/live/kit.mjs";

const { chromium } = createRequire(import.meta.url)("playwright");
const out = process.argv[2] ?? "walk";
mkdirSync(out, { recursive: true });
const browser = await chromium.launch();
const errors = [];
const page = await (await browser.newContext({ viewport: { width: 1280, height: 860 } })).newPage();
page.setDefaultTimeout(8000);
page.on("pageerror", (e) => errors.push(e.message));
page.on("console", (m) => m.type() === "error" && !/favicon/.test(m.location().url) && errors.push(`${m.text()} ${m.location().url}`));
const shot = async (name) => { await page.waitForTimeout(450); await page.screenshot({ path: `${out}/${name}.png` }); };
const wide = () => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth);
const button = (name) => page.getByRole("button", { name, exact: true });
const set = async (path, body) => { const r = await api(admin, "PATCH", path, body); assert.ok(r.ok, JSON.stringify(r.data)); };
const mailOf = async (c) => (await api(admin, "GET", `contacts?id=eq.${c.who}&select=email`)).data[0].email;
/** Two hours pass for a quote's emails, in the order they went. */
const earlier = async (id) => {
  for (const e of (await api(admin, "GET", `emails?quote_id=eq.${id}&select=id,created_at`)).data) await set(`emails?id=eq.${e.id}`, { created_at: new Date(Date.parse(e.created_at) - 2 * 3_600_000).toISOString() });
};
let failed = null;
try {
  await page.goto(`${APP}/login`);
  await page.getByLabel("Email", { exact: true }).fill(ana.email);
  await page.getByLabel("Password").fill("long-enough-password");
  await page.keyboard.press("Enter");
  await page.getByRole("heading", { name: "Home" }).or(page.getByText("Setup")).first().waitFor();
  await connect();

  const c = await client();
  await set(`companies?id=eq.${c.id}`, { name: "Northwind Dental" });
  const to = await mailOf(c);
  const q = (await api(ana, "POST", "quotes?select=id,number", { workspace_id: ws, company_id: c.id, contact_id: c.who, title: "SEO retainer", lines: MONTH })).data[0];
  await page.goto(`${APP}/quotes/${q.id}`);
  await button("Send").click();
  await page.getByRole("dialog", { name: "Quote sent" }).waitFor();
  await shot("1-sent");
  await button("Done").click();
  const [first] = await mails(to, 1);
  await page.reload();
  await page.getByText(`Quote to ${to}`).waitFor();

  // A reminder by hand: not right away, then yes.
  const remind = async () => { await page.getByRole("button", { name: /^More/ }).first().click(); await page.getByRole("menuitem", { name: "Send reminder" }).click(); };
  await remind();
  await page.getByText(/within the last hour/).waitFor();
  // The server refuses that one, which the browser calls an error.
  assert.equal(errors.splice(0).length, 1);
  await earlier(q.id);
  await remind();
  await page.getByText(`Email sent to ${to}`).waitFor();
  await mails(to, 2);
  await page.reload();
  await page.getByText(`Reminder to ${to}`).waitFor();
  await shot("2-activity");

  // The address turns out not to exist.
  const second = (await mails(to, 2))[1];
  await fetch(`${process.env.CLARITIA_API}/_test`, { method: "POST", body: JSON.stringify({ bounce: second.id }) });
  await page.reload();
  await page.getByRole("alert", { name: "Undelivered email" }).waitFor();
  await shot("3-undelivered");
  await page.setViewportSize({ width: 360, height: 780 });
  assert.ok(await wide(), "the quote fits a phone");
  await shot("4-undelivered-phone");
  await page.setViewportSize({ width: 1280, height: 860 });
  await page.goto(`${APP}/`);
  await page.getByRole("region", { name: "Open items" }).getByText("Email not delivered").waitFor();
  await shot("5-home");
  await button("Review, Northwind Dental").click();
  await page.waitForURL(/\/quotes\//);
  await earlier(q.id);
  await button("Send again").click();
  await page.getByRole("alert", { name: "Undelivered email" }).waitFor({ state: "detached" });

  // A failed card says that the client was told.
  const bad = await client();
  await paid(bad, { lines: MONTH });
  await set(`billing?company_id=eq.${bad.id}`, { next_on: new Date(Date.now() - 864e5).toISOString().slice(0, 10) });
  await fake({ saved: "insufficient_funds" });
  await job(new Date().toISOString().slice(0, 10) + "T23:30:00Z");
  await fake({ saved: null });
  await page.goto(`${APP}/clients/${bad.id}/billing`);
  await page.getByText(`Payment link emailed to ${await mailOf(bad)}`).waitFor();
  await shot("6-failed");

  // Automatic reminders can be turned off.
  await page.goto(`${APP}/settings/services`);
  await page.getByRole("radio", { name: "Off" }).or(button("Off")).first().click();
  await page.waitForTimeout(500);
  assert.equal((await api(admin, "GET", `workspaces?id=eq.${ws}&select=reminders`)).data[0].reminders, false);
  await shot("7-settings");

  // The emails themselves, on a phone.
  await page.setViewportSize({ width: 360, height: 720 });
  for (const [n, m] of [["8-quote", first], ["9-receipt", (await mails(await mailOf(bad), null)).find((x) => /confirmation/.test(x.subject))]]) {
    await page.goto(`${process.env.CLARITIA_API}/${m.id}`);
    assert.ok(await wide(), `${n} fits a phone`);
    await shot(n);
  }
  console.log("walked it all");
} catch (e) {
  failed = e;
  await shot("failed").catch(() => {});
}
await browser.close();
if (errors.length) console.log("browser errors:", errors);
if (failed) throw failed;
console.log("no errors in the browser");
