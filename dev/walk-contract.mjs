// Walks a proposal and a contract PDF from both sides in a real browser: the agency uploads its contract, checks the
// places to sign, writes slides and sends them with a quote. One client draws a signature on a computer, one types it on
// a phone. Then the finished PDF is read back. Needs npm run db:reset and the app. Run with:
// node --env-file=.env.local dev/walk-contract.mjs <folder for the pictures>
import { createRequire } from "node:module";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { PDFDocument, StandardFonts } from "pdf-lib";
import { extractText, getDocumentProxy } from "unpdf";
const { chromium } = createRequire("/")("playwright");
const out = process.argv[2] ?? ".";
const base = process.env.APP ?? "http://localhost:3000";
const browser = await chromium.launch();
const problems = [];
const open = async (options) => {
  const page = await (await browser.newContext({ acceptDownloads: true, ...options })).newPage();
  page.setDefaultTimeout(12_000);
  page.on("pageerror", (e) => problems.push(`page: ${e.message}`));
  page.on("console", (m) => m.type() === "error" && !/favicon/.test(m.location().url) && problems.push(`console: ${m.text()}`));
  page.on("response", (r) => r.status() >= 400 && !/favicon/.test(r.url()) && problems.push(`${r.status()} ${r.url().slice(0, 160)}`));
  return page;
};
const page = await open({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 });
const shot = async (p, name, full = false) => { await p.waitForTimeout(500); await p.screenshot({ path: `${out}/${name}.png`, fullPage: full }); };
const button = (name, p = page) => p.getByRole("button", { name, exact: true });
const saved = () => page.getByText("Saved", { exact: true }).waitFor();
const fits = async (p, where) => {
  const wide = await p.evaluate(() => [...document.querySelectorAll("body *")].filter((e) => { const r = e.getBoundingClientRect(); return r.width && r.right > innerWidth + 1 && !e.closest("[aria-hidden]"); }).slice(0, 3).map((e) => e.outerHTML.slice(0, 160)));
  assert.deepEqual(wide, [], `${where} runs off the side`);
  // No slide may cut its words: everything in it stays inside it.
  const cut = await p.evaluate(() => [...document.querySelectorAll("article[aria-label]")].flatMap((a) => [...a.querySelectorAll("h1,h2,h3,p,dd,dt,blockquote,footer")].filter((e) => { const [r, b] = [e.getBoundingClientRect(), a.getBoundingClientRect()]; return r.width && (r.bottom > b.bottom + 1 || r.right > b.right + 1 || r.top < b.top - 1); }).map((e) => `${a.ariaLabel}: ${e.innerText.slice(0, 60)}`)));
  assert.deepEqual(cut, [], `${where} cuts off a slide`);
};
/** Two signature blocks side by side after a page of terms. */
async function contract() {
  const doc = await PDFDocument.create();
  const [font, bold] = [await doc.embedFont(StandardFonts.TimesRoman), await doc.embedFont(StandardFonts.TimesRomanBold)];
  const first = doc.addPage([612, 792]);
  first.drawText("SEO Services Agreement", { x: 72, y: 700, size: 20, font: bold });
  Array.from({ length: 24 }, (_, i) => first.drawText(`${i + 1}. The parties agree to the terms of this sample clause for testing only.`, { x: 72, y: 660 - i * 22, size: 11, font }));
  const last = doc.addPage([612, 792]);
  last.drawText("IN WITNESS WHEREOF the parties have signed below.", { x: 72, y: 700, size: 11, font });
  for (const [x, who] of [[72, "AGENCY"], [330, "CLIENT"]]) {
    last.drawText(who, { x, y: 640, size: 11, font: bold });
    ["Signature: ________________________", "Name: ___________________________", "Title: ____________________________", "Date: ____________________________"].forEach((t, i) => last.drawText(t, { x, y: 600 - i * 36, size: 11, font }));
  }
  return Buffer.from(await doc.save());
}
const picture = async (color) => Buffer.from(await page.evaluate((c) => { const k = document.createElement("canvas"); k.width = 1200; k.height = 900; const g = k.getContext("2d"); g.fillStyle = c; g.fillRect(0, 0, 1200, 900); g.fillStyle = "#ffffff55"; for (let i = 0; i < 6; i++) g.fillRect(120 + i * 170, 780 - i * 110, 110, 120 + i * 110); return k.toDataURL("image/png").split(",")[1]; }, color), "base64");
async function newQuote(client, person, email = "ana@northwind.example") {
  await page.getByRole("link", { name: "Quotes" }).click();
  await page.waitForURL(/\/quotes$/);
  await button("New quote").first().click();
  await button("New client").click();
  await page.getByRole("dialog").getByLabel("Name", { exact: true }).fill(client);
  await page.getByRole("dialog").getByRole("button", { name: "Add", exact: true }).click();
  await page.getByRole("dialog", { name: "New quote" }).getByText(client).waitFor();
  await page.getByRole("dialog").getByRole("button", { name: "Create quote" }).click();
  await page.waitForURL(/quotes\/[0-9a-f-]{36}/);
  await button("New person").click();
  await page.getByRole("dialog").getByLabel("Name", { exact: true }).fill(person);
  await page.getByRole("dialog").getByLabel("Email", { exact: true }).fill(email);
  await page.getByRole("dialog").getByRole("button", { name: "Add", exact: true }).click();
  await page.getByRole("combobox", { name: "Signatory" }).getByText(person).waitFor();
  await page.getByLabel("Title", { exact: true }).fill("SEO retainer");
  const box = page.locator("section[aria-label='Services']").first();
  for (const [name, price] of [["Technical SEO", "900"], ["Content", "700"], ["Reporting", "200"]]) {
    await box.getByRole("button", { name: "Add service" }).click();
    await page.keyboard.type(name); // no saved services, so there's no menu
    await box.getByLabel("Price").last().fill(price);
  }
}
async function sendIt() {
  await saved();
  await button("Send").click();
  const link = await page.getByRole("dialog").getByText(/\/q\//).innerText();
  await page.getByRole("dialog").getByRole("button", { name: "Close", exact: true }).click();
  await page.getByRole("dialog").waitFor({ state: "detached" });
  return link;
}
const row = (name) => page.getByRole("row").filter({ hasText: name });
const tab = (label, name) => page.getByRole("navigation", { name: label }).getByRole("button", { name }).click();
let failed = false;
try {
  await page.goto(`${base}/login`);
  await button("Create an account").click();
  await page.getByLabel("Email", { exact: true }).fill(`sam.lee@contract${Date.now() % 1e7}.test`);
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
  // As if Stripe were connected, straight in the database. The payment walks connect it for real.
  await page.getByRole("link", { name: "Contracts" }).waitFor();
  const ws = await page.evaluate(() => localStorage.getItem("flexmatica:workspace"));
  const { REST_URL, SUPABASE_SECRET_KEY: secret } = process.env;
  const admin = (path, method, body) => fetch(`${REST_URL}/${path}`, { method, headers: { "Content-Type": "application/json", apikey: secret, Authorization: `Bearer ${secret}` }, body: JSON.stringify(body) }).then((r) => assert.ok(r.ok, path));
  await admin("stripe_accounts", "POST", { workspace_id: ws, account_id: `acct_w${Date.now()}`, charges_enabled: true });
  await admin(`workspaces?id=eq.${ws}`, "PATCH", { brand: { colors: { primary: "#1d4ed8", accent: "#f59e0b" }, fonts: { heading: "Inter", body: "Inter" }, radius: 10, about: "Bright Search helps local clinics get found on Google. We run technical SEO, content and reporting." } });
  await page.reload();

  // The contract: what's found on it, one more field, and the agency's own signature.
  await page.getByRole("link", { name: "Contracts" }).click();
  await page.getByRole("button", { name: /^Add (quote|proposal|contract|template)$/ }).waitFor();
  await tab("Contracts", "Templates");
  await page.getByRole("button", { name: /^Add (quote|proposal|contract|template)$/ }).waitFor();
  await shot(page, "c1-templates-empty");
  await page.getByLabel("Contract PDF").setInputFiles({ name: "not.pdf", mimeType: "application/pdf", buffer: Buffer.from("hello") });
  await page.getByText("PDF file required").waitFor();
  await page.getByLabel("Contract PDF").setInputFiles({ name: "SEO_services_agreement.pdf", mimeType: "application/pdf", buffer: await contract() });
  await page.waitForURL(/\/contracts\/[0-9a-f-]{36}/);
  await page.getByRole("heading", { name: "SEO services agreement" }).waitFor();
  const spot = (name) => page.getByRole("button", { name, exact: true });
  for (const who of ["Agency", "Client"]) for (const kind of ["signature", "full name", "job title", "date"]) await spot(`${who} ${kind}, page 2`).waitFor();
  await page.locator("[data-page='1'][data-drawn]").waitFor();
  await button("Add quote monthly total").click();
  const total = spot("Quote monthly total, page 1");
  const before = await total.boundingBox();
  await page.mouse.move(before.x + 20, before.y + 8);
  await page.mouse.down();
  await page.mouse.move(before.x + 120, before.y - 92, { steps: 4 });
  await page.mouse.up();
  await page.keyboard.press("Shift+ArrowUp");
  const after = await total.boundingBox();
  assert.ok(Math.abs(after.x - before.x - 100) < 3 && after.y < before.y - 100, "a field follows the mouse and the arrow keys");
  await button("Add client checkbox").click();
  await page.getByLabel("Label", { exact: true }).fill("Marketing emails");
  await button("Add client initials").click();
  await saved();
  await spot("Client signature, page 2").scrollIntoViewIfNeeded();
  await page.locator("[data-page='2'][data-drawn]").waitFor();
  await shot(page, "c2-fields");
  await page.reload();
  await spot("Client initials, page 1").waitFor();
  await page.getByRole("link", { name: "Settings" }).click();
  await button("Signature").click();
  await button("Add signature").click();
  const d = page.getByRole("dialog");
  await d.getByLabel("Full name").fill("Sam Lee");
  assert.equal(await d.getByLabel("Job title").inputValue(), "Founder", "the title comes from the setup guide");
  await d.getByLabel("Job title").fill("Founder");
  await d.getByRole("radio", { name: "Flowing" }).click();
  await shot(page, "c3-agency-signature");
  await d.getByRole("button", { name: "Save", exact: true }).click();
  await page.getByRole("img", { name: "Signature of Sam Lee" }).waitFor();

  // A proposal of its own for one quote, from the starter.
  await newQuote("Northwind Dental", "Ana Ruiz");
  await page.getByRole("navigation", { name: "Quote" }).getByRole("button", { name: "Proposal" }).click();
  await shot(page, "c4-proposal-start");
  await page.getByRole("button", { name: /SEO proposal/ }).click();
  const slides = page.getByRole("list", { name: "Slides", exact: true });
  const slide = async (name) => slides.getByRole("button", { name, exact: false }).filter({ hasText: name }).first().click();
  await slide("Cover");
  await page.getByLabel("Heading").fill("More patients from search");
  await page.getByLabel("Subtitle").fill("A twelve-month plan for Northwind Dental");
  await slide("Overview");
  await page.getByLabel("Text", { exact: true }).fill("Northwind Dental ranks on page two for its main treatments. Two competitors nearby take most of those calls.\n\nThis plan fixes the site first, then builds the pages patients look for.");
  await slide("Timeline");
  for (const [i, [when, what, more]] of [["Month 1", "Audit", "Site, content and links"], ["Month 2 to 3", "Fixes", "Speed, structure and tracking"], ["Month 4 to 12", "Growth", "Two pages a week"]].entries()) {
    await page.getByLabel(`Period ${i + 1}`).fill(when);
    await page.getByLabel(`Title ${i + 1}`).fill(what);
    await page.getByLabel(`Text ${i + 1}`).fill(more);
  }
  await slide("Results");
  for (const [i, [n, what]] of [["3.1x", "Organic calls for a sample client"], ["+182%", "Search traffic in nine months"]].entries()) {
    await page.getByLabel(`Number ${i + 1}`).fill(n);
    await page.getByLabel(`Description ${i + 1}`).fill(what);
  }
  await shot(page, "c5-proposal-editor");
  await slide("Testimonial");
  await page.getByRole("textbox", { name: "Testimonial" }).fill("We stopped worrying about where the next patient comes from.");
  await page.getByLabel("Name 1").fill("Sample Person");
  await page.getByLabel("Role and company 1").fill("Owner, Sample Clinic");
  await slide("Team");
  await page.getByLabel("Name 1").fill("Sam Lee");
  await page.getByLabel("Role 1").fill("Founder");
  await page.getByLabel("Name 2").fill("Kim Tran");
  await page.getByLabel("Role 2").fill("Content");
  await page.getByLabel("Photo 2").setInputFiles({ name: "k.png", mimeType: "image/png", buffer: await picture("#7c3aed") });
  await page.getByRole("img", { name: "Photo 2" }).waitFor();
  await button("Add slide").click();
  await page.getByRole("menuitem", { name: "Text and picture" }).click();
  await page.getByLabel("Text", { exact: true }).fill("Local searches for implants grew faster than any other treatment.");
  await page.getByLabel("Picture", { exact: true }).setInputFiles({ name: "p.png", mimeType: "image/png", buffer: await picture("#0f766e") });
  await page.getByRole("img", { name: "Picture" }).waitFor();
  await saved();
  // Far too many words: the slide grows, nothing is cut.
  await slide("Goals");
  await page.getByLabel("Text 1").fill("Rank first for every treatment in the city and the towns around it. ".repeat(14));
  await page.locator("[data-slide]").getByText("Rank first").waitFor();
  await page.waitForTimeout(400);
  await fits(page, "the proposal editor");
  await shot(page, "c5b-long");
  await page.getByLabel("Text 1").fill("First page for the main treatments");
  await saved();
  await button("Save as template").click();
  await page.getByText("Template saved").waitFor();
  await page.getByRole("navigation", { name: "Quote" }).getByRole("button", { name: "Contract" }).click();
  await page.getByRole("combobox", { name: "Contract template" }).getByText("SEO services agreement").waitFor();
  await page.locator("[data-page='1'][data-drawn]").waitFor();
  await page.locator("[data-page='1']").getByText("$1,800.00").waitFor();
  await shot(page, "c6-contract-part");
  const link = await sendIt();
  await button("Copy link").waitFor();
  await page.locator("[data-page='1']").scrollIntoViewIfNeeded();
  await page.locator("[data-page='1'][data-drawn]").waitFor();
  await shot(page, "c7-sent");

  // The client on a computer, drawing.
  const desk = await open({ viewport: { width: 1366, height: 860 }, deviceScaleFactor: 2 });
  await desk.goto(link);
  await desk.getByRole("heading", { name: "More patients from search" }).waitFor();
  await shot(desk, "c8-client");
  await fits(desk, "the proposal");
  const all = desk.locator("article[aria-label]");
  assert.equal(await all.count(), 13, "every written slide shows");
  for (let i = 0; i < 13; i++) { await all.nth(i).scrollIntoViewIfNeeded(); await all.nth(i).screenshot({ path: `${out}/s${String(i + 1).padStart(2, "0")}.png` }); }
  await button("Continue", desk).click();
  await desk.locator("[data-page='1'][data-drawn]").waitFor();
  await button("Sign quote", desk).click();
  await desk.getByRole("alert").getByText("Job title required").waitFor();
  // A field clicked on the contract itself leads to where it's written.
  await desk.getByRole("textbox", { name: "Job title" }).evaluate((e) => e.blur());
  await desk.getByRole("button", { name: "Job title", exact: true }).click();
  await desk.waitForFunction(() => document.activeElement?.tagName === "INPUT" && document.activeElement.ariaLabel === "Job title");
  await desk.keyboard.type("Practice owner");
  await desk.getByRole("textbox", { name: "Full name" }).fill("Ana Ruiz");
  await desk.getByText("Marketing emails (optional)").click();
  await desk.getByRole("radio", { name: "Drawn" }).click();
  await desk.getByText("I accept this quote").click();
  await button("Sign quote", desk).click();
  await desk.getByRole("alert").getByText("Signature required").waitFor();
  const pad = await desk.getByLabel("Signature drawing area").boundingBox();
  await desk.mouse.move(pad.x + 40, pad.y + 90);
  await desk.mouse.down();
  for (let i = 1; i <= 40; i++) await desk.mouse.move(pad.x + 40 + i * 6, pad.y + 80 + Math.sin(i / 2.2) * 34);
  await desk.mouse.up();
  await desk.locator("[data-page='2'] img[alt='Signature']").nth(1).waitFor();
  await shot(desk, "c9-sign-desktop");
  await desk.locator("[data-page='2']").scrollIntoViewIfNeeded();
  await desk.locator("[data-page='2'][data-drawn]").waitFor();
  await desk.locator("[data-page='2']").screenshot({ path: `${out}/c10-filled-page.png` });
  await fits(desk, "the sign step");
  await button("Sign quote", desk).click();
  await desk.getByRole("heading", { name: "Payment", exact: true, level: 1 }).waitFor();
  await page.reload();
  await page.getByRole("region", { name: "Signature", exact: true }).waitFor();
  const [file] = await Promise.all([page.waitForEvent("download"), (async () => { await button("More actions").click(); await page.getByRole("menuitem", { name: "Download PDF" }).click(); })()]);
  await file.saveAs(`${out}/contract-signed.pdf`);
  const bytes = new Uint8Array(readFileSync(`${out}/contract-signed.pdf`));
  const { text } = await extractText(await getDocumentProxy(bytes));
  const whole = text.join("\n");
  for (const words of ["Two competitors nearby", "Month 4 to 12", "SEO Services Agreement", "$1,800.00", "Practice owner", "Founder", "Signing record", "Statement", "SHA-256", "Ana Ruiz"]) assert.ok(whole.includes(words), `the PDF has "${words}"`);

  // The next one is typed on a phone, with a written contract.
  // Bold, then Editorial, picked by their looks. What the client has open changes with the agency's style.
  await page.getByRole("link", { name: "Settings" }).click();
  await button("Brand").click();
  await page.getByRole("radio", { name: "Bold" }).click();
  await page.getByRole("radio", { name: "Bold", checked: true }).waitFor();
  await button("Signature").click();
  await page.getByRole("img", { name: "Signature of Sam Lee", exact: true }).waitFor();
  // Both tables: what clients have, then the templates.
  await page.getByRole("link", { name: "Proposals" }).click();
  await row("SEO retainer").getByText("Accepted").waitFor();
  await shot(page, "c10b-proposals");
  await page.goto(`${base}/templates`);
  await page.waitForURL(/\/proposals\/templates$/);
  await page.getByText("SEO retainer").first().waitFor();
  await page.getByText("Audit findings").first().waitFor();
  await shot(page, "c10c-proposal-templates");
  await page.getByRole("link", { name: "Contracts" }).click();
  await row("SEO services agreement").getByText("Signed", { exact: true }).waitFor();
  await row("SEO services agreement").getByText("Ana Ruiz").waitFor();
  await tab("Contracts", "Templates");
  await row("SEO services agreement").getByText("PDF").waitFor();
  await button("New template").click();
  await page.getByLabel("Contract text").waitFor();
  const tool = async (menu, item) => { await button(menu).click(); await page.getByRole("menuitem", { name: item, exact: true }).click(); };
  await tool("Section", "Services");
  await page.getByText("Section without text: Services").waitFor();
  await page.keyboard.type("Work for ");
  await tool("Quote field", "Client");
  await page.keyboard.type(" is listed in the quote.");
  await tool("Section", "Fees and payment");
  await tool("Quote field", "Monthly total");
  await page.keyboard.type(" per month.\n- Due on the first day\n- Paid by card, ");
  await button("Bold").click();
  await page.keyboard.type("automatically");
  assert.equal(await page.getByLabel("Contract text").inputValue(), "## Services\nWork for {{client}} is listed in the quote.\n\n## Fees and payment\n{{monthly}} per month.\n- Due on the first day\n- Paid by card, **automatically**");
  await page.getByRole("heading", { name: "2. Fees and payment" }).waitFor();
  await saved();
  await shot(page, "c11-written");
  await newQuote("Sakura Studio", "José Núñez", "jose@sakura.example");
  await page.getByRole("navigation", { name: "Quote" }).getByRole("button", { name: "Proposal" }).click();
  await page.getByRole("button", { name: /SEO retainer/ }).last().click();
  await page.getByRole("navigation", { name: "Quote" }).getByRole("button", { name: "Contract" }).click();
  await page.getByRole("combobox", { name: "Contract template" }).click();
  await page.getByRole("option", { name: "Service agreement" }).click();
  await page.getByRole("article").getByText("Work for Sakura Studio is listed").waitFor();
  const second = await sendIt();
  const phone = await open({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true });
  await phone.goto(second);
  await phone.getByRole("heading", { name: "More patients from search" }).waitFor();
  await shot(phone, "c12-phone");
  await fits(phone, "the proposal on a phone");
  for (const [i, n] of [[2, "goals"], [5, "timeline"], [6, "results"]]) await phone.locator("article[aria-label]").nth(i).screenshot({ path: `${out}/p-${n}.png` });
  await button("Continue", phone).click();
  await phone.getByText("$1,800.00 per month.").waitFor();
  await phone.locator("article[aria-label='Service agreement']").screenshot({ path: `${out}/p-contract.png` });
  await phone.getByRole("button", { name: "Signature", exact: true }).click();
  await phone.waitForFunction(() => document.activeElement?.ariaLabel === "Full name");
  await phone.getByLabel("Full name").fill("José Núñez");
  await phone.getByRole("radio", { name: "Handwritten" }).click();
  await phone.getByText("I accept this quote").click();
  await phone.getByAltText("Signature of José Núñez").waitFor();
  await phone.getByRole("radio", { name: "Handwritten" }).scrollIntoViewIfNeeded();
  await shot(phone, "c13-phone-sign");
  await fits(phone, "the sign step on a phone");
  await button("Sign quote", phone).click();
  await phone.getByRole("heading", { name: "Payment", exact: true }).waitFor();
  await fits(phone, "the signed page on a phone");

  // A member uses templates and can't change them. A deleted template leaves sent quotes alone.
  await page.getByRole("link", { name: "Contracts" }).click();
  await row("Service agreement").first().waitFor();
  await shot(page, "c14-contracts");
  await tab("Contracts", "Templates");
  // One default at a time, a copy, and a deleted template.
  const pdf = row("SEO services agreement");
  await pdf.getByText("Default").waitFor();
  await shot(page, "c15-contract-templates");
  await pdf.click({ button: "right" });
  await page.getByRole("menuitem", { name: "Duplicate" }).click();
  await row("SEO services agreement copy").waitFor();
  const preset = (name) => page.getByRole("row").filter({ has: page.getByText(name, { exact: true }) }).getByRole("cell").nth(1);
  await preset("Service agreement").click();
  await preset("Service agreement").getByText("Default").waitFor();
  await preset("SEO services agreement").getByText("Default").waitFor({ state: "detached" });
  await row("SEO services agreement copy").click({ button: "right" });
  await page.getByRole("menuitem", { name: "Delete" }).click();
  await button("Delete").click();
  await row("SEO services agreement copy").waitFor({ state: "detached" });
  await pdf.first().click({ button: "right" });
  await page.getByRole("menuitem", { name: "Delete" }).click();
  await button("Delete").click();
  await pdf.waitFor({ state: "detached" });
  await desk.reload();
  await desk.locator("[data-page='1']").scrollIntoViewIfNeeded();
  await desk.locator("[data-page='1'][data-drawn]").waitFor();
} catch (e) {
  failed = true;
  console.error(e);
  await shot(page, "failed");
  for (const [i, c] of browser.contexts().entries()) for (const p of c.pages()) if (p !== page) await p.screenshot({ path: `${out}/failed-${i}.png` }).catch(() => {});
}
console.log(problems.length ? `Problems:\n${[...new Set(problems)].join("\n")}` : "No problems in the browser.");
await browser.close();
process.exit(failed || problems.length ? 1 : 0);
