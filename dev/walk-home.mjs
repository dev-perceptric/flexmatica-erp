// Walks Home in a real browser: a new agency's setup, a busy day with one of each open item, its buttons, extra work, and a
// phone. Needs what npm run test:pay needs. Run with: node --env-file=.env.local dev/walk-home.mjs <folder for screenshots>
import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import { createRequire } from "node:module";
import { admin, ana, api, APP, client, connect, fake, job, line, MONTH, ONCE, paid, rpc, ws } from "../tests/live/kit.mjs";

const { chromium } = createRequire(import.meta.url)("playwright");
const out = process.argv[2] ?? "walk";
mkdirSync(out, { recursive: true });
const browser = await chromium.launch();
const errors = [];
const page = await (await browser.newContext({ viewport: { width: 1280, height: 860 }, permissions: ["clipboard-read", "clipboard-write"] })).newPage();
page.setDefaultTimeout(8000);
page.on("pageerror", (e) => errors.push(e.message));
page.on("console", (m) => m.type() === "error" && !/favicon/.test(m.location().url) && errors.push(`${m.text()} ${m.location().url}`));
const shot = async (name) => { await page.waitForTimeout(450); await page.screenshot({ path: `${out}/${name}.png` }); };
const fits = async (what) => assert.deepEqual(await page.evaluate(() => [...document.querySelectorAll("main *")].filter((e) => { const r = e.getBoundingClientRect(); return r.width && r.right > innerWidth + 1; }).map((e) => e.outerHTML.slice(0, 90))), [], `${what} fits`);
const button = (name) => page.getByRole("button", { name, exact: true });
const clip = () => page.evaluate(() => navigator.clipboard.readText());
const ago = (n) => new Date(Date.now() - n * 864e5).toISOString();
const day = (n) => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10);
const set = async (path, body) => { const r = await api(admin, "PATCH", path, body); assert.ok(r.ok, JSON.stringify(r.data)); };
const named = async (name) => { const c = await client(); await set(`companies?id=eq.${c.id}`, { name }); return c; };
const sent = async (c, more = {}) => {
  const q = (await api(ana, "POST", "quotes?select=id,token", { workspace_id: ws, company_id: c.id, contact_id: c.who, title: "SEO", lines: MONTH, ...more })).data[0];
  assert.ok((await rpc(ana, "quote_send", { p_id: q.id })).ok);
  return q;
};
let failed = null;
try {
  await page.goto(`${APP}/login`);
  await page.getByLabel("Email", { exact: true }).fill(ana.email);
  await page.getByLabel("Password").fill("long-enough-password");
  await page.keyboard.press("Enter");
  // Signing in lands on Home, and a new agency sees its setup.
  const setup = page.getByRole("region", { name: "Setup" });
  await setup.getByText("0 of 6").waitFor();
  await shot("1-setup");
  await setup.getByRole("button", { name: "Add" }).first().click();
  await page.getByLabel("Name").fill("SEO retainer");
  await page.getByLabel("Price").click();
  await page.keyboard.type("1800");
  await button("Save").click();
  await setup.getByText("1 of 6").waitFor();

  await connect();
  await fake({ saved: null, hold: false, broken: false });
  // A busy day: one of each.
  const good = await named("Harbor Law Group");
  await paid(good, { lines: [line({ price: 260000 })] });
  await set(`billing?company_id=eq.${good.id}`, { min_until: day(41) });
  const leaving = await named("Cedar Yoga Studio");
  await paid(leaving, { lines: [line({ price: 95000 })] });
  await rpc(ana, "billing_end", { p_company: leaving.id, p_now: false });
  const bad = await named("Northwind Dental");
  await paid(bad, { lines: MONTH });
  await set(`billing?company_id=eq.${bad.id}`, { next_on: day(-1) });
  await fake({ saved: "insufficient_funds" });
  await job(`${day(0)}T23:30:00Z`);
  await fake({ saved: null });
  const fought = await named("Blue Peak Roofing");
  await paid(fought, { lines: ONCE });
  const { intent, account_id: account } = (await api(admin, "GET", `payments?company_id=eq.${fought.id}&select=intent,account_id`)).data[0];
  await fake({ tell: "charge.dispute.created", account, object: { payment_intent: intent } });
  const nudge = await sent(await named("Lakeside Veterinary Clinic and Animal Hospital of Greater Minneapolis"), { lines: [line({}), line({ id: "b", name: "Setup", price: 50000, every: "once" })] });
  await rpc(null, "quote_seen", { p_token: nudge.token });
  await set(`quotes?id=eq.${nudge.id}`, { viewed_at: ago(3) });
  const old = await sent(await named("Summit Plumbing"));
  await set(`quotes?id=eq.${old.id}`, { sent_at: ago(33), viewed_at: ago(32), expires_on: day(-3) });
  const no = await sent(await named("Maple Street Bakery"));
  await rpc(null, "quote_decline", { p_token: no.token, p_version: 1, p_reason: "Going with someone local for now" });
  await named("Riverside Physio");
  await named("Oak & Iron Furniture");
  await named("Fern Accounting");

  await page.reload();
  const items = page.getByRole("region", { name: "Open items" });
  await items.getByText("Payment failed").waitFor();
  assert.equal(await page.getByRole("region", { name: "Setup" }).count(), 0);
  const names = await items.locator("li a").allInnerTexts();
  assert.deepEqual(names.slice(0, 2), ["Northwind Dental", "Blue Peak Roofing"]);
  await shot("2-busy");
  await page.getByRole("region", { name: "Upcoming payments" }).scrollIntoViewIfNeeded();
  await shot("3-lower");
  await button("Copy payment link, Northwind Dental").click();
  await page.getByText("Payment link copied").waitFor();
  assert.match(await clip(), /\/b\/[0-9a-f]{64}$/);
  await button("Extend, Summit Plumbing").click();
  await page.getByText(/^Extended until/).waitFor();
  assert.ok((await clip()).endsWith(old.token));
  await items.getByText("Summit Plumbing").waitFor({ state: "visible" });
  await items.getByText(/Quote \d+, viewed/).nth(1).waitFor();
  const more = page.getByRole("button", { name: /^Show all/ });
  if (await more.count()) await more.click();
  await button("New quote, Fern Accounting").click();
  await page.waitForURL(/\/quotes\/[0-9a-f-]{36}$/);
  await page.getByRole("link", { name: "Home", exact: true }).click();
  await items.waitFor();
  await items.getByText("Fern Accounting").waitFor({ state: "detached" });

  // Extra work for someone who already pays.
  await page.goto(`${APP}/clients/${good.id}/quotes`);
  await button("Extra work").click();
  await button("Send").click();
  await page.getByText("Title required").waitFor();
  await page.getByLabel("Title").fill("Landing page");
  // On a slow computer too, no digit of a price gets lost.
  await page.evaluate(() => { const raf = window.requestAnimationFrame.bind(window); window.requestAnimationFrame = (f) => raf(() => setTimeout(() => f(performance.now()), 60)); });
  await page.getByLabel("Price").click();
  await page.keyboard.type("400", { delay: 30 });
  await page.waitForTimeout(150);
  assert.equal(await page.getByLabel("Price").inputValue(), "400");
  await shot("4-extra");
  await button("Send").click();
  await page.getByText("Quote sent by email").waitFor();
  await shot("5-extra-sent");
  await button("Copy link").click();
  await page.getByText("Link copied").waitFor();
  assert.match(await clip(), /\/q\/[0-9a-f]{64}$/);
  await page.getByText("Landing page").first().waitFor();

  await page.goto(`${APP}/`);
  await items.waitFor();
  for (const width of [390, 320]) {
    await page.setViewportSize({ width, height: 844 });
    await fits(`Home at ${width}`);
  }
  await page.setViewportSize({ width: 390, height: 844 });
  await shot("6-phone");
  await page.setViewportSize({ width: 1280, height: 860 });

  // Stripe goes away.
  await set(`stripe_accounts?workspace_id=eq.${ws}`, { charges_enabled: false });
  await page.reload();
  await page.getByRole("alert", { name: "Stripe connection" }).waitFor();
  await shot("7-stripe");
  console.log("walked it all");
} catch (e) {
  failed = e;
  console.log("STOPPED:", e.message);
  await shot("stopped").catch(() => {});
}
console.log(errors.length ? errors.join("\n") : "no errors in the browser");
await browser.close();
process.exit(failed || errors.length ? 1 : 0);
