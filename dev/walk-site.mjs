// The website as visitors get it, from a running app: node dev/walk-site.mjs <folder for pictures>
// Nothing may come from another address, every link leads somewhere, and the text is there before any script runs.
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
  const away = new Set(await page.$$eval("a[href^='http']", (a) => a.map((x) => x.href)));
  must([...away].sort().join(" ") === "https://app.flexmatica.com/login https://app.flexmatica.com/login?new", `links to ${[...away].join(" ")}`);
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
await Promise.all([desk(), plain(), visit("phone", 390, 844), visit("tablet", 720, 900)]);
await browser.close();
console.log(problems.length ? problems.join("\n") : "No problems on the website.");
process.exit(problems.length ? 1 : 0);
