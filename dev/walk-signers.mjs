// Walks contracts without a quote, a second signer and the business details on an invoice, from both sides, in a real
// browser. Needs npm run db:reset, the app, npm run stripe and npm run mail. Run with:
// node --env-file=.env.local dev/walk-signers.mjs <folder for the pictures>
import { createRequire } from "node:module";
import assert from "node:assert/strict";
import { PDFDocument, StandardFonts } from "pdf-lib";
const { chromium } = createRequire("/")("playwright");
const out = process.argv[2] ?? ".";
const base = process.env.APP ?? "http://localhost:3000";
const { REST_URL, SUPABASE_SECRET_KEY: secret } = process.env;
const browser = await chromium.launch();
const problems = [];
const open = async (width, height = 900, more = {}) => {
  const page = await (await browser.newContext({ acceptDownloads: true, viewport: { width, height }, ...more })).newPage();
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
const both = async (p, name) => { const size = p.viewportSize(); await shot(p, name); await p.setViewportSize({ width: 390, height: 844 }); await shot(p, `${name}-phone`); await p.setViewportSize(size); };
const admin = async (path, method, body) => {
  const r = await fetch(`${REST_URL}/${path}`, { method, headers: { "Content-Type": "application/json", apikey: secret, Authorization: `Bearer ${secret}`, Prefer: "return=representation" }, body: body && JSON.stringify(body) });
  assert.ok(r.ok, `${path}: ${r.ok ? "" : await r.text()}`);
  return r.json();
};
const pick = async (name, option) => { await page.getByRole("combobox", { name, exact: true }).click(); await page.getByRole("option", { name: option }).click(); };
const saved = () => page.getByText("Saved", { exact: true }).waitFor();
const save = async (p, name) => { const [d] = await Promise.all([p.waitForEvent("download"), button("Download PDF", p).first().click()]); await d.saveAs(`${out}/${name}.pdf`); };
/** The address of the page a client gets, from the dialog after sending. */
const send = async () => {
  await button("Send").click();
  const dialog = page.getByRole("dialog");
  const link = await dialog.getByText(/\/[sq]\/[0-9a-f]{64}/).innerText();
  await shot(page, `sent-${link.includes("/s/") ? "contract" : "quote"}`);
  await dialog.getByRole("button", { name: "Close", exact: true }).click();
  await dialog.waitFor({ state: "detached" });
  return link.trim();
};
const sign = async (p, name) => {
  await button("Continue", p).click();
  await p.getByLabel("Full name", { exact: true }).fill(name);
  await p.getByRole("radiogroup", { name: "Signature style" }).getByRole("radio").nth(1).click();
  await p.getByRole("checkbox").last().click();
};
let failed = false;
try {
  await page.goto(`${base}/login`);
  await button("Create an account").click();
  await page.getByLabel("Email", { exact: true }).fill(`sam.lee@signers${Date.now() % 1e7}.test`);
  await page.getByLabel("Password").fill("long-enough-password");
  await button("Create account").click();
  await page.getByRole("radio", { name: "Founder" }).click();
  await button("Continue").click();
  await page.getByRole("heading", { name: "Agency size" }).waitFor();
  await button("Skip").click();
  await page.getByLabel("Agency name").fill("Bright Search");
  await page.getByLabel("Country").click();
  await page.keyboard.type("united st");
  await page.keyboard.press("Enter");
  await page.getByLabel("Website").fill("");
  await button("Continue").click();
  await button("Finish later").click();
  await page.getByRole("link", { name: "Contracts" }).waitFor();
  const ws = await page.evaluate(() => localStorage.getItem("flexmatica:workspace"));
  await admin("stripe_accounts", "POST", { workspace_id: ws, account_id: `acct_w${Date.now()}`, charges_enabled: true });
  await admin(`workspaces?id=eq.${ws}`, "PATCH", { brand: { colors: { primary: "#1d4ed8", accent: "#f59e0b" }, fonts: { heading: "Inter", body: "Inter" }, radius: 10, about: "", style: "modern" } });
  const [company] = await admin("companies", "POST", { workspace_id: ws, name: "Northwind Dental", status: "active" });
  const [ana] = await admin("contacts", "POST", ["Ana Ruiz", "Bo Chen"].map((name) => ({ workspace_id: ws, company_id: company.id, name, email: `${name.split(" ")[0].toLowerCase()}${Date.now()}@northwind.example` })));
  await admin("contracts", "POST", { workspace_id: ws, name: "Confidentiality agreement", body: "## Purpose\n{{client}} and {{agency}} plan to share information about a possible project. **Sample text for testing only.**\n\n## Confidential information\nSample text for testing only.\n- Business plans\n- Customer data\n\n## Term\nSample text for testing only. Dated {{date}}." });
  await admin("contracts", "POST", { workspace_id: ws, name: "Service agreement", body: "## Fees\n{{monthly}} per month. Sample text for testing only.", is_default: true });
  await page.reload();

  // Invoice details: the agency's in Settings, the client's on its page.
  await page.goto(`${base}/settings`);
  await button("Add details").click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Business name").fill("Bright Search LLC");
  await dialog.getByLabel("Address").fill("120 Market Street, Suite 400\nSan Francisco, CA 94105\nUnited States");
  await dialog.getByLabel("EIN").fill("12-3456789");
  await shot(page, "a1-details-form");
  await dialog.getByRole("button", { name: "Save", exact: true }).click();
  await page.getByText("EIN: 12-3456789").or(page.getByText("12-3456789")).first().waitFor();
  await both(page, "a2-settings");

  // A contract without a quote.
  await page.goto(`${base}/contracts`);
  await page.getByRole("button", { name: "New contract" }).first().click();
  await dialog.getByRole("combobox").first().waitFor();
  await shot(page, "b1-new-contract");
  await page.keyboard.press("Escape");
  await page.goto(`${base}/clients/${company.id}/contracts`);
  await page.getByRole("button", { name: "New contract" }).first().click();
  await dialog.getByText("Northwind Dental").waitFor();
  await dialog.getByRole("combobox", { name: "Document" }).click();
  assert.equal(await page.getByRole("option", { name: "Service agreement" }).count(), 0, "a contract with prices needs a quote");
  await page.getByRole("option", { name: /Confidentiality agreement/ }).click();
  await shot(page, "b2-new-contract-client");
  await dialog.getByRole("button", { name: "Create contract" }).click();
  await page.waitForURL(/contracts\/sign\/[0-9a-f-]{36}/);
  await page.getByRole("combobox", { name: "Signatory", exact: true }).waitFor();
  await pick("Signatory", /Ana Ruiz/);
  await pick("Second signatory", /Bo Chen/);
  await saved();
  await both(page, "b3-editor");
  const alone = await send();

  await both(page, "b4-sent");
  const desk = await open(1366, 860);
  await desk.goto(alone);
  await desk.getByRole("heading", { name: "Purpose" }).waitFor();
  await both(desk, "b5-client");
  await sign(desk, "Ana Ruiz");
  await both(desk, "b6-client-sign");
  await button("Sign contract", desk).click();
  await desk.getByRole("heading", { name: "Signature complete" }).waitFor();
  await desk.getByText("Pending, Bo Chen").waitFor();
  await both(desk, "b7-first-done");
  await page.reload();
  await page.getByText("Partly signed").first().waitFor();
  await both(page, "b8-partly");
  const token2 = (await admin(`agreements?workspace_id=eq.${ws}&select=token2`, "GET"))[0].token2;
  const second = await open(1366, 860);
  await second.goto(`${base}/s/${token2}`);
  await second.getByRole("heading", { name: "Purpose" }).waitFor();
  await sign(second, "Bo Chen");
  await both(second, "b9-second-sign");
  await button("Sign contract", second).click();
  await second.getByRole("heading", { name: "Signature complete" }).waitFor();
  await both(second, "b10-second-done");
  await save(second, "contract");
  await page.reload();
  await page.getByText("Second signature").first().waitFor();
  await both(page, "b11-signed");

  // The agency's own PDF, for one person.
  const pdf = await PDFDocument.create();
  const font = await pdf.embedFont(StandardFonts.TimesRoman);
  const sheet = pdf.addPage([612, 792]);
  sheet.drawText("Mutual Agreement (sample for testing)", { x: 72, y: 700, size: 18, font });
  for (const [x, who] of [[72, "AGENCY"], [330, "CLIENT"]]) [who, "Signature: ______________________", "Name: _________________________", "Date: __________________________"].forEach((t, i) => sheet.drawText(t, { x, y: 600 - i * 34, size: 11, font }));
  await page.goto(`${base}/clients/${company.id}/contracts`);
  await page.getByRole("button", { name: "New contract" }).first().click();
  await page.getByLabel("Contract PDF").setInputFiles({ name: "mutual_agreement.pdf", mimeType: "application/pdf", buffer: Buffer.from(await pdf.save()) });
  await dialog.getByRole("combobox", { name: "Document" }).getByText("mutual agreement").waitFor();
  await dialog.getByRole("button", { name: "Create contract" }).click();
  await page.waitForURL(/contracts\/sign\//);
  await page.locator("[data-page='1'][data-drawn]").waitFor();
  await both(page, "c1-pdf-editor");
  await button("Send").click();
  await page.getByText("Signatory with an email address required").or(page.getByText("Agency signature required")).first().waitFor();
  await page.goto(`${base}/contracts`);
  await page.getByText("Confidentiality agreement").first().waitFor();
  await both(page, "c2-list");

  // A quote that two people sign.
  const [quote] = await admin("quotes", "POST", { workspace_id: ws, company_id: company.id, contact_id: ana.id, title: "SEO retainer", lines: [{ id: "a", name: "SEO retainer", description: "", qty: 1, price: 180000, every: "month", optional: false, picked: false }] });
  await page.goto(`${base}/quotes/${quote.id}`);
  await button("Add second signatory").click();
  await pick("Second signatory", /Bo Chen/);
  await saved();
  await both(page, "d1-quote-editor");
  const link = await send();
  await desk.goto(link);
  await button("Continue", desk).waitFor();
  await sign(desk, "Ana Ruiz");
  await button("Sign quote", desk).click();
  await desk.getByRole("heading", { name: "Signature complete" }).waitFor();
  await both(desk, "d2-quote-first");
  await page.reload();
  await page.getByText("Partly signed").first().waitFor();
  await both(page, "d3-quote-partly");
  const [{ token2: next }] = await admin(`quotes?id=eq.${quote.id}&select=token2`, "GET");
  await second.goto(`${base}/q/${next}`);
  await button("Continue", second).waitFor();
  await both(second, "d4-quote-second");
  await sign(second, "Bo Chen");
  await second.getByText("First signature").waitFor();
  await shot(second, "d5-quote-second-sign");
  await button("Sign quote", second).click();
  await second.getByRole("heading", { name: "Signature complete" }).waitFor();
  await both(second, "d6-quote-second-done");
  await desk.reload();
  await desk.waitForTimeout(800);
  await shot(desk, "d7-quote-first-pays");
  await page.reload();
  await page.getByText("Second signature").first().waitFor();
  await shot(page, "d8-quote-signed");
  await page.goto(`${base}/quotes`);
  await page.getByText("SEO retainer").first().waitFor();
  await shot(page, "d9-quotes");

  // The invoice with both businesses on it.
  await admin(`companies?id=eq.${company.id}`, "PATCH", { bill_name: "Northwind Dental Group, Inc.", bill_address: "88 Pine Avenue\nPortland, OR 97204\nUnited States" });
  const [sale] = await admin("sales", "POST", { workspace_id: ws, company_id: company.id, contact_id: ana.id, lines: [{ id: "a", name: "Site audit", description: "Full technical review", qty: 1, price: 90000, every: "once", optional: false, picked: false }] });
  await page.goto(`${base}/invoices/${sale.id}`);
  await page.getByText("Northwind Dental Group, Inc.").first().waitFor();
  await both(page, "e1-invoice-editor");
  await button("Send").click();
  await dialog.getByText(/\/p\//).waitFor();
  const bill = (await dialog.getByText(/\/p\//).innerText()).trim();
  await desk.goto(bill);
  await desk.getByText("Bright Search LLC").first().waitFor();
  await both(desk, "e2-invoice-client");
  await page.goto(`${base}/clients/${company.id}`);
  await page.getByText("Business name").first().waitFor();
  await both(page, "f1-client");
} catch (e) {
  failed = true;
  console.error(e);
  await page.screenshot({ path: `${out}/failed.png` });
}
await browser.close();
console.log(problems.length ? [...new Set(problems)].join("\n") : "No problems");
process.exit(failed || problems.length ? 1 : 0);
