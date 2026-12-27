// Walks quarterly and yearly services in a real browser: a saved service, a quote with every way of billing, a yearly package
// beside a monthly one that a client signs on a phone, and a client billed by the month, the quarter and the year.
// Needs what npm run test:pay needs. Run with: node --env-file=.env.local dev/walk-periods.mjs <folder for screenshots>
import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { ana, api, APP, client, connect, fake, get, line, paid, rpc, ws } from "../tests/live/kit.mjs";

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
const phone = watch(await (await browser.newContext({ viewport: { width: 360, height: 780 } })).newPage(), "client");
const shot = async (p, name, full = false) => { await p.waitForTimeout(450); await p.screenshot({ path: `${out}/${name}.png`, fullPage: full }); };
const fits = async (p, what) => assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth && [...document.querySelectorAll("main")].every((m) => m.scrollWidth <= m.clientWidth + 1)), `${what} fits`);
/** The same page at phone width. */
const small = async (name, p = page) => { await p.setViewportSize({ width: 360, height: 780 }); await shot(p, `${name}-phone`); await fits(p, name); await p.setViewportSize({ width: 1280, height: 860 }); };
const wide = async (name) => { await phone.setViewportSize({ width: 1280, height: 860 }); await shot(phone, `${name}-desk`); await phone.setViewportSize({ width: 360, height: 780 }); };
const button = (name, p = page) => p.getByRole("button", { name, exact: true });
const SEO = line({ id: "seo", description: "Technical fixes, content and a report every month." });
const SETUP = line({ id: "set", name: "Setup", price: 50000, every: "once" });
const REVIEW = line({ id: "rev", name: "Strategy review", price: 90000, every: "quarter" });
const HOST = line({ id: "host", name: "Hosting and maintenance", price: 60000, every: "year" });
async function named(name) {
  const c = await client();
  await rpc(ana, "update_record", { p_type: "company", p_id: c.id, p_key: "name", p_value: name });
  return { ...c, name };
}
const quote = async (c, body) => (await api(ana, "POST", "quotes?select=id,token", { workspace_id: ws, company_id: c.id, contact_id: c.who, title: "Growth plan", ...body })).data[0];
let failed = null;
try {
  await connect();
  await fake({ saved: null, hold: false, broken: false });
  await page.goto(`${APP}/login`);
  await page.getByLabel("Email", { exact: true }).fill(ana.email);
  await page.getByLabel("Password").fill("long-enough-password");
  await page.keyboard.press("Enter");
  await page.getByRole("link", { name: "Clients" }).click();

  await page.goto(`${APP}/settings/services`);
  await button("New service").first().click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Name", { exact: true }).fill("Hosting and maintenance");
  await dialog.getByRole("radio", { name: "Yearly" }).click();
  await dialog.getByLabel("Price").last().fill("600");
  await shot(page, "1-service");
  await small("1-service");
  await dialog.getByRole("button", { name: "Save" }).click();
  await page.getByText("$600.00/yr").waitFor();
  await shot(page, "2-services");

  // Every way of billing on one quote.
  const q = await quote(await named("Harbor Law"), { lines: [SEO, SETUP], tax_bp: 825 });
  await page.goto(`${APP}/quotes/${q.id}`);
  await shot(page, "3-quote-start");
  const services = page.getByRole("region", { name: "Services", exact: true });
  await services.getByRole("button", { name: "Add service" }).click();
  await page.getByRole("menuitem", { name: /Hosting/ }).click();
  await services.getByRole("button", { name: "Add service" }).click();
  await page.getByRole("menuitem", { name: "Custom service" }).click();
  await page.keyboard.type("Strategy review");
  await services.getByLabel("Price").last().fill("900");
  await services.getByRole("combobox", { name: "Billing", exact: true }).last().click();
  await page.getByRole("option", { name: "Quarterly" }).click();
  await page.keyboard.press("Tab");
  await page.getByText("$974.25").first().waitFor();
  await shot(page, "4-quote");
  await small("4-quote");
  await page.waitForTimeout(1000);
  assert.ok((await rpc(ana, "quote_send", { p_id: q.id })).ok);
  await phone.goto(`${APP}/q/${q.token}`);
  await phone.getByText("Yearly services").first().waitFor();
  await shot(phone, "5-client-quote", true);
  await fits(phone, "the client's quote");
  await wide("5-client-quote");
  writeFileSync(`${out}/quote.pdf`, Buffer.from(await (await fetch(`${APP}/q/${q.token}/pdf`)).arrayBuffer()));

  // A yearly package from a single price.
  const c = await named("Northwind Dental");
  const slide = (id, layout, heading) => ({ id, layout, heading, text: "", image: "", items: [] });
  const p = await quote(c, { lines: [SEO, SETUP], proposal: [slide("s1", "cover", ""), slide("s2", "pricing", "Pricing")] });
  await page.goto(`${APP}/quotes/${p.id}`);
  await button("Add yearly option").click();
  await dialog.getByLabel("Discount").fill("95");
  await dialog.getByText("Percentage up to 90 required").waitFor();
  await dialog.getByLabel("Discount").fill("10");
  await dialog.getByText("$19,440.00").waitFor();
  await shot(page, "6-yearly-dialog");
  await small("6-yearly-dialog");
  await dialog.getByRole("button", { name: "Add package" }).click();
  await page.getByText("$19,440.00").first().waitFor();
  await shot(page, "7-packages");
  await small("7-packages");
  await page.waitForTimeout(1200);
  await page.reload();
  await page.getByText("$19,440.00").first().waitFor();
  assert.ok((await rpc(ana, "quote_send", { p_id: p.id })).ok);
  await phone.goto(`${APP}/q/${p.token}`);
  await phone.getByText("Saves $2,160.00 per year").first().waitFor();
  await shot(phone, "8-client-packages", true);
  await fits(phone, "the client's packages");
  await wide("8-client-packages");
  await phone.getByRole("radio", { name: "Yearly", exact: true }).last().click();
  await shot(phone, "9-client-picked");
  await button("Continue", phone).last().click();
  await phone.getByLabel("Full name").waitFor();
  await shot(phone, "10-client-sign", true);
  await wide("10-client-sign");
  await phone.getByLabel("Full name").fill("Ana Ruiz");
  await phone.waitForTimeout(500);
  await phone.getByRole("checkbox").last().check();
  await button("Sign quote", phone).click();
  await phone.getByRole("button", { name: /^(Continue to|Pay)/ }).waitFor();
  await shot(phone, "11-client-pay", true);
  await wide("11-client-pay");

  // A client billed all three ways.
  const m = await named("Summit Roofing");
  await paid(m, { lines: [SEO, REVIEW, HOST, SETUP], yearly_bp: 300 });
  await page.goto(`${APP}/clients/${m.id}/billing`);
  await page.getByText("Yearly total").waitFor();
  await shot(page, "12-billing");
  await small("12-billing");
  await button("Price of Hosting and maintenance").click();
  await dialog.getByRole("textbox").fill("720");
  await page.keyboard.press("Tab");
  await shot(page, "13-price");
  await dialog.getByRole("button", { name: "Request approval" }).click();
  await page.getByText(/Approval pending/).waitFor();
  const [{ token }] = await get(`billing?company_id=eq.${m.id}&select=token`);
  await phone.goto(`${APP}/b/${token}`);
  await phone.getByText("New yearly total", { exact: true }).waitFor();
  await shot(phone, "14-bill", true);
  await fits(phone, "the client's bill");
  await wide("14-bill");
  await phone.getByLabel("Full name").fill("Ana Ruiz");
  await button("Approve", phone).click();
  await phone.getByText("Approved price change").or(phone.getByText("$720.00").first()).first().waitFor();
  await shot(phone, "15-bill-approved", true);
  await page.reload();
  await page.getByText("Yearly total").waitFor();
  await button("Billing actions").click();
  await page.getByRole("menuitem", { name: "Renew" }).click();
  await dialog.getByText("Quarterly total").waitFor();
  await dialog.getByRole("textbox", { name: "Percentage" }).fill("5");
  await shot(page, "16-renew");
  await small("16-renew");
  await page.keyboard.press("Escape");
  await button("Billing actions").click();
  await page.getByRole("menuitem", { name: "End billing" }).click();
  await shot(page, "17-end");
  await page.keyboard.press("Escape");
  await page.goto(`${APP}/clients/increases/new`);
  const more = page.getByRole("textbox", { name: "Percentage" });
  await more.fill("5");
  await page.getByText("Strategy review").first().waitFor();
  await shot(page, "18-increase");
  await small("18-increase");
  await page.goto(`${APP}/invoices/scheduled`);
  await page.getByText("Yearly services").first().waitFor();
  await shot(page, "19-scheduled");
  await small("19-scheduled");
  await page.goto(`${APP}/quotes`);
  await page.getByText("Northwind Dental").first().waitFor();
  await shot(page, "20-quotes");
  await page.goto(`${APP}/clients/${m.id}`);
  await page.getByText("Summit Roofing").first().waitFor();
  await shot(page, "21-client");
} catch (e) {
  failed = e;
  await shot(page, "failed").catch(() => {});
  await shot(phone, "failed-client").catch(() => {});
}
await browser.close();
if (failed) throw failed;
assert.deepEqual(errors, []);
console.log("Quarterly and yearly services work");
