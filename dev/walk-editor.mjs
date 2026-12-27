// Walks the quote editor in a real browser: an empty quote, everything Send asks for at once, services billed every way in one
// list, packages and back, and the same on a phone.
// Needs what npm run test:pay needs. Run with: node --env-file=.env.local dev/walk-editor.mjs <folder for screenshots>
import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import { createRequire } from "node:module";
import { ana, api, APP, connect, get, line, rpc, ws } from "../tests/live/kit.mjs";

const { chromium } = createRequire("/")("playwright");
const out = process.argv[2] ?? "walk";
mkdirSync(out, { recursive: true });
const browser = await chromium.launch();
const errors = [];
const page = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage();
page.setDefaultTimeout(8000);
page.on("pageerror", (e) => errors.push(e.message));
page.on("console", (m) => m.type() === "error" && !/favicon/.test(m.location().url) && errors.push(m.text()));
const shot = async (name) => { await page.waitForTimeout(400); await page.screenshot({ path: `${out}/${name}.png` }); };
const small = async (name, width = 390) => {
  await page.setViewportSize({ width, height: 844 });
  await shot(`${name}-phone`);
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth && [...document.querySelectorAll("main div")].every((d) => getComputedStyle(d).overflowY !== "auto" || d.scrollWidth <= d.clientWidth + 1)), `${name} fits`);
  await page.setViewportSize({ width: 1440, height: 900 });
};
const button = (name) => page.getByRole("button", { name, exact: true });
const tab = (name) => page.getByRole("navigation", { name: "Quote" }).getByRole("button", { name });
const services = page.getByRole("region", { name: "Services", exact: true });
const add = async (item) => { await services.getByRole("button", { name: "Add service" }).click(); await page.getByRole("menuitem", { name: item }).click(); };
const billed = async (nth, how) => { await services.getByRole("combobox", { name: "Billing", exact: true }).nth(nth).click(); await page.getByRole("option", { name: how }).click(); };
const saved = () => page.getByText("Saved", { exact: true }).waitFor();
let failed = null;
try {
  const c = (await rpc(ana, "record_new", { p_ws: ws, p_type: "company", p_values: { name: "Northwind Dental" } })).data.id;
  const service = (name, price, every) => api(ana, "POST", "services", { workspace_id: ws, name, description: "", price, every });
  await service("SEO retainer", 180000, "month");
  await service("Site audit", 50000, "once");
  await service("Hosting", 60000, "year");
  const q = (await api(ana, "POST", "quotes?select=id", { workspace_id: ws, company_id: c })).data[0].id;
  const read = async () => (await get(`quotes?id=eq.${q}&select=title,lines,packages,status`))[0];
  await page.goto(`${APP}/login`);
  await page.getByLabel("Email", { exact: true }).fill(ana.email);
  await page.getByLabel("Password").fill("long-enough-password");
  await page.keyboard.press("Enter");
  await page.getByRole("link", { name: "Clients" }).click();
  await page.goto(`${APP}/quotes/${q}`);
  await button("Add service").waitFor();
  assert.equal(await page.getByText("Minimum term").count(), 0, "terms that don't apply yet stay out of the way");
  await shot("1-empty");
  await small("1-empty");

  // From another tab, Send comes back to the quote and says everything that's missing.
  await tab("Contract").click();
  await button("Send").click();
  const missing = ["Signatory with an email address required", "Quote title required", "Service required", "Stripe connection required"];
  for (const m of missing) await page.getByRole("alert").getByText(m).waitFor();
  assert.equal(await page.evaluate(() => document.activeElement?.innerText), "New person", "the cursor goes to the first one");
  await shot("2-missing");
  await small("2-missing");
  await button("New person").click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Name", { exact: true }).fill("Ana Ruiz");
  await dialog.getByLabel("Email", { exact: true }).fill("ana@northwind.example");
  await dialog.getByRole("button", { name: "Add", exact: true }).click();
  await page.getByRole("combobox", { name: "Signatory" }).getByText("Ana Ruiz").waitFor();
  await page.getByLabel("Title", { exact: true }).fill("SEO and website");
  assert.equal(await page.getByRole("main").getByRole("alert").count(), 2, "what's there now is no longer asked for");
  await page.getByLabel("Introduction").fill("Here's what we'd do to get you more patients from search.");

  // One list, billed every way.
  await services.getByRole("button", { name: "Add service" }).click();
  await shot("3-menu");
  await page.keyboard.press("Escape");
  await add(/SEO retainer/);
  await add(/Site audit/);
  assert.equal(await page.getByRole("main").getByRole("alert").count(), 1);
  await add(/Hosting/);
  await add("Custom service");
  await page.keyboard.type("Landing page");
  await services.getByLabel("Price").last().fill("600");
  await billed(3, "One-time");
  await button("Landing page actions").click();
  await page.getByRole("menuitem", { name: "Set as optional" }).click();
  await add("Custom service");
  await page.keyboard.type("Articles");
  await billed(4, "Variable");
  await page.getByLabel("Unit price").fill("150");
  await page.getByLabel("Unit", { exact: true }).fill("article");
  await page.getByLabel("Monthly minimum").fill("600");
  await page.getByLabel("Monthly maximum").fill("1800");
  await page.getByLabel("Tax", { exact: true }).fill("8.25");
  await page.getByLabel("Title", { exact: true }).click();
  await saved();
  await page.waitForTimeout(900);
  assert.deepEqual((await read()).lines.map((l) => [l.name, l.every, l.price, l.optional, Boolean(l.rate)]), [["SEO retainer", "month", 180000, false, false], ["Site audit", "once", 50000, false, false], ["Hosting", "year", 60000, false, false], ["Landing page", "once", 60000, true, false], ["Articles", "month", 60000, false, true]]);
  await services.getByText("$2,598.00").waitFor();
  await services.getByText("$541.25").waitFor();
  await page.getByText("Minimum term").first().waitFor();
  await shot("4-full");
  await small("4-full");
  await small("4-full-320", 320);
  await button("Add second signatory").click();
  await page.getByRole("combobox", { name: "Second signatory" }).waitFor();
  await shot("4-second");
  // Back to a fixed price.
  await billed(4, "Quarterly");
  await services.getByText("Quarterly total").waitFor();
  await button("Articles actions").click();
  await page.getByRole("menuitem", { name: "Remove" }).click();

  await tab("Proposal").click();
  await shot("5-proposal");
  await small("5-proposal");
  await tab("Contract").click();
  await shot("5-contract");
  await tab("Quote").click();

  // Packages and back.
  await button("Offer packages").click();
  await page.getByRole("radio", { name: "Standard" }).first().waitFor();
  await shot("6-packages");
  await small("6-packages");
  for (const name of ["Premium", "All packages", "Standard"]) {
    await page.getByRole("radio", { name }).first().click();
    await page.waitForTimeout(150);
    assert.equal(await page.getByRole("region", { name: "Package", exact: true }).count(), name === "All packages" ? 0 : 1, `${name} alone`);
    assert.equal(await services.count(), 1);
  }
  await billed(1, "Monthly");
  await button("Use single price").click();
  await dialog.getByRole("button", { name: "Remove packages" }).click();
  await button("Offer packages").waitFor();
  await page.waitForTimeout(900);
  assert.equal((await read()).packages.length, 0);
  assert.deepEqual((await read()).lines.map((l) => [l.name, l.every]), [["SEO retainer", "month"], ["Site audit", "month"], ["Hosting", "year"], ["Landing page", "once"]]);

  // Only Stripe and the title are left.
  await page.reload();
  await page.getByLabel("Title", { exact: true }).fill("");
  await button("Send").click();
  await page.getByRole("alert").getByText("Stripe connection required").waitFor();
  await page.getByRole("alert").getByText("Quote title required").waitFor();
  await shot("7-stripe");
  await page.getByLabel("Title", { exact: true }).fill("SEO and website");
  await connect();
  await page.waitForTimeout(900);
  await page.reload();
  await button("Send").click();
  await page.getByRole("dialog", { name: "Quote sent" }).waitFor();
  assert.equal((await read()).status, "sent");

  // An invoice uses the same list, without the billing.
  const [sale] = (await api(ana, "POST", "sales?select=id", { workspace_id: ws, company_id: c, lines: [line({ every: "once" }), line({ id: "b", name: "Setup", price: 50000, every: "once" })] })).data;
  await page.goto(`${APP}/invoices/${sale.id}`);
  await services.getByText("$2,300.00").first().waitFor();
  assert.equal(await page.getByRole("combobox", { name: "Billing", exact: true }).count(), 0);
  await shot("8-invoice");
  await small("8-invoice");
} catch (e) {
  failed = e;
  await page.screenshot({ path: `${out}/failed.png` });
}
await browser.close();
if (failed) console.error(failed);
console.log(errors.length ? [...new Set(errors)].join("\n") : failed ? "" : "The quote editor works");
process.exit(failed || errors.length ? 1 : 0);
