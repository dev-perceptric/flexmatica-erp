// Walks one quote from both sides in a real browser: the agency connects Stripe, writes and sends it, the client adds an
// extra, signs and pays on a phone. Then the ways it can go differently. Needs npm run db:reset, npm run stripe and npm run dev.
// Run with: node dev/walk-quotes.mjs <folder for the pictures>
import { createRequire } from "node:module";
import assert from "node:assert/strict";
const { chromium } = createRequire("/")("playwright");
const out = process.argv[2] ?? ".";
const base = process.env.APP ?? "http://localhost:3000";
const browser = await chromium.launch();
const problems = [];
const open = async (options) => {
  const page = await (await browser.newContext({ acceptDownloads: true, ...options })).newPage();
  page.setDefaultTimeout(12_000);
  page.on("pageerror", (e) => problems.push(`page: ${e.message}`));
  // Signing a quote that just changed is refused on purpose, further down.
  const meant = (text) => /quote_sign|\/favicon.ico/.test(text);
  page.on("console", (m) => m.type() === "error" && !meant(m.location().url) && problems.push(`console: ${m.text()}`));
  page.on("response", (r) => r.status() >= 400 && !meant(r.url()) && problems.push(`${r.status()} ${r.url().slice(0, 160)}`));
  return page;
};
const page = await open({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2, permissions: ["clipboard-read", "clipboard-write"] });
const shot = async (p, name) => { await p.waitForTimeout(500); await p.screenshot({ path: `${out}/${name}.png` }); };
const button = (name, p = page) => p.getByRole("button", { name, exact: true });
/** Nothing on the page is wider than the page, and no button cuts its own words off. */
const fits = async (p, where) => {
  const wide = await p.evaluate(() => [...document.querySelectorAll("body *")].filter((e) => { const r = e.getBoundingClientRect(); return r.width && r.right > innerWidth + 1 && !e.closest("table, [aria-hidden]"); }).slice(0, 3).map((e) => e.outerHTML.slice(0, 120)));
  assert.deepEqual(wide, [], `${where} runs off the side`);
  const cut = await p.evaluate(() => [...document.querySelectorAll("button")].filter((e) => e.innerText.trim() && e.clientWidth && (e.scrollWidth > e.clientWidth + 1 || [...e.querySelectorAll("span")].some((s) => s.scrollWidth > s.clientWidth + 1 && getComputedStyle(s).overflowX !== "visible"))).map((e) => e.innerText));
  assert.deepEqual(cut, [], `${where} cuts off a button`);
};
let failed = false;
try {
  // Another walk may have left the stand-in for Stripe refusing cards.
  await fetch(`${process.env.STRIPE_API ?? "http://127.0.0.1:12112"}/_test`, { method: "POST", body: JSON.stringify({ saved: null, hold: false, broken: false }) });
  await page.goto(`${base}/quotes`);
  await button("Create an account").click();
  await page.getByLabel("Email", { exact: true }).fill(`sam.lee@agency${Date.now() % 1e7}.test`);
  await page.getByLabel("Password").fill("long-enough-password");
  await button("Create account").click();
  for (const title of ["Your role", "Agency size"]) {
    await page.getByRole("heading", { name: title }).waitFor();
    await button("Skip").click();
  }
  await page.getByLabel("Agency name").fill("Bright Search");
  await page.getByLabel("Country").click();
  await page.keyboard.type("united st");
  await page.keyboard.press("Enter");
  await page.getByLabel("Website").fill("");
  await button("Continue").click();
  await button("Finish later").click();
  await page.getByRole("button", { name: /^Add (quote|proposal|contract|template)$/ }).waitFor();
  await shot(page, "1-empty");

  // What they sell, and the contract.
  await page.getByRole("link", { name: "Settings" }).click();
  await button("Services").click();
  for (const [name, every, price, what] of [["SEO retainer", "Monthly", "1,800", "Four articles a month\nTechnical fixes\nA report every month"], ["Setup", "One-time", "500", "Audit and tracking"]]) {
    await button("New service").click();
    const d = page.getByRole("dialog");
    await d.getByLabel("Name").fill(name);
    await d.getByRole("radio", { name: every }).click();
    await d.getByLabel("Price").fill(price);
    await d.getByLabel("Description").fill(what);
    await d.getByRole("button", { name: "Save", exact: true }).click();
    await d.waitFor({ state: "detached" });
  }
  await button("Brand").click();
  await page.getByLabel("Logo file").setInputFiles({ name: "logo.svg", mimeType: "image/svg+xml", buffer: Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="320" height="320"><rect width="320" height="320" rx="72" fill="#333"/><circle cx="160" cy="160" r="70" fill="none" stroke="#fff" stroke-width="28"/></svg>') });
  await page.getByAltText("Agency logo").waitFor();
  await button("Payments").click();
  await button("Connect Stripe").click();
  await page.getByRole("button", { name: "Leave for later" }).click();
  await page.getByText("Setup incomplete").waitFor();
  await button("Continue setup").click();
  await page.getByRole("button", { name: "Submit" }).click();
  await page.getByText("Connected", { exact: true }).waitFor();
  assert.ok(page.url().endsWith("/settings/payments"));
  await button("Brand").click();
  await page.getByAltText("Agency logo").waitFor();
  await shot(page, "2-settings");
  await page.getByRole("link", { name: "Contracts" }).click();
  await page.getByRole("navigation", { name: "Contracts" }).getByRole("button", { name: "Templates" }).click();
  await button("New template").click();
  await page.getByLabel("Contract text").fill("1. Scope of work\nThe services listed in quote {{number}}.\n\n2. Payment\n{{monthly}} per month, paid in advance.");
  await page.getByText("Saved", { exact: true }).waitFor();

  // A new client from inside "New quote", then the editor.
  await page.getByRole("link", { name: "Quotes" }).click();
  await button("New quote").click();
  await button("New client").click();
  await page.getByRole("dialog").getByLabel("Name", { exact: true }).fill("Northwind Dental");
  await page.getByRole("dialog").getByRole("button", { name: "Add", exact: true }).click();
  await page.getByRole("dialog", { name: "New quote" }).getByText("Northwind Dental").waitFor();
  await page.getByRole("dialog").getByRole("button", { name: "Create quote" }).click();
  await page.waitForURL(/quotes\/[0-9a-f-]{36}/);
  await button("Send").click();
  await page.getByRole("alert").getByText("Signatory with an email address required").waitFor();
  await button("New person").click();
  await page.getByRole("dialog").getByLabel("Name", { exact: true }).fill("Ana Ruiz");
  await page.getByRole("dialog").getByLabel("Email", { exact: true }).fill("ana@northwind.example");
  await page.getByRole("dialog").getByRole("button", { name: "Add", exact: true }).click();
  await page.getByRole("combobox", { name: "Signatory" }).getByText("Ana Ruiz").waitFor();
  await page.getByLabel("Title", { exact: true }).fill("SEO retainer");
  await page.getByLabel("Introduction").fill("Hi Ana, good to meet you last week. Here's what we'd do to get you more patients from search.");
  const card = (name) => page.locator("section[aria-label='" + name + "']").first();
  for (const item of [/SEO retainer/, /Setup/]) {
    await card("Services").getByRole("button", { name: "Add service" }).click();
    await shot(page, "3-menu");
    await page.getByRole("menuitem", { name: item }).click();
  }
  await card("Services").getByRole("button", { name: "Add service" }).click();
  await page.getByRole("menuitem", { name: "Custom service" }).click();
  await page.keyboard.type("Landing page");
  await card("Services").getByLabel("Price").last().fill("600");
  await card("Services").getByRole("combobox", { name: "Billing", exact: true }).last().click();
  await page.getByRole("option", { name: "One-time" }).click();
  await card("Services").getByRole("button", { name: "Landing page actions" }).click();
  await page.getByRole("menuitem", { name: "Set as optional" }).click();
  await page.getByLabel("Tax", { exact: true }).fill("8.25");
  await page.getByRole("combobox", { name: "Minimum term" }).click();
  await page.getByRole("option", { name: "6 months" }).click();
  await page.getByText("Saved", { exact: true }).waitFor();
  await shot(page, "4-editor");
  await fits(page, "the editor");
  await page.reload();
  const paper = page.getByRole("article");
  for (const words of ["$1,948.50", "$541.25", "+$600.00", "Tax 8.25%"]) await paper.getByText(words).first().waitFor();
  assert.equal(await page.getByLabel("Title", { exact: true }).inputValue(), "SEO retainer", "a reload keeps what was typed");

  // Typing and leaving right away still saves.
  await page.getByLabel("Title", { exact: true }).fill("SEO for Northwind");
  await page.getByRole("link", { name: "Quotes" }).click();
  await page.waitForURL(/\/quotes$/);
  await page.getByText("SEO for Northwind").click();
  await button("Send").click();
  await page.getByRole("dialog", { name: "Quote sent" }).waitFor();
  await shot(page, "5-ready");
  await page.getByRole("dialog").getByRole("button", { name: "Copy link" }).click();
  const link = await page.evaluate(() => navigator.clipboard.readText());
  assert.match(link, /\/q\/[0-9a-f]{64}$/);
  await page.getByRole("dialog").getByRole("button", { name: "Done" }).click();
  await page.getByText("Sent", { exact: true }).first().waitFor();
  await shot(page, "6-sent");

  // The client, on a phone.
  const phone = await open({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true });
  await phone.goto(link);
  await phone.getByRole("heading", { name: "SEO for Northwind" }).waitFor();
  await shot(phone, "7-client");
  await fits(phone, "the client's page");
  await phone.getByLabel("Add Landing page").check();
  await phone.getByText("$1,190.75 one-time").waitFor();
  await phone.waitForTimeout(1300);
  await shot(phone, "8-client-extra");
  const [file] = await Promise.all([phone.waitForEvent("download"), button("Download PDF", phone).click()]);
  await file.saveAs(`${out}/open.pdf`);
  await button("Continue", phone).click();
  await phone.waitForURL(/\/sign$/);
  await phone.goBack();
  await button("Continue", phone).click();
  await phone.getByText("$3,139.25").waitFor(); // going back keeps the extra
  await button("Sign quote", phone).click();
  await phone.getByRole("alert").getByText("Full name required").waitFor();
  await phone.getByLabel("Full name").fill("Ana Ruiz");
  await phone.getByText("I accept this quote").click();
  await shot(phone, "9-client-sign");
  await fits(phone, "the sign step");
  await button("Sign quote", phone).click();
  // Pay: a refused card, leaving halfway, then a card that needs the bank's approval.
  await phone.getByRole("heading", { name: "Payment", exact: true }).waitFor();
  await phone.getByRole("radio", { name: /^Card/ }).check();
  await phone.getByText(/^I authorize Bright Search to charge this card \$3,139\.25 today and \$1,948\.50 every month from/).waitFor();
  await phone.waitForURL(/\/pay$/);
  await shot(phone, "10-client-pay");
  await fits(phone, "the pay step");
  await button("Pay $3,139.25", phone).click();
  await phone.getByLabel("Card number").fill("4000 0000 0000 9995");
  await button("Pay", phone).click();
  await phone.getByRole("alert").getByText("declined").waitFor();
  await phone.getByRole("link", { name: "Back" }).click();
  await button("Pay $3,139.25", phone).waitFor();
  await page.reload();
  await page.getByText("Card declined: insufficient funds").waitFor();
  await shot(page, "11-unpaid");
  await phone.goto(link);
  await button("Pay $3,139.25", phone).click();
  await phone.getByLabel("Card number").fill("4000 0025 0000 3155");
  await button("Pay", phone).click();
  await button("Approve", phone).click();
  await phone.getByRole("heading", { name: "Payment complete" }).waitFor();
  await phone.getByText("Mastercard ending in 3155").waitFor();
  await shot(phone, "10-client-done");
  await fits(phone, "the paid page");
  const [signed] = await Promise.all([phone.waitForEvent("download"), button("Download PDF", phone).click()]);
  await signed.saveAs(`${out}/signed.pdf`);

  await page.reload();
  await page.getByRole("region", { name: "Signature", exact: true }).waitFor();
  await page.getByRole("region", { name: "Payment" }).getByText("$3,139.25").waitFor();
  await shot(page, "11-signed");
  assert.equal(await button("Edit").count(), 0, "a signed quote has no Edit");

  // A copy of it, sent, changed while the client is reading, then turned down.
  await button("More actions").click();
  await page.getByRole("menuitem", { name: "Duplicate" }).click();
  await page.getByText("Draft", { exact: true }).waitFor();
  // The page refreshes itself between the send and its answer. The link still shows.
  await page.route("**/rpc/quote_send", async (route) => {
    const answer = await route.fetch();
    await page.evaluate(() => window.dispatchEvent(new Event("app:changed")));
    await button("Edit").waitFor();
    await route.fulfill({ response: answer });
  }, { times: 1 });
  await button("Send").click();
  await page.getByRole("dialog").getByText(/\/q\//).waitFor();
  const second = await page.getByRole("dialog").getByText(/\/q\//).innerText();
  await page.keyboard.press("Escape");
  const client = await open({ viewport: { width: 1280, height: 860 }, deviceScaleFactor: 2 });
  await client.goto(second);
  await button("Continue", client).click();
  await client.getByLabel("Full name").fill("Ana Ruiz");
  await client.getByText("I accept this quote").click();
  await button("Edit").click();
  await button("Edit quote").click();
  await page.getByLabel("Title", { exact: true }).fill("SEO retainer, smaller");
  await page.getByText("Saved", { exact: true }).waitFor();
  await button("Send").click();
  await page.getByRole("dialog").getByText(/\/q\//).waitFor();
  await page.keyboard.press("Escape");
  await button("Sign quote", client).click();
  await client.getByRole("heading", { name: "SEO retainer, smaller" }).waitFor();
  await client.getByRole("alert").getByText("has changed").waitFor(); // still there once the new version shows
  await shot(client, "12-changed");
  await button("Decline", client).click();
  await client.getByLabel("Reason", { exact: true }).fill("We went with someone closer to us.");
  await client.getByRole("dialog").getByRole("button", { name: "Decline quote", exact: true }).click();
  await client.getByRole("heading", { name: "Quote declined" }).waitFor();
  await client.goto(`${base}/q/nothing-here`);
  await client.getByRole("heading", { name: "Invalid link" }).waitFor();
  await shot(client, "13-no-link");
  await page.reload();
  await page.getByText("We went with someone closer to us.").waitFor();
  await shot(page, "14-declined");
  await page.getByRole("link", { name: "Quotes" }).click();
  await page.getByText("SEO for Northwind").first().waitFor();
  await shot(page, "15-list");
  await page.getByRole("link", { name: "Clients" }).click();
  await page.getByRole("heading", { name: "Clients", exact: true }).waitFor(); // the quotes list has the same name on it
  await page.getByText("Northwind Dental").first().click();
  await page.waitForURL(/clients\/[0-9a-f-]{36}/);
  await page.getByText("signed", { exact: false }).first().waitFor();
  await shot(page, "16-activity");
  await page.getByRole("button", { name: /^Quotes/ }).click();
  await shot(page, "17-client-quotes");
  await button("Billing").click();
  await page.getByRole("region", { name: "Recurring billing" }).getByText("$1,948.50").waitFor();
  await page.getByRole("region", { name: "Invoices" }).getByText("$3,139.25").waitFor();
  await shot(page, "21-client-billing");

  // More work for a client who already pays: the card they have, one press.
  await page.getByRole("button", { name: /^Quotes/ }).click();
  await button("New quote").click();
  await page.waitForURL(/\/quotes\//);
  await page.getByLabel("Title", { exact: true }).fill("Link building");
  await card("Services").getByRole("button", { name: "Add service" }).click();
  await page.getByRole("menuitem", { name: "Custom service" }).click();
  await page.keyboard.type("Links");
  await card("Services").getByLabel("Price").fill("500");
  await card("Services").getByRole("button", { name: "Add service" }).click();
  await page.getByRole("menuitem", { name: /Setup/ }).click();
  await page.getByText("Saved", { exact: true }).waitFor();
  await button("Send").click();
  const more = await page.getByRole("dialog").getByText(/\/q\//).innerText();
  await page.getByRole("dialog").getByRole("button", { name: "Done" }).click();
  await page.getByRole("dialog").waitFor({ state: "detached" });
  await phone.goto(more);
  await button("Continue", phone).click();
  await phone.getByText("New monthly total").waitFor();
  await phone.getByLabel("Full name").fill("Ana Ruiz");
  await phone.getByText("I accept this quote").click();
  await shot(phone, "22-more-sign");
  await button("Sign quote", phone).click();
  await phone.getByText(/^I authorize Bright Search to charge my Mastercard card ending in 3155 \$541\.25 today and a new monthly total of/).waitFor();
  await shot(phone, "23-more-pay");
  await fits(phone, "paying with a saved card");
  await button("Pay $541.25", phone).click();
  await phone.getByRole("heading", { name: "Payment complete" }).waitFor();
  await shot(phone, "24-more-done");
  await page.getByRole("link", { name: "Payments" }).click();
  await page.getByText("$541.25").first().waitFor();
  await shot(page, "25-payments");
  await page.getByText("Northwind Dental").first().click();
  await page.waitForURL(/\/billing$/);
  await page.getByRole("region", { name: "Invoices" }).getByText("$541.25").waitFor();

  // A signed quote is a record, so its client stays.
  await page.getByRole("button", { name: "More actions" }).first().click();
  await page.getByRole("menuitem", { name: "Delete" }).click();
  await page.getByText("A client with a signed quote can't be deleted").waitFor();

  // The worst things people type, on the smallest phone.
  await page.getByRole("button", { name: /^Quotes/ }).click();
  await button("New quote").click();
  await page.waitForURL(/\/quotes\//);
  await page.setViewportSize({ width: 320, height: 640 });
  await page.getByLabel("Title", { exact: true }).fill("W".repeat(120) + " <b>bold</b>");
  await button("Add service").first().click();
  await page.getByRole("menuitem", { name: "Custom service" }).click();
  await page.getByLabel("Service", { exact: true }).fill("Donaudampfschifffahrtselektrizitätenhauptbetriebswerk 🚀 tiếng Việt");
  await page.getByLabel("Price").fill("900000");
  await shot(page, "18-small-edit");
  await fits(page, "the editor on a small phone");
  await page.getByRole("radio", { name: "Preview" }).click();
  await page.getByRole("article").getByText("$974,250.00").first().waitFor();
  await shot(page, "19-small-preview");
  await fits(page, "the preview on a small phone");
  await button("Send").click();
  const third = await page.getByRole("dialog").getByText(/\/q\//).innerText();
  await phone.setViewportSize({ width: 320, height: 640 });
  await phone.goto(third);
  await phone.getByText("$974,250.00").first().waitFor();
  await shot(phone, "20-small-client");
  await fits(phone, "the client's page on a small phone");
  const [long] = await Promise.all([phone.waitForEvent("download"), button("Download PDF", phone).click()]);
  await long.saveAs(`${out}/long.pdf`);
  console.log("walked it all");
} catch (e) {
  failed = true;
  console.log("STOPPED:", e.message.slice(0, 900));
  await page.screenshot({ path: `${out}/stopped.png` });
}
console.log([...new Set(problems)].join("\n") || "no errors in the browser");
await browser.close();
process.exit(failed || problems.length ? 1 : 0);
