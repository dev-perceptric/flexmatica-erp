// Walks the setup guide in a real browser: every step answered, left halfway and picked up again, skipped through on a phone.
// Needs the app, the local services and npm run stripe. Run with:
// node --env-file=.env.local dev/walk-setup.mjs <folder for screenshots>
import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import { createRequire } from "node:module";
import { serve } from "./fake-sites.mjs";

const { chromium } = createRequire(import.meta.url)("playwright");
const APP = process.env.APP ?? "http://127.0.0.1:3000";
const out = process.argv[2] ?? "walk";
mkdirSync(out, { recursive: true });
const sites = await serve();
const browser = await chromium.launch();
const errors = [];
const open = async (viewport = { width: 1280, height: 800 }) => {
  const p = await (await browser.newContext({ viewport, locale: "en-US", timezoneId: "Europe/London", permissions: ["clipboard-read", "clipboard-write"] })).newPage();
  p.setDefaultTimeout(9000);
  p.on("pageerror", (e) => errors.push(e.message));
  p.on("console", (m) => m.type() === "error" && !/favicon|\/font|api\/brand/.test(m.location().url) && errors.push(`${m.text()} ${m.location().url}`));
  p.press = (name) => p.getByRole("button", { name, exact: true }).click();
  p.step = async (name) => { await p.getByRole("heading", { name, exact: true }).waitFor(); assert.deepEqual(await p.evaluate(() => [...document.querySelectorAll("main *")].filter((e) => { const r = e.getBoundingClientRect(); return !e.closest("svg") && r.width && r.right > innerWidth + 1; }).map((e) => e.outerHTML.slice(0, 90))), [], `${name} fits`); };
  p.shot = async (name, wait = 900) => { await p.waitForTimeout(wait); await p.screenshot({ path: `${out}/setup-${name}.png` }); };
  p.at = (n) => p.getByRole("progressbar", { name: "Setup" }).getAttribute("aria-valuetext").then((t) => assert.equal(t, n));
  p.lit = () => p.locator("[data-setup-figure] g > .sil.hi").count();
  return p;
};
const signUp = async (p, email) => {
  await p.goto(`${APP}/login`);
  await p.press("Create an account");
  await p.getByLabel("Email", { exact: true }).fill(email);
  await p.getByLabel("Password").fill("long-enough-password");
  await p.press("Create account");
  await p.step("Your role");
};
const page = await open();
let failed = null;
try {
  // The agency: guessed from a work email.
  const n = Date.now();
  await signUp(page, `ana-${n}@bright-search.test`);
  await page.at("1 of 8");
  assert.equal(await page.getByRole("button", { name: "Skip" }).count(), 1);
  await page.shot("01-role-empty", 1200);
  await page.getByRole("radio", { name: "Founder" }).click();
  await page.keyboard.press("ArrowRight");
  assert.equal(await page.getByRole("radio", { name: "CEO", exact: true }).getAttribute("aria-checked"), "true", "arrow keys work");
  await page.getByRole("radio", { name: "CMO" }).click();
  await page.shot("02-role", 1500);
  await page.press("Continue");
  await page.step("Agency size");
  await page.at("2 of 8");
  await page.getByRole("radiogroup", { name: "Team members" }).getByText("Just me").click();
  await page.at("2 of 8");
  await page.press("Continue");
  await page.step("Agency details");
  await page.at("3 of 7");
  await page.press("Back");
  await page.getByRole("radiogroup", { name: "Team members" }).getByText("6–10").click();
  await page.getByRole("radiogroup", { name: "Active clients" }).getByText("11–25").click();
  await page.shot("03-size", 1500);
  await page.press("Continue");
  // Before there's an agency, a reload still finds the answers.
  await page.step("Agency details");
  await page.reload();
  await page.step("Your role");
  assert.equal(await page.getByRole("radio", { name: "CMO" }).getAttribute("aria-checked"), "true");
  await page.press("Continue");
  assert.equal(await page.getByRole("radiogroup", { name: "Team members" }).getByText("6–10").evaluate((e) => e.closest("button").getAttribute("aria-checked")), "true");
  await page.press("Continue");
  await page.step("Agency details");
  assert.equal(await page.getByLabel("Agency name").inputValue(), "Bright Search");
  assert.equal(await page.getByLabel("Website").inputValue(), "bright-search.test");
  await page.getByRole("combobox", { name: "Currency" }).or(page.getByLabel("Currency")).first().getByText("GBP").waitFor();
  assert.equal(await page.getByRole("button", { name: "Finish later" }).count(), 0);
  await page.getByLabel("Country").getByText("United Kingdom").waitFor();
  const country = async (typed) => { await page.getByLabel("Country").click(); await page.keyboard.type(typed); await page.keyboard.press("Enter"); };
  await country("vietn");
  await page.getByText("not available in Vietnam").waitFor();
  await page.shot("1-country", 600);
  await country("united k");
  await page.getByText("not available in Vietnam").waitFor({ state: "detached" });
  await page.getByLabel("Website").fill("bright.test");
  await page.shot("1-agency", 1600);
  await page.route("**/api/brand", async (r) => { await new Promise((ok) => setTimeout(ok, 1500)); await r.continue(); });
  await page.press("Continue");
  await page.locator('[data-setup-figure="reader"]').waitFor();
  await page.shot("2-reading", 800);

  // The brand, and the services its website lists.
  await page.step("Agency brand");
  await page.at("4 of 8");
  await page.shot("3-brand");
  await page.press("Continue");
  await page.step("Services");
  await page.getByLabel("Service name").first().waitFor();
  assert.deepEqual(await page.getByLabel("Service name").evaluateAll((all) => all.map((e) => e.value)), ["Local SEO", "Technical SEO Audit", "Content marketing"]);
  await page.getByRole("checkbox", { name: "Local SEO" }).click();
  await page.waitForTimeout(100);
  await page.press("Continue");
  await page.getByText("Price required").waitFor();
  await page.waitForFunction(() => document.activeElement?.ariaLabel === "Price"); // the cursor follows the message by one frame
  await page.keyboard.type("1200");
  await page.getByRole("checkbox", { name: "Technical SEO Audit" }).click();
  await page.waitForTimeout(100);
  await page.keyboard.type("850");
  await page.press("Add service");
  await page.waitForTimeout(100);
  await page.keyboard.type("Digital PR");
  await page.keyboard.press("Tab");
  await page.getByLabel("Price").last().fill("600");
  assert.equal(await page.getByText("One-time").count(), 1, "an audit is billed once");
  await page.shot("4-services", 1200);
  await page.press("Continue");

  // Left halfway: the same step opens again, and going back doesn't add anything twice.
  await page.step("Payments");
  await page.reload();
  await page.step("Payments");
  await page.press("Back");
  await page.step("Services");
  await page.getByLabel("Service name").first().waitFor();
  assert.deepEqual(await page.getByLabel("Service name").evaluateAll((all) => all.map((e) => e.value)), ["Local SEO", "Technical SEO Audit", "Digital PR", "Content marketing"]);
  assert.match(await page.getByLabel("Price").first().inputValue(), /£1,200/);
  await page.getByRole("checkbox", { name: "Digital PR" }).click();
  await page.press("Continue");
  await page.step("Payments");
  await page.shot("5-payments", 3600);
  await page.press("Connect Stripe");
  await page.waitForURL(/12112/);
  await page.locator("a, button").first().click();
  await page.step("Payments");
  await page.getByText("Connected", { exact: true }).waitFor();
  assert.equal(new URL(page.url()).search, "");
  await page.press("Continue");

  // Availability.
  await page.step("Meeting availability");
  await page.press("Friday");
  await page.shot("6-availability", 1300);
  await page.getByText("/book/bright-search").waitFor();
  await page.press("Continue");

  // The team.
  await page.step("Team");
  await page.at("8 of 8");
  await page.getByLabel("Email addresses").fill(`sam-${n}@bright-search.test, lee-${n}@bright-search.test, bob@`);
  await page.getByRole("button", { name: /^(Send|Create) invitations$/ }).click();
  await page.getByText("bob@ is not an email address").waitFor();
  await page.getByLabel("Email addresses").fill(`sam-${n}@bright-search.test, lee-${n}@bright-search.test`);
  await page.getByRole("button", { name: /^(Send|Create) invitations$/ }).click();
  await page.getByText("Invited").nth(1).waitFor();
  await page.getByRole("button", { name: "Copy invitation link" }).first().click();
  assert.match(await page.evaluate(() => navigator.clipboard.readText()), /\/invite\/\w{64}$/);
  await page.shot("7-team", 1200);
  await page.press("Continue");
  await page.step("Setup complete");
  await page.shot("8-done", 3600);
  await page.press("Open Flexmatica");

  // Everything it asked is where it belongs.
  await page.getByRole("region", { name: "Setup" }).getByText("4 of 6").waitFor();
  assert.equal(new URL(page.url()).pathname, "/");
  await page.shot("9-home");
  await page.getByRole("link", { name: "Settings" }).first().click();
  await page.getByRole("button", { name: "Services", exact: true }).click();
  const services = page.getByRole("region", { name: "Services" });
  await services.getByText("£1,200.00/mo").waitFor();
  await services.getByText("£850.00", { exact: true }).waitFor();
  assert.equal(await services.getByText("Digital PR").count(), 0);
  await page.getByRole("link", { name: "Home" }).first().click();
  // The guide can be opened again, with what's known.
  await page.press("Setup guide");
  await page.step("Your role");
  assert.equal(await page.getByRole("radio", { name: "CMO" }).getAttribute("aria-checked"), "true");
  await page.press("Continue");
  await page.step("Agency size");
  await page.press("Continue");
  await page.step("Agency details");
  assert.equal(await page.getByLabel("Website").inputValue(), "bright.test");
  sites.seen.length = 0;
  await page.press("Continue");
  await page.step("Agency brand");
  assert.equal(sites.seen.length, 0, "the same website isn't read twice");
  await page.press("Finish later");
  await page.getByRole("region", { name: "Setup" }).waitFor();

  // A personal address, no website, on a phone, skipping what can be skipped.
  const phone = await open({ width: 390, height: 844 });
  await signUp(phone, `pat-${n}@gmail.com`);
  await phone.getByRole("radio", { name: "Freelancer" }).click();
  await phone.shot("p01-role", 1300);
  await phone.press("Continue");
  await phone.step("Agency size");
  await phone.getByRole("radiogroup", { name: "Team members" }).getByText("Just me").click();
  await phone.getByRole("radiogroup", { name: "Active clients" }).getByText("1–10", { exact: true }).click();
  await phone.shot("p02-size", 1300);
  await phone.press("Continue");
  await phone.step("Agency details");
  assert.equal(await phone.getByLabel("Agency name").inputValue(), "");
  await phone.getByLabel("Agency name").fill("Plain Agency");
  await phone.shot("p1-agency", 1300);
  await phone.keyboard.press("Enter");
  await phone.step("Agency brand");
  await phone.press("Continue");
  await phone.step("Services");
  assert.equal(await phone.getByLabel("Service name").first().inputValue(), "SEO retainer");
  await phone.getByRole("checkbox", { name: "SEO retainer" }).click();
  await phone.shot("p2-services", 1200);
  await phone.getByRole("checkbox", { name: "SEO retainer" }).click();
  await phone.press("Skip");
  await phone.step("Payments");
  await phone.press("Skip");
  await phone.step("Meeting availability");
  await phone.shot("p3-availability", 1200);
  await phone.press("Continue");
  await phone.step("Setup complete");
  await phone.press("Open Flexmatica");
  await phone.getByRole("region", { name: "Setup" }).waitFor();
} catch (e) {
  failed = e;
  for (const c of browser.contexts()) for (const p of c.pages()) await p.screenshot({ path: `${out}/stopped.png` });
}
console.log(failed ? `STOPPED: ${failed.message}` : "walked it all");
console.log(errors.length ? errors.join("\n") : "no errors in the browser");
await browser.close();
sites.close();
process.exit(failed || errors.length ? 1 : 0);
