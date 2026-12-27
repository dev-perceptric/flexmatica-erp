// Walks variable prices in a real browser: a saved service, the quote, a client who signs on a phone, the numbers of a month for
// several clients at once, and an approval above the maximum. Needs what npm run test:pay needs. Run with:
// node --env-file=.env.local dev/walk-usage.mjs <folder for screenshots>
import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { admin, ana, api, APP, client, connect, fake, get, job, line, paid, rpc, ws } from "../tests/live/kit.mjs";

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
const small = async (name) => { await page.setViewportSize({ width: 360, height: 780 }); await shot(page, `${name}-phone`); await fits(page, name); await page.setViewportSize({ width: 1280, height: 860 }); };
const button = (name, p = page) => p.getByRole("button", { name, exact: true });
const ADS = line({ id: "ads", name: "Ad management", description: "Search and social campaigns, with a report every month.", price: 150000, rate: { kind: "share", of: "ad spend", bp: 1000, most: 500000 } });
const TEXTS = line({ id: "txt", name: "Articles", price: 60000, rate: { kind: "unit", unit: "article", each: 15000, most: 180000 } });
const HELP = line({ id: "hlp", name: "Website support", price: 50000, rate: { kind: "range", most: 90000 } });
const SEO = line({ id: "seo" });
// In the agency's time zone, where the evening is already the next day in UTC.
const day = (n) => new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York" }).format(Date.now() + n * 86_400_000);
async function named(name) {
  const c = await client();
  await rpc(ana, "update_record", { p_type: "company", p_id: c.id, p_key: "name", p_value: name });
  return { ...c, name };
}
let failed = null;
try {
  await connect();
  await fake({ saved: null, hold: false, broken: false });
  await page.goto(`${APP}/login`);
  await page.getByLabel("Email", { exact: true }).fill(ana.email);
  await page.getByLabel("Password").fill("long-enough-password");
  await page.keyboard.press("Enter");
  await page.getByRole("link", { name: "Clients" }).click();

  // A service saved with a variable price.
  await page.goto(`${APP}/settings/services`);
  await button("New service").first().click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Name", { exact: true }).fill("Ad management");
  await dialog.getByRole("radio", { name: "Variable price" }).click();
  await dialog.getByLabel("Price type").click();
  await page.getByRole("option", { name: "Percentage" }).click();
  await dialog.getByLabel("Monthly minimum").fill("1500");
  await dialog.getByLabel("Monthly maximum").fill("1000");
  await dialog.getByText("Maximum above the minimum required").waitFor();
  await shot(page, "1-service-low");
  await dialog.getByLabel("Monthly maximum").fill("5000");
  await dialog.getByLabel("Name", { exact: true }).click();
  await shot(page, "1-service");
  await small("1-service");
  await dialog.getByRole("button", { name: "Save" }).click();
  await page.getByText("10% of ad spend").waitFor();
  await shot(page, "2-services");
  await small("2-services");

  // On a quote: the saved one, and one typed by hand.
  const c = await named("Harbor Law");
  const [q] = (await api(ana, "POST", "quotes?select=id,token", { workspace_id: ws, company_id: c.id, contact_id: c.who, title: "Growth plan", lines: [SEO], tax_bp: 825 })).data;
  await page.goto(`${APP}/quotes/${q.id}`);
  await button("Add service").first().click();
  await page.getByRole("menuitem", { name: /Ad management/ }).click();
  await button("Add service").first().click();
  await page.getByRole("menuitem", { name: "Custom service" }).click();
  await page.keyboard.type("Articles");
  await page.getByRole("combobox", { name: "Billing", exact: true }).last().click();
  await page.getByRole("option", { name: "Variable" }).click();
  await shot(page, "3-quote-empty");
  await page.getByLabel("Unit price").fill("150");
  await page.getByLabel("Unit", { exact: true }).fill("article");
  await page.getByLabel("Monthly minimum").last().fill("600");
  await page.getByLabel("Monthly maximum").last().fill("1800");
  await page.getByLabel("Unit", { exact: true }).click();
  await shot(page, "4-quote");
  await small("4-quote");
  await page.waitForTimeout(1200);
  await page.getByRole("button", { name: /^(Send|Send quote|Review and send)$/ }).first().click();
  await shot(page, "5-send");

  await phone.goto(`${APP}/q/${q.token}`);
  await phone.getByText("Monthly minimum").first().waitFor();
  await shot(phone, "6-client-quote", true);
  await fits(phone, "the client's quote");
  await phone.setViewportSize({ width: 1280, height: 860 });
  await shot(phone, "6-client-quote-desk");
  await phone.setViewportSize({ width: 360, height: 780 });
  writeFileSync(`${out}/quote.pdf`, Buffer.from(await (await fetch(`${APP}/q/${q.token}/pdf`)).arrayBuffer()));

  // Three packages, two of them with a variable price.
  const packs = [["Basic", false], ["Standard", true], ["Premium", false]].map(([name, best], i) => ({ id: `p${i}`, name, text: "", best }));
  const k = await named("Cedar Point Physiotherapy");
  const inPack = (l, i, id) => ({ ...l, id, optional: true, picked: i === 1, package: `p${i}` });
  const [pq] = (await api(ana, "POST", "quotes?select=id,token", { workspace_id: ws, company_id: k.id, contact_id: k.who, title: "Ads", packages: packs, lines: [inPack(SEO, 0, "a"), inPack(SEO, 1, "b"), inPack(ADS, 1, "c"), inPack(SEO, 2, "d"), inPack(ADS, 2, "e"), inPack(TEXTS, 2, "f")] })).data;
  assert.ok((await rpc(ana, "quote_send", { p_id: pq.id })).ok);
  await phone.goto(`${APP}/q/${pq.token}`);
  await phone.getByText("Recommended").first().waitFor();
  await phone.setViewportSize({ width: 1280, height: 860 });
  await shot(phone, "7-packages-desk");
  await phone.setViewportSize({ width: 360, height: 780 });
  await shot(phone, "7-packages", true);

  // A month later, for several clients.
  const all = await Promise.all([["Harbor Law LLP", [SEO, ADS]], ["Northwind Dental", [TEXTS]], ["Summit Roofing", [TEXTS, HELP]], ["Blue Fern Yoga", [ADS]]].map(async ([name, lines]) => { const x = await named(name); await paid(x, { lines, tax_bp: name === "Blue Fern Yoga" ? 825 : 0 }); return x; }));
  for (const [i, x] of all.entries()) {
    await api(admin, "PATCH", `billing?company_id=eq.${x.id}`, { next_on: day(i === 3 ? 16 : 3), anchor: Number(day(i === 3 ? 16 : 3).slice(8)) });
    await api(admin, "PATCH", `usages?company_id=eq.${x.id}`, { from_on: day(i === 3 ? -15 : -28), to_on: day(i === 3 ? 15 : 2) });
  }
  await page.goto(`${APP}/`);
  await page.getByText("Amount required").first().waitFor();
  await shot(page, "8-home");
  await small("8-home");
  await page.getByRole("button", { name: /^Enter amounts/ }).first().click();
  await page.getByText("Ready to enter").waitFor();
  await shot(page, "9-amounts");
  await small("9-amounts");
  const field = (what) => page.getByLabel(what);
  await field(/ad spend, Ad management, Harbor Law LLP/).fill("24000");
  await field(/Quantity, Articles, Northwind Dental/).fill("3");
  await field(/Quantity, Articles, Summit Roofing/).fill("20");
  await field(/Final amount, Website support, Summit/).fill("7x");
  await page.getByText("Number required").waitFor();
  assert.ok(await button("Confirm amounts").isDisabled());
  await field(/Final amount, Website support, Summit/).fill("750");
  await page.getByRole("radio", { name: "Request approval" }).click();
  await shot(page, "10-filled");
  await small("10-filled");
  await button("Confirm amounts").click();
  await shot(page, "11-confirm");
  await page.getByRole("dialog").getByRole("button", { name: "Confirm" }).click();
  await page.getByText("Scheduled charges").waitFor();
  await shot(page, "12-after");
  await small("12-after");

  // The client who's asked for more.
  const summit = all[2];
  const { token } = (await get(`billing?company_id=eq.${summit.id}&select=token`))[0];
  await phone.goto(`${APP}/b/${token}`);
  await phone.getByText("Amount above the maximum").waitFor();
  await shot(phone, "13-bill", true);
  await phone.getByRole("button", { name: "Approve" }).scrollIntoViewIfNeeded();
  await shot(phone, "13-bill-ask");
  await fits(phone, "the client's bill");
  await phone.setViewportSize({ width: 1280, height: 860 });
  await shot(phone, "13-bill-desk");
  await phone.setViewportSize({ width: 360, height: 780 });
  await button("Approve", phone).click();
  await phone.getByText("Full name required").waitFor();
  await phone.getByLabel("Full name").fill("Ana Ruiz");
  await button("Approve", phone).click();
  await phone.getByText("Upcoming charges").waitFor();
  await shot(phone, "14-bill-approved", true);

  await page.goto(`${APP}/clients/${summit.id}/billing`);
  await page.getByText("Approved by the client").waitFor();
  await shot(page, "15-client");
  await page.getByText("Variable amounts").scrollIntoViewIfNeeded();
  await small("15-client");
  await page.goto(`${APP}/clients/${all[3].id}/billing`);
  await page.getByText("Current period").or(page.getByLabel(/ad spend, Ad management/)).first().waitFor();
  await shot(page, "16-client-open");

  assert.ok((await job(`${day(3)}T15:00:00Z`)).ok);
  const [inv] = await get(`invoices?company_id=eq.${summit.id}&select=token,number,amount&order=number.desc&limit=1`);
  writeFileSync(`${out}/invoice.pdf`, Buffer.from(await (await fetch(`${APP}/i/${inv.token}`)).arrayBuffer()));
  await page.goto(`${APP}/payments`);
  await button("Variable amounts").waitFor();
  await shot(page, "17-payments");
} catch (e) {
  failed = e;
  await shot(page, "failed").catch(() => {});
  await shot(phone, "failed-client").catch(() => {});
}
await browser.close();
if (failed) throw failed;
assert.deepEqual(errors, []);
console.log("Variable prices work");
