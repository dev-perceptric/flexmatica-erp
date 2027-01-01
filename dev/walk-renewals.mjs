// Walks price increases and a renewal in a real browser: many clients at once, a client's yes on a phone, and a renewal from
// Home to signed. Needs what npm run test:pay needs. Run with:
// node --env-file=.env.local dev/walk-renewals.mjs <folder for screenshots>
import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import { createRequire } from "node:module";
import { admin, ana, api, APP, client, connect, fake, get, line, paid, rpc } from "../tests/live/kit.mjs";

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
/** The same page at phone width. */
const small = async (name) => { await page.setViewportSize({ width: 360, height: 780 }); await shot(page, `${name}-phone`); await fits(page, name); await page.setViewportSize({ width: 1280, height: 860 }); };
const button = (name, p = page) => p.getByRole("button", { name, exact: true });
const days = (n) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10);
// The second one is charged once more before the new prices start.
const due = (i) => (i === 1 ? days(1) : days(6 + i));
const NAMES = ["Harbor Law", "Northwind Dental", "Summit Roofing", "Blue Fern Yoga", "Oak & Iron Kitchens", "Cedar Point Physiotherapy and Sports Rehabilitation"];
let failed = null;
try {
  await connect();
  await fake({ saved: null, hold: false, broken: false });
  const all = [];
  for (const [i, name] of NAMES.entries()) {
    const c = await client();
    await rpc(ana, "update_record", { p_type: "company", p_id: c.id, p_key: "name", p_value: name });
    const lines = [line({ price: 120000 + i * 15500 }), ...(i % 2 ? [line({ id: "b", name: "Link building", price: 45000 })] : [])];
    c.quote = await paid(c, { lines, tax_bp: i === 1 ? 825 : 0, min_months: 6, yearly_bp: i === 3 ? 1000 : 0 });
    c.lines = lines;
    await api(admin, "PATCH", `billing?company_id=eq.${c.id}`, { next_on: due(i), anchor: Number(due(i).slice(8)), ...(i < 2 ? { min_until: days(20 + i * 9) } : {}) });
    if (i === 3) await api(admin, "PATCH", `billing_parts?company_id=eq.${c.id}`, { raise_on: days(75) });
    all.push(c);
  }
  await rpc(ana, "billing_price", { p_quote: all[5].quote.id, p_line: "b", p_price: 50000 });

  await page.goto(`${APP}/login`);
  await page.getByLabel("Email", { exact: true }).fill(ana.email);
  await page.getByLabel("Password").fill("long-enough-password");
  await page.keyboard.press("Enter");
  await page.getByRole("link", { name: "Clients" }).click();
  await page.getByText("Harbor Law").first().waitFor();
  await page.getByRole("checkbox", { name: "Select all" }).first().click();
  await shot(page, "1-clients");
  await button("Increase prices").click();
  await page.waitForURL(/increases\/new$/);
  await page.getByText("4 of 5 included").waitFor();
  // The start is the 1st of next month. When that's tomorrow, the second client's payment falls on it, so it moves a month.
  if (days(1).endsWith("-01")) {
    await button("Effective from").click();
    await button("Next month").click();
    await page.getByRole("dialog").getByRole("button", { name: /\b1\b/ }).first().click();
  }
  await page.getByLabel("Percentage", { exact: true }).fill("5");
  await page.getByText("Price change already pending").waitFor();
  await shot(page, "2-preview");
  await small("2-preview");
  // One price of its own, and one client left out.
  await page.getByLabel("New price of SEO retainer, Harbor Law").click();
  await page.waitForTimeout(80);
  await page.keyboard.type("1400");
  await page.getByText(/^Yearly increase of 10% on/).waitFor();
  await page.getByRole("checkbox", { name: "Include Blue Fern Yoga" }).click();
  await page.getByText("Move their yearly increase to a year after this one").scrollIntoViewIfNeeded();
  await shot(page, "3-yearly");
  await page.getByRole("checkbox", { name: "Include Blue Fern Yoga" }).click();
  await page.getByText("4 clients", { exact: true }).waitFor();
  await shot(page, "3-changed");
  await button("Request approval").click();
  await shot(page, "4-confirm");
  await page.getByRole("dialog").getByRole("button", { name: "Request approval" }).click();
  await page.waitForURL(/increases$/);
  await button("Remind 5 pending").waitFor();
  await shot(page, "5-increases");
  await small("5-increases");
  assert.deepEqual((await get(`billing_changes?company_id=eq.${all[0].id}&select=price`)).map((x) => x.price), [140000]);

  // The client says yes on a phone, with two services in one change.
  const { token } = (await get(`billing?company_id=eq.${all[1].id}&select=token`))[0];
  await phone.goto(`${APP}/b/${token}`);
  await phone.getByRole("heading", { name: "Price change" }).waitFor();
  await shot(phone, "6-client");
  await fits(phone, "client page");
  await phone.getByLabel("Full name").fill("Dana Reyes");
  await button("Approve", phone).click();
  await phone.getByText("Approved price change").waitFor();
  await shot(phone, "7-client-approved");
  await page.goto(`${APP}/clients/${all[1].id}/billing`);
  await page.getByText(/^\$1,423\.00 from/).waitFor();
  await shot(page, "8-billing");
  await small("8-billing");

  // Another one says no, with a reason.
  const no = (await get(`billing?company_id=eq.${all[2].id}&select=token`))[0];
  await phone.goto(`${APP}/b/${no.token}`);
  await button("Decline", phone).click();
  await phone.getByLabel("Reason", { exact: true }).fill("Too much for this year");
  await shot(phone, "8-client-declines");
  await fits(phone, "declining");
  await button("Confirm decline", phone).click();
  await phone.getByRole("heading", { name: "Price change" }).waitFor({ state: "detached" });

  // A renewal from Home.
  await page.getByRole("link", { name: "Home" }).click();
  await page.getByRole("button", { name: "Renew, Harbor Law" }).scrollIntoViewIfNeeded();
  await page.getByText("Increase declined").waitFor();
  await shot(page, "9-home");
  await small("9-home");
  await page.getByRole("button", { name: "Renew, Harbor Law" }).click();
  await page.getByRole("dialog").getByLabel("Percentage", { exact: true }).fill("10");
  await button("Create renewal").and(page.locator(":enabled")).waitFor();
  await shot(page, "10-renew");
  await small("10-renew");
  await button("Create renewal").click();
  await page.waitForURL(/\/quotes\//);
  await page.getByText("Renewal: SEO").first().waitFor();
  await page.getByText("Replaces", { exact: true }).scrollIntoViewIfNeeded();
  await shot(page, "11-draft");
  await small("11-draft");
  const q = (await get(`quotes?company_id=eq.${all[0].id}&renews=not.is.null&select=id,token`))[0];
  await api(ana, "PATCH", `quotes?id=eq.${q.id}`, { yearly_bp: 300 });
  assert.ok((await rpc(ana, "quote_send", { p_id: q.id })).ok);
  await phone.goto(`${APP}/q/${q.token}`);
  await phone.getByText("Replaces current services").scrollIntoViewIfNeeded();
  await shot(phone, "12-quote");
  await fits(phone, "quote");
  await page.goto(`${APP}/settings/services`);
  await page.getByText("Weekly summary").scrollIntoViewIfNeeded();
  await shot(page, "13-settings");
} catch (e) {
  failed = e;
  await shot(page, "failed").catch(() => {});
  await shot(phone, "failed-client").catch(() => {});
}
await browser.close();
if (failed) throw failed;
assert.deepEqual(errors, []);
console.log("Price increases and renewals work");
