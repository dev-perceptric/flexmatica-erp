// Pictures of every slide and a written contract in each style, on a computer and a phone, to look at after a change.
// Run with: node --env-file=.env.local dev/look.mjs <folder> [primary color] [heading font]
import { createRequire } from "node:module";
import assert from "node:assert/strict";
const { chromium } = createRequire("/")("playwright");
const [out = ".", primary = "#1d4ed8", heading = "Inter"] = process.argv.slice(2);
const base = process.env.APP ?? "http://localhost:3000";
const { REST_URL, SUPABASE_SECRET_KEY: secret } = process.env;
const admin = async (path, method, body) => {
  const r = await fetch(`${REST_URL}/${path}`, { method, headers: { "Content-Type": "application/json", apikey: secret, Authorization: `Bearer ${secret}`, Prefer: "return=representation" }, body: JSON.stringify(body) });
  assert.ok(r.ok, `${path}: ${r.ok ? "" : await r.text()}`);
  return r.json();
};
const browser = await chromium.launch();
const context = await browser.newContext({ viewport: { width: 1000, height: 900 }, deviceScaleFactor: 1 });
const page = await context.newPage();
page.setDefaultTimeout(12_000);
page.on("pageerror", (e) => console.log("page:", e.message));
const button = (name) => page.getByRole("button", { name, exact: true });
await page.goto(`${base}/login`);
await button("Create an account").click();
await page.getByLabel("Email", { exact: true }).fill(`look${Date.now()}@example.com`);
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
await page.getByRole("link", { name: "Proposals" }).waitFor();
const ws = await page.evaluate(() => localStorage.getItem("flexmatica:workspace"));
const png = async (c, w, h) => (await page.evaluate(([c, w, h]) => { const k = document.createElement("canvas"); [k.width, k.height] = [w, h]; const g = k.getContext("2d"); const f = g.createLinearGradient(0, 0, w, h); f.addColorStop(0, c); f.addColorStop(1, "#0f172a"); g.fillStyle = f; g.fillRect(0, 0, w, h); g.fillStyle = "#ffffff2e"; for (let i = 0; i < 6; i++) g.fillRect(w * (0.08 + i * 0.15), h * (0.85 - i * 0.12), w * 0.1, h * (0.15 + i * 0.12)); return k.toDataURL("image/png"); }, [c, w, h])).split(",")[1];
const files = await admin("files", "POST", await Promise.all([["#0f766e", 1200, 900], ["#7c3aed", 600, 600]].map(async ([c, w, h]) => ({ workspace_id: ws, kind: "image", name: "p.png", data: await png(c, w, h) }))));
const [wide, face] = files.map((f) => f.id);
await admin("services", "POST", [["SEO retainer", "Technical fixes, content and links", 180000, "month"], ["Local SEO", "Google Business Profile and citations", 60000, "month"], ["Monthly reporting", "Results and next actions", 20000, "month"], ["Site audit", "Full technical review", 90000, "once"]].map(([name, description, price, every]) => ({ workspace_id: ws, name, description, price, every })));
let n = 0;
const slide = (layout, heading, text = "", items = [], image = "") => ({ id: `s${++n}`, layout, heading, text, image, items: items.map(([title, text = "", value = "", image = ""]) => ({ title, text, value, image })) });
const slides = [
  slide("cover", "More patients from search", "A twelve-month plan for Northwind Dental"),
  slide("cover", "More patients from search", "A twelve-month plan for Northwind Dental", [], wide),
  slide("text", "Overview", "Northwind Dental ranks on page two for its main treatments. Two competitors nearby take most of those calls. This plan fixes the site first, then builds the pages patients look for."),
  slide("cards", "Goals", "", [["Visibility", "Stronger positions for the searches that matter"], ["Traffic", "More qualified visits from search"], ["Leads", "More calls, forms and bookings"]]),
  slide("services", "Services"),
  slide("pricing", "Pricing"),
  slide("steps", "Approach", "", [["Audit", "Technical health, content and competitors"], ["Strategy", "Keyword map and priorities"], ["Delivery", "Technical fixes, content and links"], ["Reporting", "Results and next actions every month"]]),
  slide("timeline", "Timeline", "", [["Foundation", "Audit, tracking and priorities", "Month 1"], ["Improvement", "Technical fixes and key pages", "Months 2 to 3"], ["Growth", "New content and links", "Month 4 onward"]]),
  slide("numbers", "Results", "A sample clinic over nine months", [["Organic calls", "", "3.1x"], ["Search traffic", "", "+182%"], ["Keywords on page one", "", "64"]]),
  slide("chart", "Growth", "Monthly visits from search for a sample clinic", [["Jan", "", "1,200"], ["Mar", "", "1,900"], ["May", "", "2,600"], ["Jul", "", "4,100"], ["Sep", "", "5,800"]]),
  slide("quote", "", "We stopped worrying about where the next patient comes from.", [["Sample Person", "Owner, Sample Clinic"]], face),
  slide("quote", "", "We stopped worrying about where the next patient comes from.", [["Sample Person", "Owner, Sample Clinic"]]),
  slide("team", "Team", "", [["Sam Lee", "Founder"], ["Kim Tran", "Content", "", face], ["Alex Ito", "Technical SEO"]]),
  slide("picture", "Local demand", "Local searches for implants grew faster than any other treatment.", [], wide),
  slide("cards", "Many", "Six things in one place", ["Audit", "Content", "Links", "Local SEO", "Reporting", "Training"].map((t) => [t, "A short sentence about it"])),
];
const [proposal] = await admin("proposals", "POST", { workspace_id: ws, name: "Every slide", slides, is_default: true });
const body = "## Services\nThe services are listed in quote {{number}} for {{client}}. **Sample text for testing only.**\n\n## Fees and payment\n{{monthly}} per month.\n- Due on the first day of each month\n- Paid by card, automatically\n\n## Term and termination\nSample text for testing only.";
const [deal] = await admin("contracts", "POST", { workspace_id: ws, name: "Service agreement", body, is_default: true });
for (const style of ["modern", "bold", "editorial"]) {
  await admin(`workspaces?id=eq.${ws}`, "PATCH", { brand: { colors: { primary, accent: "#f59e0b" }, fonts: { heading, body: "Inter" }, radius: 10, about: "", style }, signer: { name: "Sam Lee", title: "Founder", mark: `data:image/png;base64,${await page.evaluate(() => { const k = document.createElement("canvas"); [k.width, k.height] = [240, 70]; const g = k.getContext("2d"); g.lineWidth = 3; g.beginPath(); for (let i = 0; i < 220; i++) g.lineTo(10 + i, 35 + Math.sin(i / 9) * 22 * Math.cos(i / 40)); g.stroke(); return k.toDataURL().split(",")[1]; })}` } });
  for (const [device, width] of [["wide", 1000], ["phone", 390]]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto(`${base}/proposals/${proposal.id}`);
    await page.getByRole("radio", { name: "Preview" }).click();
    const all = page.locator("[data-slide]");
    await all.last().waitFor();
    await page.evaluate(async () => { document.querySelectorAll("img").forEach((i) => (i.loading = "eager")); await document.fonts.ready; });
    await page.waitForTimeout(500);
    for (let i = 0; i < slides.length; i++) await all.nth(i).screenshot({ path: `${out}/${style}-${device}-${String(i + 1).padStart(2, "0")}.png` });
    await page.goto(`${base}/contracts/${deal.id}`);
    await page.getByRole("radio", { name: "Preview" }).click();
    await page.getByRole("article").screenshot({ path: `${out}/${style}-${device}-contract.png` });
  }
}
await page.setViewportSize({ width: 1440, height: 1000 });
for (const kind of ["proposals", "contracts"]) { await page.goto(`${base}/${kind}/templates`); await page.getByRole("table").waitFor(); await page.waitForTimeout(400); await page.screenshot({ path: `${out}/page-${kind}.png` }); }
await browser.close();
