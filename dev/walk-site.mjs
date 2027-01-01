// The website as visitors get it, from a running app: node dev/walk-site.mjs <folder for pictures>
// Nothing may come from another address, every link leads somewhere, and the text is there before any script runs.
import { readdirSync } from "node:fs";
import { createRequire } from "node:module";
import { PLANS } from "../src/lib/plan.ts";
const { chromium } = createRequire("/")("playwright");
const dir = process.argv[2], app = new URL(process.env.APP ?? "http://127.0.0.1:3000"), site = `http://flexmatica.com:${app.port}`;
const browser = await chromium.launch({ args: [`--host-resolver-rules=MAP flexmatica.com ${app.hostname}, MAP * ~NOTFOUND`, "--no-proxy-server"] });
const problems = [], must = (ok, what) => ok || problems.push(what);

async function visit(name, width, height, more = {}) {
  const page = await (await browser.newContext({ viewport: { width, height }, ...more })).newPage();
  page.on("pageerror", (e) => problems.push(`${name}: ${e.message}`));
  page.on("request", (r) => must(r.url().startsWith(site) || r.url().startsWith("data:"), `${name}: asks ${r.url()}`));
  page.on("response", (r) => must(r.status() < 400, `${name}: ${r.status()} ${r.url()}`));
  await page.goto(site);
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
  for (const words of ["Electronic signatures", "go out for you", "Time tracking", "Everything that's included", "by the size of your team", "Lead forms", "Stripe is available in 44 countries", "Who should I follow up with today?"]) must(raw.includes(words), `not in the page itself: ${words}`);
};
const desk = async () => {
  const page = await visit("desk", 1440, 900);
  for (const href of await page.$$eval("a[href^='#']", (a) => a.map((x) => x.getAttribute("href")))) must(await page.locator(href).count(), `no part named ${href}`);
  // Two rows of tabs, each with the arrow keys.
  await page.locator("#w0").focus();
  await page.keyboard.press("ArrowRight");
  must((await page.locator("#workpic").getAttribute("src")) === "/site/timeline.webp", "the project pictures don't change");
  await page.locator("#q0").focus();
  await page.keyboard.press("ArrowRight");
  must((await page.locator("#talk .me").textContent()) === "Write a short follow-up to Granite Fitness", "the questions don't change");
  await page.getByRole("button", { name: /Send this question/ }).click();
  must((await page.locator("#talk .me").textContent()) === "What did we quote Northwind Dental?", "the next question isn't asked");
  await page.getByRole("button", { name: "Claude", exact: true }).click();
  must(await page.getByText("Claude is AI and can make mistakes").isVisible(), "Claude's window doesn't show");
  // 20 clients at $2,000: 5 by bank at the $5 most, 15 by card at $58.30.
  for (const [id, n] of [["many", 20], ["fee", 2000], ["bank", 5], ["team", 7], ["tools", 200]]) await page.locator(`#${id}`).fill(String(n));
  const sums = () => page.locator(".bill dd").allTextContents();
  must((await sums()).join(" ") === "$40,000.00 \u2212$874.50 \u2212$25.00 \u2212$129.00 $38,971.50", `the month is wrong: ${await sums()}`);
  must((await page.locator("#b-tools").textContent()) === "You'd also spend $71 less on tools each month.", "the tools are wrong");
  await page.getByRole("button", { name: "Year", exact: true }).click();
  must((await sums()).join(" ") === "$480,000.00 \u2212$10,494.00 \u2212$300.00 \u2212$1,548.00 $467,658.00", `the year is wrong: ${await sums()}`);
  // The plan follows the team.
  for (const [team, plan] of [[2, "Solo"], [3, "Agency"], [10, "Agency"], [11, "Studio"]]) {
    await page.locator("#team").fill(String(team));
    must((await page.locator("#b-plan").textContent()) === `${plan} plan, no commission`, `${team} people don't get ${plan}`);
  }
  // The same names, prices and sizes as in the app.
  const cards = await page.locator("#tiers > li").evaluateAll((l) => l.map((x) => [x.dataset.plan, x.querySelector(".n").textContent, x.querySelector(".n + p").textContent].join(" ")));
  must(cards.join() === PLANS.map((p) => `${p.name} $${p.price} a month for up to ${p.seats} people`).join(), `the plans differ from the app's: ${cards}`);
  // Fewer clients than bank payments: the second follows.
  await page.locator("#many").fill("3");
  must((await page.locator("#o-bank").textContent()) === "3 of 3", "more clients pay by bank than there are");
  const loaded = await page.evaluate(async () => (await document.fonts.ready, [...document.fonts].filter((f) => f.status === "loaded").length));
  must(loaded === 4, `${loaded} of 4 fonts`);
};
/* The other pages: no mistakes, nothing wider than the screen, every link leads to a page that's there. */
const pages = readdirSync(new URL("../public/site/", import.meta.url)).filter((f) => f.endsWith(".html") && f !== "index.html").map((f) => `/${f.slice(0, -5)}`);
const links = new Set(), titles = new Map();
const look = async (paths) => {
  const page = await (await browser.newContext({ reducedMotion: "reduce" })).newPage();
  let at = "";
  page.on("pageerror", (e) => problems.push(`${at}: ${e.message}`));
  page.on("request", (r) => must(r.url().startsWith(site) || r.url().startsWith("data:"), `${at}: asks ${r.url()}`));
  page.on("response", (r) => must(r.status() < 400, `${at}: ${r.status()} ${r.url()}`));
  for (at of paths) {
    await page.goto(site + at);
    for (const width of [1440, 1010, 900, 720, 390, 320]) {
      await page.setViewportSize({ width, height: 900 });
      const over = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
      must(over <= 0, `${at} at ${width}: ${over} too wide`);
    }
    const seen = await page.evaluate(async () => {
      for (const i of document.images) i.loading = "eager";
      await Promise.all([...document.images].map((i) => i.decode().catch(() => {})));
      const ids = [...document.querySelectorAll("[id]")].map((x) => x.id);
      return { title: document.title, h1: document.querySelectorAll("h1").length, same: ids.filter((x, i) => ids.indexOf(x) !== i), broken: [...document.images].filter((i) => !i.naturalWidth).map((i) => i.src), silent: [...document.images].filter((i) => !i.hasAttribute("alt")).length, here: document.querySelector("link[rel=canonical]").href, links: [...document.querySelectorAll("a")].map((a) => a.getAttribute("href")) };
    });
    must(seen.h1 === 1, `${at}: ${seen.h1} main headings`);
    must(!seen.same.length, `${at}: two parts named ${seen.same}`);
    must(!seen.broken.length && !seen.silent, `${at}: pictures ${seen.broken} missing, ${seen.silent} without words`);
    must(seen.here === `https://flexmatica.com${at}`, `${at}: says it's ${seen.here}`);
    must(!titles.has(seen.title), `${at}: same title as ${titles.get(seen.title)}`);
    titles.set(seen.title, at);
    seen.links.forEach((l) => links.add(l));
  }
};
const menus = async () => {
  const page = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage(), shown = (t) => page.locator("header .drop").getByText(t, { exact: true }).isVisible();
  await page.goto(`${site}/pricing`);
  await page.locator("header summary", { hasText: "Product" }).focus();
  await page.keyboard.press("Enter");
  must(await shown("Client portal"), "the Product menu doesn't open with the keyboard");
  await page.locator("header summary", { hasText: "Who it's for" }).click();
  must(await shown("SEO agencies") && !(await shown("Client portal")), "two menus are open at once");
  await page.keyboard.press("Escape");
  must(!(await shown("SEO agencies")), "Escape doesn't close the menu");
  await page.locator("header summary", { hasText: "Resources" }).click();
  await page.mouse.click(700, 850);
  must(!(await shown("How it works")), "a click beside the menu doesn't close it");
  await page.locator("header summary", { hasText: "Resources" }).click();
  await page.locator("header .drop").getByText("FAQ", { exact: true }).click();
  await page.waitForURL(`${site}/#answers`);
  // Without scripts, and on a phone.
  const small = await (await browser.newContext({ viewport: { width: 390, height: 844 }, javaScriptEnabled: false })).newPage();
  await small.goto(`${site}/pricing`);
  await small.getByLabel("Menu", { exact: true }).click();
  await small.locator(".sheet").getByText("Automations", { exact: true }).click();
  await small.waitForURL(`${site}/workflow-automation`);
};
await Promise.all([desk(), plain(), visit("phone", 390, 844), visit("tablet", 720, 900), menus(), look(["/", ...pages.slice(0, 7)]), look(pages.slice(7, 14)), look(pages.slice(14))]);
const home = await (await browser.newPage()).request.get(`${app.origin}/`, { headers: { Host: "flexmatica.com" } }).then((r) => r.text());
for (const l of links) {
  if (l.startsWith("https://app.flexmatica.com/login")) continue;
  // The blog is a site of its own behind the same address.
  must(["/", "/blog", ...pages].includes(l) || (/^\/?#/.test(l) && home.includes(`id="${l.split("#")[1]}"`)), `a link leads nowhere: ${l}`);
}
const map = await (await browser.newPage()).request.get(`${app.origin}/sitemap.xml`, { headers: { Host: "flexmatica.com" } }).then((r) => r.text());
must([...map.matchAll(/<loc>https:\/\/flexmatica\.com(.*?)<\/loc>/g)].map((m) => m[1]).sort().join() === ["/", ...pages].sort().join(), "the sitemap has other pages");
await browser.close();
console.log(problems.length ? problems.join("\n") : "No problems on the website.");
process.exit(problems.length ? 1 : 0);
