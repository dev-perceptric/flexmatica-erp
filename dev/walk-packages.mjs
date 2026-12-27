// Walks a quote with packages from both sides, in a real browser: made from one price, picked and signed by the client,
// and copied to the next quote. Needs npm run db:reset, the app, npm run stripe and npm run mail. Run with:
// node --env-file=.env.local dev/walk-packages.mjs <folder for the pictures>
import { createRequire } from "node:module";
import assert from "node:assert/strict";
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
  await page.getByLabel("Email", { exact: true }).fill(`sam.lee@packages${Date.now() % 1e7}.test`);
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
  await page.reload();

  const line = (id, name, price, more = {}) => ({ id, name, description: "", qty: 1, price, every: "month", optional: false, picked: false, ...more });
  const slide = (id, layout, heading) => ({ id, layout, heading, text: "", image: "", items: [] });
  const [quote] = await admin("quotes", "POST", { workspace_id: ws, company_id: company.id, contact_id: ana.id, title: "SEO retainer", intro: "Three ways to grow the practice's online bookings.", lines: [line("a", "SEO retainer", 90000, { description: "Technical fixes and monthly reporting." }), line("b", "Blog post", 20000, { qty: 2 }), line("c", "Site audit", 50000, { every: "once" }), line("d", "Landing page", 60000, { every: "once", optional: true })], proposal: [slide("s1", "cover", ""), slide("s2", "services", "Services"), slide("s3", "pricing", "Pricing")] });
  await page.goto(`${base}/quotes/${quote.id}`);
  const tab = (name) => page.locator("button[role=radio]").filter({ hasText: new RegExp(`^${name}$`) });
  await button("Offer packages").click();
  await tab("Premium").waitFor();
  assert.equal(await tab("Standard").getAttribute("aria-checked"), "true", "it opens on the recommended one");
  await saved();
  await page.getByLabel("Package description").fill("Steady growth, with fresh content every week.");
  const price = async (name, value, qty) => {
    const row = page.locator("li").filter({ has: page.locator(`textarea[aria-label="Service"]`, { hasText: name }) }).first();
    await row.getByLabel("Price").fill(String(value));
    if (qty) await row.getByLabel("Quantity").fill(String(qty));
    await page.keyboard.press("Tab");
  };
  await price("SEO retainer", 1400);
  await price("Blog post", 200, 4);
  await both(page, "a1-editor");
  await tab("Premium").click();
  await page.getByLabel("Package description").fill("For practices with several locations.");
  await price("SEO retainer", 2400);
  await price("Blog post", 200, 8);
  await page.getByRole("region", { name: "Services", exact: true }).getByRole("button", { name: "Add service" }).click();
  await page.keyboard.type("Paid search management");
  await price("Paid search", 900);
  await page.waitForTimeout(300);
  await both(page, "a2-premium");
  await tab("All packages").click();
  await page.locator("textarea[aria-label='Service']", { hasText: "Landing page" }).waitFor();
  await shot(page, "a3-all");
  // The preview is the client's page, so a click on a package there opens it.
  await page.getByRole("radio", { name: "Basic", exact: true }).last().click();
  await page.getByLabel("Package description").fill("The essentials for one location.");
  await page.waitForTimeout(900);
  await page.getByRole("navigation", { name: "Quote" }).getByRole("button", { name: "Proposal" }).click();
  await page.waitForTimeout(300);
  await shot(page, "a4-proposal");
  await page.getByRole("navigation", { name: "Quote" }).getByRole("button", { name: "Quote" }).click();
  // A package without services can't go out.
  await button("Add package").click();
  await page.getByLabel("Package name").fill("Enterprise");
  await button("Send").click();
  await page.getByText("Service required in Enterprise").waitFor();
  await shot(page, "a5-four");
  await button("Package actions").click();
  await page.getByRole("menuitem", { name: "Remove" }).click();
  await tab("Enterprise").waitFor({ state: "detached" });
  await page.waitForTimeout(900);
  const link = await send();
  await page.getByText("Sent", { exact: true }).first().waitFor();
  await both(page, "b1-sent");

  const desk = await open(1366, 860);
  await desk.goto(link);
  await desk.getByRole("radio", { name: "Standard" }).waitFor();
  assert.ok(await desk.getByRole("radio", { name: "Standard" }).isChecked());
  await desk.getByText("$2,200.00 per month").last().waitFor();
  await both(desk, "c1-client");
  await desk.locator("article.brand-edge").screenshot({ path: `${out}/c1-paper.png` });
  await save(desk, "open");
  await desk.getByRole("radio", { name: "Premium" }).click();
  await desk.getByText("$4,900.00 per month").last().waitFor();
  await desk.getByLabel("Add Landing page").check();
  await desk.getByText("$1,100.00 one-time").last().waitFor();
  await desk.setViewportSize({ width: 390, height: 844 });
  await desk.locator("article.brand-edge").screenshot({ path: `${out}/c2-paper-phone.png` });
  await desk.setViewportSize({ width: 1366, height: 860 });
  await desk.locator("article.brand-edge").screenshot({ path: `${out}/c2-paper.png` });
  await sign(desk, "Ana Ruiz");
  await desk.getByText("Premium", { exact: true }).waitFor();
  await both(desk, "c3-sign");
  await button("Sign quote", desk).click();
  await desk.getByRole("heading", { name: "Payment" }).waitFor();
  await both(desk, "c4-pay");
  await page.reload();
  await page.getByText("Payment pending").first().waitFor();
  await both(page, "b2-signed");
  const [now] = await admin(`quotes?id=eq.${quote.id}&select=signature,lines`, "GET");
  assert.deepEqual([now.signature.totals.month, now.signature.totals.once], [490000, 110000]);
  const [d] = await Promise.all([page.waitForEvent("download"), (async () => { await button("More actions").click(); await page.getByRole("menuitem", { name: "Download PDF" }).click(); })()]);
  await d.saveAs(`${out}/signed.pdf`);

  // The next empty quote starts with the same packages, and one price is a click away.
  const [empty] = await admin("quotes", "POST", { workspace_id: ws, company_id: company.id, contact_id: ana.id, title: "Next year" });
  await page.goto(`${base}/quotes/${empty.id}`);
  await button("Offer packages").click();
  await tab("Premium").click();
  await page.locator("textarea[aria-label='Service']", { hasText: "Paid search management" }).waitFor();
  await saved();
  await button("Use single price").click();
  await page.getByRole("dialog").getByRole("button", { name: "Remove packages" }).click();
  await page.locator("textarea[aria-label='Service']", { hasText: "Paid search management" }).waitFor();
  assert.equal(await tab("Premium").count(), 0);
  await page.waitForTimeout(900);
  await shot(page, "d1-single");
} catch (e) {
  failed = true;
  console.error(e);
  await page.screenshot({ path: `${out}/failed.png` });
}
await browser.close();
console.log(problems.length ? [...new Set(problems)].join("\n") : "No problems");
process.exit(failed || problems.length ? 1 : 0);
