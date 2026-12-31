// Every list of a new agency opens as a ready sheet, with a first step on it. Needs npm run test:pay's services. Run with:
// node --env-file=.env.local dev/walk-empty.mjs <folder for screenshots>
import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import { createRequire } from "node:module";
import { ana, api, APP, ws } from "../tests/live/kit.mjs";

const { chromium } = createRequire(import.meta.url)("playwright");
const out = process.argv[2] ?? "walk";
mkdirSync(out, { recursive: true });
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1280, height: 860 } });
page.setDefaultTimeout(8000);
const errors = [];
page.on("pageerror", (e) => errors.push(e.message));
page.on("console", (m) => m.type() === "error" && !/favicon/.test(m.location().url) && errors.push(m.text()));
const button = (name) => page.getByRole("button", { name, exact: true });
try {
  await api(ana, "PATCH", `workspaces?id=eq.${ws}`, { country: "US" });
  await page.goto(`${APP}/login`);
  await page.getByLabel("Email", { exact: true }).fill(ana.email);
  await page.getByLabel("Password").fill("long-enough-password");
  await page.keyboard.press("Enter");
  await page.getByRole("link", { name: "Invoices" }).waitFor();
  // The page, its button, and whether rows are made here or come by themselves.
  for (const [path, action, add] of [["clients", "New client", null], ["people", null, null], ["quotes", "New quote", true], ["proposals", "New proposal", true], ["contracts", null, true], ["contracts/templates", "New template", true], ["invoices", "New invoice", false], ["invoices/scheduled", "New invoice", null], ["payments", "Connect Stripe", false]]) {
    await page.goto(`${APP}/${path}`);
    await page.locator("table tbody tr[data-blank]").nth(8).waitFor();
    if (action) await button(action).first().waitFor();
    if (add) await button(action ? action.replace("New", "Add") : "Add contract").waitFor();
    if (add === false) await page.getByText(`No ${path} yet`, { exact: true }).waitFor();
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${path} fits`);
    await page.waitForTimeout(350);
    await page.screenshot({ path: `${out}/empty-${path.replace("/", "-")}.png` });
  }
  await page.goto(`${APP}/invoices`);
  await button("New invoice").click();
  await page.getByRole("dialog").waitFor();
  await page.keyboard.press("Escape");
  await page.getByPlaceholder(/^Search invoices/).fill("nothing");
  await page.getByText("No matches").waitFor();
  await page.setViewportSize({ width: 375, height: 740 });
  for (const path of ["invoices", "payments"]) {
    await page.goto(`${APP}/${path}`);
    await page.getByText(`No ${path} yet`, { exact: true }).waitFor();
    await page.waitForTimeout(350);
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${path} fits on a phone`);
    await page.screenshot({ path: `${out}/empty-phone-${path}.png` });
  }
  await page.goto(`${APP}/payments`);
  await button("Connect Stripe").click();
  await page.waitForURL((u) => !u.href.startsWith(`${APP}/payments`));
  console.log("walked it all");
} catch (e) {
  errors.push(e.message);
  await page.screenshot({ path: `${out}/stopped.png` });
}
console.log(errors.length ? errors.join("\n") : "no errors in the browser");
await browser.close();
process.exit(errors.length ? 1 : 0);
