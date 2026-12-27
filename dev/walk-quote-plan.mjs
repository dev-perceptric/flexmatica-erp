// Walks a quote with a payment plan from both sides, in a real browser: a retainer and a website in three payments, with a
// written contract, signed and paid, then followed to its invoice. Needs npm run db:reset, the app, npm run stripe and
// npm run mail. Run with: node --env-file=.env.local dev/walk-quote-plan.mjs <folder for the pictures>
import { createRequire } from "node:module";
import assert from "node:assert/strict";
import { ana as sam, client, connect, ws } from "../tests/live/kit.mjs";
const { chromium } = createRequire("/")("playwright");
const out = process.argv[2] ?? ".";
const base = process.env.APP ?? "http://127.0.0.1:3000";
const { REST_URL, SUPABASE_SECRET_KEY: secret } = process.env;
const browser = await chromium.launch();
const problems = [];
const open = async (width, height = 900) => {
  const page = await (await browser.newContext({ acceptDownloads: true, viewport: { width, height } })).newPage();
  page.setDefaultTimeout(12_000);
  page.on("pageerror", (e) => problems.push(`page: ${e.message}`));
  page.on("console", (m) => m.type() === "error" && !/favicon/.test(m.location().url) && problems.push(`console: ${m.text()}`));
  page.on("response", (r) => r.status() >= 400 && !/favicon/.test(r.url()) && problems.push(`${r.status()} ${r.url().slice(0, 160)}`));
  return page;
};
const page = await open(1470);
const button = (name, p = page) => p.getByRole("button", { name, exact: true });
const fits = async (p, where) => {
  const wide = await p.evaluate(() => [...document.querySelectorAll("body *")].filter((e) => { const r = e.getBoundingClientRect(); return r.width && r.right > innerWidth + 1 && !e.closest("[aria-hidden],[role=navigation],nav,table,[data-scroll]"); }).slice(0, 3).map((e) => e.outerHTML.slice(0, 160)));
  if (wide.length) problems.push(`${where} runs off the side: ${wide.join(" | ")}`);
};
const shot = async (p, name) => { await p.waitForTimeout(450); await fits(p, name); await p.screenshot({ path: `${out}/${name}.png` }); };
/** The same screen on a phone. */
const both = async (p, name, see) => { const size = p.viewportSize(); if (see) await see.scrollIntoViewIfNeeded(); await shot(p, name); await p.setViewportSize({ width: 390, height: 844 }); if (see) await see.scrollIntoViewIfNeeded(); await shot(p, `${name}-phone`); await p.setViewportSize(size); };
const admin = async (path, method, body) => {
  const r = await fetch(`${REST_URL}/${path}`, { method, headers: { "Content-Type": "application/json", apikey: secret, Authorization: `Bearer ${secret}`, Prefer: "return=representation" }, body: body && JSON.stringify(body) });
  assert.ok(r.ok, `${path}: ${r.ok ? "" : await r.text()}`);
  return r.json();
};
const pdf = async (p, name) => { const [d] = await Promise.all([p.waitForEvent("download"), button("Download PDF", p).first().click()]); await d.saveAs(`${out}/${name}.pdf`); };
const pick = async (label, option) => { await page.getByLabel(label, { exact: true }).click(); await page.getByRole("option", { name: option }).first().click(); };
let failed = false;
try {
  await connect();
  const c = await client();
  const company = { id: c.id };
  await admin(`companies?id=eq.${c.id}`, "PATCH", { name: "Northwind Dental" });
  await page.goto(`${base}/login`);
  await page.getByLabel("Email", { exact: true }).fill(sam.email);
  await page.getByLabel("Password").fill("long-enough-password");
  await page.keyboard.press("Enter");
  await page.getByRole("link", { name: "Contracts" }).waitFor();
  const [deal] = await admin("contracts", "POST", { workspace_id: ws, name: "Service agreement", body: "## Services\nThe agency does the work in the quote.\n\n## Fees and payment\nThe one-time total of {{once}} is paid as follows: {{schedule}}." });
  await admin(`workspaces?id=eq.${ws}`, "PATCH", { signer: { name: "Sam Lee", title: "Founder", mark: "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==" } });
  const line = (id, name, price, more = {}) => ({ id, name, description: "", qty: 1, price, every: "month", optional: false, picked: false, ...more });
  const [quote] = await admin("quotes", "POST", { workspace_id: ws, company_id: company.id, contact_id: c.who, contract_id: deal.id, title: "Website and SEO", intro: "A new site, then steady growth.", lines: [line("a", "SEO retainer", 180000), line("b", "Website", 1000000, { every: "once" }), line("c", "Copywriting", 200000, { every: "once", optional: true })] });

  await page.goto(`${base}/quotes/${quote.id}`);
  const schedule = page.getByRole("region", { name: "One-time payment schedule" });
  await schedule.scrollIntoViewIfNeeded();
  await shot(page, "a0-full");
  await page.locator("button[role=radio]").filter({ hasText: /^Payment plan$/ }).click();
  await page.getByText("$5,000.00").first().waitFor();
  await both(page, "a1-half", schedule);
  await pick("Template", "Milestones");
  await page.getByLabel("Name of payment 2").fill("Design approved");
  await page.getByLabel("Name of payment 3").fill("Launch");
  await pick("Due time of Design approved", /^After 30 days/);
  await both(page, "a2-three", schedule);
  // The kept plan comes back.
  await page.locator("button[role=radio]").filter({ hasText: /^Full amount$/ }).click();
  await page.locator("button[role=radio]").filter({ hasText: /^Payment plan$/ }).click();
  assert.equal(await page.getByLabel("Name of payment 3").inputValue(), "Launch");
  // An amount above the total can't go out.
  await pick("Share of Deposit", /Fixed amount/);
  await page.getByLabel("Amount of Deposit").fill("20000");
  await page.keyboard.press("Tab");
  await button("Send").click();
  await page.getByText("Payments above the total").waitFor();
  await shot(page, "a3-above");
  await page.getByLabel("Amount of Deposit").fill("4000");
  await page.keyboard.press("Tab");
  await page.getByRole("navigation", { name: "Quote" }).getByRole("button", { name: "Contract" }).click();
  await page.getByText("$4,000.00 at signing, $3,000.00 30 days after the first payment and $3,000.00 when the work is complete").first().waitFor();
  await both(page, "a4-contract");
  await page.waitForTimeout(900);
  await button("Send").click();
  const dialog = page.getByRole("dialog");
  const link = (await dialog.getByText(/\/q\/[0-9a-f]{64}/).innerText()).trim();
  await dialog.getByRole("button", { name: "Close", exact: true }).click();
  await dialog.waitFor({ state: "detached" });
  await both(page, "b1-sent");

  const desk = await open(1366, 900);
  await desk.goto(link);
  await desk.getByText("$10,000.00 one-time in 3 payments").waitFor();
  await both(desk, "c1-client", desk.getByRole("region", { name: "Payment plan" }));
  await pdf(desk, "open");
  await desk.getByRole("checkbox", { name: "Add Copywriting" }).click();
  await desk.getByText("$12,000.00 one-time in 3 payments").waitFor();
  await desk.getByText("$4,400.00").waitFor();
  await button("Continue", desk).click();
  await desk.getByText("New monthly total").or(desk.getByText("Monthly payment")).first().waitFor();
  await both(desk, "c2-sign");
  await desk.getByLabel("Full name", { exact: true }).fill("Ana Ruiz");
  await desk.getByRole("radiogroup", { name: "Signature style" }).getByRole("radio").nth(1).click();
  await desk.getByRole("checkbox").last().click();
  await button("Sign quote", desk).click();
  await desk.getByRole("heading", { name: "Payment", exact: true }).waitFor();
  await desk.getByText("Due today").waitFor();
  await both(desk, "c3-pay");
  await desk.getByRole("button", { name: /^Pay \$5,800\.00$/ }).click();
  await desk.locator("input[name=card]").fill("4242424242424242");
  await desk.locator("button").first().click();
  await desk.getByRole("heading", { name: "Payment complete" }).waitFor({ timeout: 20000 });
  await both(desk, "c4-done");
  await pdf(desk, "signed");
  await desk.getByRole("button", { name: "Payment plan", exact: true }).click();
  await desk.waitForURL(/\/p\//);
  await desk.getByText("Design approved").first().waitFor();
  await both(desk, "c5-invoice");

  await page.reload();
  await page.getByText("Payment plan, 1 of 3 paid").waitFor();
  await both(page, "d1-signed", page.getByText("Payment plan, 1 of 3 paid"));
  await page.getByRole("button", { name: /^Invoice \d+$/ }).click();
  await page.getByText("1 of 3 paid").first().waitFor();
  await both(page, "d2-invoice");
  await button("Mark complete").click();
  await page.getByRole("dialog").getByRole("button").last().click();
  await page.getByText("2 of 3 paid").first().waitFor();
  await page.goto(`${base}/invoices`);
  await page.getByText("Payment plan").first().waitFor();
  await both(page, "d3-list");
  await page.goto(`${base}/clients/${company.id}/billing`);
  await page.getByText("SEO retainer").first().waitFor();
  await both(page, "d4-billing");
  await page.goto(`${base}/quotes/${quote.id}`);
  await button("More actions").click();
  await page.getByRole("menuitem", { name: "Duplicate" }).click();
  await page.waitForURL((u) => !u.pathname.endsWith(quote.id));
  await page.getByLabel("Name of payment 3").waitFor();
} catch (e) {
  failed = true;
  console.error(e);
  await page.screenshot({ path: `${out}/failed.png` });
  for (const [i, c] of browser.contexts().entries()) for (const p of c.pages()) await p.screenshot({ path: `${out}/failed-${i}.png` });
}
await browser.close();
if (problems.length) console.error([...new Set(problems)].join("\n"));
console.log(failed || problems.length ? "problems" : "walk done");
process.exit(failed || problems.length ? 1 : 0);
