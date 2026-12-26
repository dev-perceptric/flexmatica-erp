// Walks an agency's brand in a real browser: sign-up with a website, the brand found there, a site that can't be read, the
// settings, and the client's page wearing it. Needs the app and the local services. Run with:
// node --env-file=.env.local dev/walk-brand.mjs <folder for screenshots>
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
const open = async (size = { width: 1280, height: 860 }) => {
  const page = await (await browser.newContext({ viewport: size, permissions: ["clipboard-read", "clipboard-write"] })).newPage();
  page.setDefaultTimeout(9000);
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => m.type() === "error" && !/favicon|\/font|api\/brand/.test(m.location().url) && errors.push(`${m.text()} ${m.location().url}`));
  return page;
};
const page = await open();
const shot = async (name, p = page) => { await p.waitForTimeout(500); await p.screenshot({ path: `${out}/brand-${name}.png` }); };
const button = (name, p = page) => p.getByRole("button", { name, exact: true });
const signUp = async (p, name, site) => {
  await p.goto(`${APP}/login`);
  await button("Create an account", p).click();
  await p.getByLabel("Email", { exact: true }).fill(`${name.replace(" ", "-")}-${Date.now()}@agency.test`);
  await p.getByLabel("Password").fill("long-enough-password");
  await button("Create account", p).click();
  for (const title of ["Your role", "Agency size"]) {
    await p.getByRole("heading", { name: title }).waitFor();
    await button("Skip", p).click();
  }
  await p.getByLabel("Agency name").fill(name);
  await p.getByLabel("Country").click();
  await p.keyboard.type("united st");
  await p.keyboard.press("Enter");
  if (site) await p.getByLabel("Website").fill(site);
  await button("Continue", p).click();
};
const css = async (loc, what) => { await page.waitForTimeout(400); return loc.evaluate((e, w) => getComputedStyle(e)[w], what); };
const dark = async (img) => img.evaluate(async (i) => { await i.decode(); const c = document.createElement("canvas"); c.width = i.naturalWidth; c.height = i.naturalHeight; const x = c.getContext("2d"); x.drawImage(i, 0, 0); return [c.width, c.height, ...x.getImageData(c.width / 2, 3, 1, 1).data]; });
let failed = null;
try {
  await page.goto(`${APP}/login`);
  await signUp(page, "Bright Search", "bright.test");
  await page.getByRole("heading", { name: "Agency brand" }).waitFor();
  assert.equal(await page.getByLabel("Main color", { exact: true }).inputValue(), "#0f766e");
  assert.equal(await css(page.locator('article [data-kind="primary"]'), "backgroundColor"), "rgb(15, 118, 110)");
  assert.equal(await css(page.locator('article [data-kind="primary"]'), "borderRadius"), "24px");
  assert.equal(await css(page.locator('article [data-kind="primary"]'), "cornerShape"), "superellipse(1)");
  const [w, h] = await dark(page.getByAltText("Agency logo"));
  assert.ok(w / h > 4 && w <= 480, `${w}x${h}: the empty space around the logo is gone`);
  await shot("1-found");
  // Another color, typed in words a person would use, and one that isn't a color.
  await page.getByLabel("Main color", { exact: true }).fill("rgb(29 78 216)");
  await page.keyboard.press("Enter");
  assert.equal(await css(page.locator('article [data-kind="primary"]'), "backgroundColor"), "rgb(29, 78, 216)");
  await page.getByLabel("Main color", { exact: true }).fill("bluish");
  assert.equal(await page.getByLabel("Main color", { exact: true }).getAttribute("aria-invalid"), "true");
  await page.getByRole("radio", { name: "#0f766e" }).first().click();
  await button("Continue").click();
  await page.getByRole("heading", { name: "Services", exact: true }).waitFor();
  await button("Finish later").click();
  await page.getByRole("region", { name: "Setup" }).getByText("1 of 6").waitFor();

  // It's kept, and a quote's preview wears it.
  await page.getByRole("link", { name: "Settings" }).first().click();
  await button("Brand").click();
  await page.getByLabel("Website").waitFor();
  assert.equal(await page.getByLabel("Website").inputValue(), "bright.test");
  await page.getByRole("radio", { name: "Square" }).click();
  await shot("2-settings");
  await page.reload();
  await page.getByRole("radio", { name: "Square", checked: true }).waitFor();
  // A dark website: its white logo gets the brand's color behind it.
  await page.getByLabel("Website").fill("night.test");
  await button("Import brand").click();
  await page.getByText("Circular Std is not available, so Inter is used instead.").waitFor();
  assert.deepEqual((await dark(page.getByAltText("Agency logo"))).slice(2), [124, 59, 237, 255]);
  await shot("3-dark-logo");
  await page.getByLabel("Website").fill("gone.test");
  await button("Import brand").click();
  await page.getByText("gone.test could not be read. Please add the brand by hand.").waitFor();
  assert.equal(await page.getByLabel("Main color", { exact: true }).inputValue(), "#7c3bed", "the brand stays as it was");
  await page.getByLabel("Website").fill("bright.test");
  await button("Import brand").click();
  await page.getByRole("radio", { name: "#f59e0b" }).first().waitFor();

  // What a client gets.
  await page.goto(`${APP}/meetings/availability`);
  await page.waitForTimeout(300);
  await page.goto(`${APP}/clients`);
  await page.locator("tr[data-blank]").first().waitFor();
  await page.locator('[data-cell="blank:0:name"]').click();
  await page.keyboard.type("Northwind Dental");
  await page.keyboard.press("Enter");
  await page.keyboard.press("ArrowDown");
  await page.getByRole("link", { name: "Quotes" }).first().click();
  await button("New quote").first().click();
  await shot("4-new-quote");

  // A site that can't be read still leads on, on a phone.
  const phone = await open({ width: 390, height: 844 });
  await signUp(phone, "Gone Agency", "gone.test");
  await phone.getByText("gone.test could not be read. Please add the brand by hand.").waitFor();
  assert.deepEqual(await phone.evaluate(() => [...document.querySelectorAll("main *")].filter((e) => { const r = e.getBoundingClientRect(); return !e.closest("svg, [aria-hidden]") && r.width && r.right > innerWidth + 1; }).map((e) => e.outerHTML.slice(0, 90))), []);
  await shot("5-phone", phone);
  await button("Finish later", phone).click();
  await phone.getByRole("region", { name: "Setup" }).waitFor();
  // No website at all still gets a brand by hand, or none.
  const none = await open();
  await signUp(none, "Plain Agency");
  await none.getByRole("heading", { name: "Agency brand" }).waitFor();
  await button("Finish later", none).click();
  await none.getByRole("region", { name: "Setup" }).getByText("0 of 6").waitFor();
} catch (e) {
  failed = e;
  await page.screenshot({ path: `${out}/stopped.png` });
}
console.log(failed ? `STOPPED: ${failed.message}` : "walked it all");
console.log(errors.length ? errors.join("\n") : "no errors in the browser");
await browser.close();
sites.close();
process.exit(failed || errors.length ? 1 : 0);
