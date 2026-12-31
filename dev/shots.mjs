// Pictures of every screen of the agency dev/demo.mjs made, with what the browser complained about and what's wider than the
// screen. Run with: node dev/shots.mjs <file.json> <folder> [width,width] [only these names, with commas]
import { mkdirSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
const { chromium } = createRequire(import.meta.url)("playwright");
const [file, out, widths = "1440,390", only = ""] = process.argv.slice(2);
const APP = process.env.APP ?? "http://localhost:3000", demo = JSON.parse(readFileSync(file, "utf8")), names = only.split(",").filter(Boolean);
const browser = await chromium.launch(), lines = [];
mkdirSync(out, { recursive: true });
const first = await (await browser.newContext()).newPage();
await first.goto(`${APP}/login`);
await first.getByLabel("Email", { exact: true }).fill(demo.email);
await first.getByLabel("Password").fill("long-enough-password");
await first.keyboard.press("Enter");
await first.getByRole("link", { name: "Clients" }).first().waitFor();
const storageState = await first.context().storageState();
for (const width of widths.split(",").map(Number)) {
  const size = { width, height: width < 600 ? 844 : 900 }, phone = width < 600;
  const inside = await browser.newContext({ viewport: size, storageState, hasTouch: phone }), outside = await browser.newContext({ viewport: size, hasTouch: phone });
  const list = [...Object.entries(demo.pages).map((x) => [inside, ...x]), ...Object.entries(demo.open).map((x) => [outside, ...x])].filter(([, n]) => !names.length || names.includes(n));
  await Promise.all(Array.from({ length: 4 }, async () => {
    for (let next = list.shift(); next; next = list.shift()) {
      const [context, name, path] = next, page = await context.newPage();
      page.on("pageerror", (e) => lines.push(`${width} ${name}: ${e.message.slice(0, 200)}`));
      try {
        await page.goto(APP + path, { timeout: 60_000 });
        await page.locator("h1, h2, article").first().waitFor({ timeout: 20_000 });
        await page.waitForFunction(() => !document.querySelector('[aria-label="Loading"]'), null, { timeout: 8_000 }).catch(() => lines.push(`${width} ${name}: still loading`));
        await page.waitForTimeout(500);
        if (await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1)) lines.push(`${width} ${name}: too wide`);
        await page.screenshot({ path: `${out}/${width}-${name}.png` });
      } catch (e) { lines.push(`${width} ${name}: ${e.message.split("\n")[0]}`); }
      await page.close();
    }
  }));
}
await browser.close();
console.log(lines.sort().join("\n") || "no complaints");
