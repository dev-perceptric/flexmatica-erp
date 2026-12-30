// The website as visitors get it, from a running app: node dev/walk-site.mjs <folder for pictures>
// Nothing may come from another address, every link leads somewhere, and the text is there before any script runs.
import { createRequire } from "node:module";
const { chromium } = createRequire("/")("playwright");
const dir = process.argv[2], app = new URL(process.env.APP ?? "http://127.0.0.1:3000"), site = `http://flexmatica.com:${app.port}`;
const browser = await chromium.launch({ args: [`--host-resolver-rules=MAP flexmatica.com ${app.hostname}, MAP * ~NOTFOUND`, "--no-proxy-server"] });
const problems = [], must = (ok, what) => ok || problems.push(what);

async function visit(name, width, height, more = {}, path = "/") {
  const page = await (await browser.newContext({ viewport: { width, height }, ...more })).newPage();
  page.on("pageerror", (e) => problems.push(`${name}: ${e.message}`));
  page.on("request", (r) => must(r.url().startsWith(site) || r.url().startsWith("data:"), `${name}: asks ${r.url()}`));
  page.on("response", (r) => must(r.status() < 400, `${name}: ${r.status()} ${r.url()}`));
  await page.goto(site + path);
  must((await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)) <= 0, `${name}: scrolls sideways`);
  const tall = await page.evaluate(() => document.documentElement.scrollHeight);
  let n = 0;
  for (let y = 0; y < tall; y += height * 0.9) {
    await page.evaluate((top) => scrollTo({ top, behavior: "instant" }), y);
    await page.waitForTimeout(500);
    await page.screenshot({ path: `${dir}/site-${name}-${n++}.png` });
  }
  must(await page.evaluate(() => [...document.images].every((i) => !i.checkVisibility() || i.naturalWidth > 0)), `${name}: a picture is missing`);
  return page;
}

const plain = async () => {
  const page = await visit("plain", 1280, 860, { javaScriptEnabled: true, reducedMotion: "reduce" });
  const raw = await (await page.context().newPage()).request.get(`${app.origin}/`, { headers: { Host: "flexmatica.com" } }).then((r) => r.text());
  for (const words of ["Electronic signatures", "Failed payments", "Lead forms", "Stripe is available in 44 countries", "Which clients are overdue?"]) must(raw.includes(words), `not in the page itself: ${words}`);
};
const desk = async () => {
  const page = await visit("desk", 1440, 900);
  for (const href of await page.$$eval("a[href^='#']", (a) => a.map((x) => x.getAttribute("href")))) must(await page.locator(href).count(), `no part named ${href}`);
  const away = new Set(await page.$$eval("a[href^='http']", (a) => a.map((x) => x.href)));
  must([...away].sort().join(" ") === "https://app.flexmatica.com/login https://app.flexmatica.com/login?new", `links to ${[...away].join(" ")}`);
  must((await page.$$eval("a[href^='/']", (a) => a.map((x) => x.getAttribute("href")))).sort().join(" ") === "/privacy /terms", "the footer misses a legal page");
  await page.locator("#q0").focus();
  await page.keyboard.press("ArrowRight");
  must(await page.getByText("What did we quote Northwind Dental?").isVisible(), "the ChatGPT questions don't change");
  await page.locator("#many").fill("20");
  must((await page.locator("#o3").textContent()) === "$432,000", "the calculator is wrong");
  const loaded = await page.evaluate(async () => (await document.fonts.ready, [...document.fonts].filter((f) => f.status === "loaded").length));
  must(loaded === 4, `${loaded} of 4 fonts`);
};
const legal = async (at, title) => {
  const page = await visit(at, 1280, 860, {}, `/${at}`);
  must((await page.locator("h1").textContent()) === title, `/${at} isn't the ${title}`);
  for (const href of await page.$$eval("a[href^='#']", (a) => a.map((x) => x.getAttribute("href")))) must(await page.locator(href).count(), `/${at} has no part named ${href}`);
  await visit(`${at}-phone`, 390, 844, {}, `/${at}`);
};
await Promise.all([legal("privacy", "Privacy Policy"), legal("terms", "Terms of Service"), desk(), plain(), visit("phone", 390, 844), visit("tablet", 720, 900)]);
await browser.close();
console.log(problems.length ? problems.join("\n") : "No problems on the website.");
process.exit(problems.length ? 1 : 0);
