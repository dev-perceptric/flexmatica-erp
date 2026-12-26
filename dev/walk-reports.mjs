// Walks the five reports in a real browser, for an agency with two years behind it and for a new one.
// Needs what npm run test:reports needs. Run with: node --env-file=.env.local dev/walk-reports.mjs <folder for screenshots>
import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import { createRequire } from "node:module";
import { admin, ana, api, APP, client, connect, line, paid, rpc, today, ws } from "../tests/live/kit.mjs";

const { chromium } = createRequire(import.meta.url)("playwright");
const out = process.argv[2] ?? "walk";
mkdirSync(out, { recursive: true });
const browser = await chromium.launch();
const errors = [];
const page = await (await browser.newContext({ viewport: { width: 1280, height: 860 } })).newPage();
page.setDefaultTimeout(9000);
page.on("pageerror", (e) => errors.push(e.message));
page.on("console", (m) => m.type() === "error" && !/favicon/.test(m.location().url) && errors.push(`${m.text()} ${m.location().url}`));
const shot = async (name) => { await page.waitForTimeout(450); await page.screenshot({ path: `${out}/${name}.png` }); };
const small = async (name) => {
  await page.setViewportSize({ width: 360, height: 780 });
  await shot(`${name}-phone`);
  // The list is wider than a phone and scrolls. Nothing above it may be.
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth && [...document.querySelectorAll("figure, main .sticky > div")].every((m) => m.getBoundingClientRect().right <= innerWidth + 1)), `${name} fits`);
  await page.setViewportSize({ width: 1280, height: 860 });
};
const tab = async (name) => { await page.getByRole("navigation", { name: "Reports" }).getByRole("button", { name, exact: true }).click(); };
const T = today();
const month = (n) => { const [y, m] = T.split("-").map(Number); return new Date(Date.UTC(y, m - 1 + n, 1)).toISOString().slice(0, 10); };
const plus = (day, n) => new Date(Date.parse(day) + n * 86_400_000).toISOString().slice(0, 10);
const set = async (method, path, body) => { const r = await api(admin, method, path, body); assert.ok(r.ok, `${path}: ${JSON.stringify(r.data)}`); return r.data; };
let failed = null;
try {
  await connect();
  await page.goto(`${APP}/reports`);
  await page.getByLabel("Email", { exact: true }).fill(ana.email);
  await page.getByLabel("Password", { exact: true }).fill(ana.password ?? "long-enough-password");
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await page.getByText("No monthly revenue yet").waitFor();
  await shot("0-new");
  await small("0-new");

  const NAMES = ["Summit Roofing", "Harbor Law", "Northwind Dental", "Blue Fern Yoga", "Cedar & Stone Landscaping", "Okafor Orthodontics", "Pine Street Veterinary", "Lakeside Plumbing", "Marlowe Interiors", "Tidewater Kitchens", "Union Tax", "Vega Fitness"];
  const PRICES = [420000, 285000, 195000, 95000, 160000, 240000, 180000, 120000, 350000, 145000, 210000, 90000];
  const all = [];
  for (const [i, name] of NAMES.entries()) {
    const c = await client();
    await rpc(ana, "update_record", { p_type: "company", p_id: c.id, p_key: "name", p_value: name });
    const lines = [line({ price: PRICES[i], name: ["SEO retainer", "Google Ads", "Local SEO"][i % 3] }), ...(i % 4 === 1 ? [line({ id: "s", name: "Website", price: 240000, every: "once" })] : []), ...(i % 5 === 2 ? [line({ id: "q", name: "Content review", price: 60000, every: "quarter" })] : [])];
    await paid(c, { lines, min_months: i % 3 === 0 ? 12 : i % 3 === 1 ? 6 : 0 });
    const start = plus(month(-22 + i * 2 - (i > 10 ? 1 : 0)), (i * 5) % 26);
    // A quarterly service counts for a third.
    const worth = PRICES[i] + (i % 5 === 2 ? 20000 : 0);
    const days = [[start, worth - (i % 3 === 0 ? 30000 : 0)]];
    if (i % 3 === 0) days.push([plus(start, 200), worth]);
    if (i === 4) days.push([month(-5), 0, "paused"], [month(-3), worth]);
    if (i === 6) days.push([month(-4), worth - 60000], [month(-2), worth]);
    await set("DELETE", `revenue_days?company_id=eq.${c.id}`);
    await set("POST", "revenue_days", days.filter(([d]) => d <= T).map(([day, monthly, status = "active"]) => ({ company_id: c.id, workspace_id: ws, day, monthly, status, currency: "USD" })));
    // A signed quote can't be changed, so the old ones are written as signed: sent some days before the start.
    const old = (await api(ana, "POST", "quotes?select=id", { workspace_id: ws, company_id: c.id, contact_id: c.who, title: "Start", lines })).data[0];
    await rpc(ana, "quote_send", { p_id: old.id });
    await set("PATCH", `quotes?id=eq.${old.id}`, { status: "signed", signature: { name: "Ana Ruiz", on: plus(start, -1) }, sent_at: `${plus(start, -(i % 7) - 1)}T15:00:00Z`, signed_at: `${plus(start, -1)}T15:00:00Z` });
    await set("PATCH", `billing?company_id=eq.${c.id}`, { started_on: start });
    const [y] = await set("GET", `payments?company_id=eq.${c.id}&select=id,amount`);
    await set("PATCH", `payments?id=eq.${y.id}`, { amount: y.amount * Math.max(1, 23 - i * 2) });
    if (i === 7 || i === 9) await rpc(ana, "billing_end", { p_company: c.id, p_now: true });
    all.push(c);
  }
  // Quotes that didn't make it, and some still open.
  for (let i = 0; i < 14; i++) {
    const c = all[i % all.length];
    const q = (await api(ana, "POST", "quotes?select=id,token", { workspace_id: ws, company_id: c.id, contact_id: c.who, title: "More work", lines: [line({ name: ["Google Ads", "Website", "SEO retainer", "Reputation management"][i % 4], price: 80000 + i * 7000, every: i % 4 === 1 ? "once" : "month" })] })).data[0];
    await rpc(ana, "quote_send", { p_id: q.id });
    if (i % 3 === 0) await rpc(null, "quote_decline", { p_token: q.token, p_version: 1, p_reason: "Not now" });
    const sent = plus(month(-(i % 11)), 3);
    await set("PATCH", `quotes?id=eq.${q.id}`, { sent_at: `${sent <= T ? sent : T}T15:00:00Z`, ...(i % 3 === 1 ? { expires_on: plus(T, -2) } : {}) });
  }
  for (const [i, late] of [0, 12, 40, 75, 130, 8].entries()) {
    const c = all[i];
    const s = (await api(ana, "POST", "sales?select=id", { workspace_id: ws, company_id: c.id, contact_id: c.who, lines: [line({ name: "Landing page", price: 90000 + i * 42000, every: "once" })], ...(i === 0 ? { plan: [{ id: "p1", name: "Start", when: "start", percent: 40 }, { id: "p2", name: "Launch", when: "date", on: plus(month(3), 9) }] } : {}) })).data[0];
    assert.ok((await rpc(ana, "sale_send", { p_id: s.id })).ok);
    await set("PATCH", `invoices?sale_id=eq.${s.id}`, { due_on: plus(T, late ? -late : 7) });
  }

  await page.reload();
  await page.getByText("Lakeside Plumbing").first().waitFor();
  await shot("1-revenue");
  await page.locator("[data-col]").nth(6).hover();
  await shot("1-revenue-hover");
  await small("1-revenue");
  await page.getByRole("radio", { name: "24 months" }).click();
  await page.getByText("Last 24 months").first().waitFor();
  await page.waitForFunction(() => document.querySelectorAll("[data-col]").length > 12);
  await shot("2-two-years");
  await small("2-two-years");
  await page.getByRole("radio", { name: "Changes" }).click();
  await page.locator("[data-col]").nth(18).hover();
  await shot("3-changes");
  await small("3-changes");
  // With the keyboard too.
  await page.getByRole("group", { name: "What changed monthly revenue, by month" }).focus();
  await page.keyboard.press("ArrowLeft");
  await page.keyboard.press("ArrowLeft");
  assert.match(await page.locator("figcaption").innerText(), /^\w+ \d{4}: New /);

  await tab("Quotes");
  await page.getByText("Time to sign").waitFor();
  await page.locator("[data-col]").nth(8).hover();
  await shot("4-quotes");
  await small("4-quotes");
  await page.getByRole("radio", { name: "By service" }).click();
  await shot("5-by-service");
  await small("5-by-service");
  await page.getByRole("list", { name: "Share signed by service" }).getByRole("button", { name: /Google Ads/ }).click();
  await page.getByText(/Services/).last().waitFor();
  await shot("5-by-service-filtered");

  await tab("Forecast");
  await page.getByText("Minimum term").first().waitFor();
  await page.locator("[data-col]").nth(3).hover();
  await shot("6-forecast");
  await small("6-forecast");

  await tab("Unpaid");
  await page.getByText("Past the due date").waitFor();
  await shot("7-unpaid");
  await small("7-unpaid");

  await tab("Clients");
  await page.getByText("Paid in total").first().waitFor();
  await shot("8-clients");
  await small("8-clients");
  // A wide list scrolls sideways, and what's above it stays.
  await page.setViewportSize({ width: 700, height: 860 });
  const x = () => page.getByText("Paid in total").first().evaluate((e) => Math.round(e.getBoundingClientRect().left));
  const was = await x();
  await page.locator("table").last().evaluate((t) => { let e = t; while (e && getComputedStyle(e).overflowX !== "auto") e = e.parentElement; e.scrollLeft = 260; });
  await page.waitForTimeout(200);
  assert.equal(await x(), was, "the figures stay in place");
  await page.getByText("Paid in total").first().evaluate((e) => { while (e && getComputedStyle(e).overflowY !== "auto") e = e.parentElement; e.scrollTop = 420; });
  await shot("9-scrolled");
} catch (e) {
  failed = e;
  await page.screenshot({ path: `${out}/failed.png` });
}
await browser.close();
if (failed) throw failed;
assert.deepEqual(errors, []);
console.log("Reports work");
