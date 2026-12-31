// Walks through the app as a new agency, in a real browser: sign up, add a client, deals and people, move a deal, invite.
// Needs npm run db:reset and npm run dev. Run with: node dev/walk.mjs <folder for the pictures>
import { createRequire } from "node:module";
import assert from "node:assert/strict";
const { chromium } = createRequire("/")("playwright");
const out = process.argv[2] ?? ".";
const base = process.env.APP ?? "http://localhost:3000";
const browser = await chromium.launch();
const page = await (await browser.newContext({ viewport: { width: 1360, height: 820 }, deviceScaleFactor: 2 })).newPage();
page.setDefaultTimeout(12_000);
const problems = [];
page.on("pageerror", (e) => problems.push(`page: ${e.message}`));
page.on("console", (m) => m.type() === "error" && problems.push(`console: ${m.text()}`));
page.on("response", (r) => r.status() >= 400 && problems.push(`${r.status()} ${r.url().slice(0, 160)}`));
const shot = async (name) => { await page.waitForTimeout(450); await page.screenshot({ path: `${out}/${name}.png` }); };
const button = (name) => page.getByRole("button", { name, exact: true });
try {
  await page.goto(`${base}/deals`);
  await page.waitForURL(/login/);
  await shot("1-login");
  await button("Create an account").click();
  await page.getByLabel("Email", { exact: true }).fill(`sam.lee@agency${Date.now() % 1e6}.test`);
  await page.getByLabel("Password").fill("long-enough-password");
  await button("Create account").click();
  for (const title of ["Your role", "Agency size"]) {
    await page.getByRole("heading", { name: title }).waitFor();
    await button("Skip").click();
  }
  await page.getByLabel("Agency name").fill("Bright Search");
  await page.getByLabel("Country").click();
  await page.keyboard.type("united st");
  await page.keyboard.press("Enter");
  await page.getByLabel("Website").fill("");
  await button("Continue").click();
  await button("Finish later").click();
  await page.getByText("Proposal sent").first().waitFor();
  await page.getByRole("link", { name: "Clients" }).click();
  await page.locator("tr[data-blank]").first().waitFor();
  await shot("2-empty");
  for (const [i, [name, site]] of [["Northwind Dental", "https://www.northwind.example/about"], ["Cedar Law", "cedar.example"], ["Harbor Fitness", "harbor.example"], ["Pine & Co", ""]].entries()) {
    if (i) await page.getByRole("link", { name: "Clients" }).first().click();
    await button("New client").click();
    const dialog = page.getByRole("dialog");
    await dialog.getByLabel("Name", { exact: true }).fill(name);
    await dialog.getByLabel("Website").fill(site);
    await dialog.getByRole("button", { name: "Add", exact: true }).click();
    await page.waitForURL(/clients\/[0-9a-f-]{36}/);
    await page.getByRole("heading", { name }).or(page.getByRole("button", { name })).first().waitFor();
    if (i < 3) {
      await button("Add deal").click();
      await page.getByRole("dialog").getByLabel("Name", { exact: true }).fill("SEO retainer");
      await page.getByRole("dialog").getByLabel("Monthly fee").fill(String(1800 + i * 600));
      await page.getByRole("dialog").getByRole("button", { name: "Add", exact: true }).click();
      await page.getByRole("dialog").waitFor({ state: "detached" });
    }
    if (i === 0) {
      await button("Add person").click();
      await page.getByRole("dialog").getByLabel("Name", { exact: true }).fill("Ana Ruiz");
      await page.getByRole("dialog").getByLabel("Email", { exact: true }).fill("ana@northwind.example");
      await page.getByRole("dialog").getByLabel("Job title").fill("Owner");
      await page.getByRole("dialog").getByRole("button", { name: "Add", exact: true }).click();
      await page.getByRole("dialog").waitFor({ state: "detached" });
      await page.locator('[data-v="notes"]').click();
      await page.getByLabel("Note", { exact: true }).fill("Wants to rank for “dentist near me” in three towns.");
      await button("Add note").click();
      await page.getByRole("article").getByText("dentist near me").waitFor();
      await shot("3b-notes");
      await page.getByRole("button", { name: /^Tasks/ }).click();
      await page.getByLabel("Task", { exact: true }).fill("Send the September report");
      await button("Add task").click();
      await page.getByRole("table", { name: "Tasks" }).getByText("Send the September report").waitFor();
      await page.waitForURL(/\/tasks$/);
      await page.reload();
      await page.getByLabel("Done: Send the September report").click();
      await shot("3c-tasks");
      await button("Activity").click();
      await page.getByText("Task completed").waitFor();
      await shot("3-client");
    }
  }
  await page.getByRole("link", { name: "Deals" }).click();
  await page.getByText("SEO retainer").first().waitFor();
  await shot("4-board");
  await page.getByText("SEO retainer").first().click();
  await page.getByRole("dialog").getByText("Monthly fee").waitFor();
  await shot("5-deal");
  // Its stage bar moves it, and moves it back.
  for (const stage of ["Proposal sent", "Lead"]) {
    await page.getByRole("dialog").getByLabel("Stage", { exact: true }).getByRole("button", { name: stage }).click();
    await page.getByRole("dialog").locator('[aria-current="step"]:enabled', { hasText: stage }).waitFor();
  }
  await page.keyboard.press("Escape");
  // Drag the first card to Signed.
  const card = page.getByText("SEO retainer").first();
  const lane = page.getByText("Signed", { exact: true }).first();
  const [a, b] = [await card.boundingBox(), await lane.boundingBox()];
  await page.mouse.move(a.x + 10, a.y + 6);
  await page.mouse.down();
  await page.mouse.move(a.x + 60, a.y + 30, { steps: 5 });
  await page.mouse.move(b.x + 30, b.y + 90, { steps: 12 });
  await page.mouse.up();
  await shot("6-moved");
  await page.getByRole("link", { name: "Clients" }).click();
  await page.waitForURL(/\/clients$/);
  await page.getByText("Cedar Law").waitFor();
  await page.reload();
  await page.getByText("Cedar Law").waitFor();
  await shot("7-clients");
  assert.equal(await page.getByRole("row").filter({ hasText: "$" }).count(), 0, "a deal moved by hand isn't income");
  await page.getByRole("link", { name: "People" }).click();
  await page.getByText("Ana Ruiz").click();
  await page.getByRole("dialog").getByText("Job title").waitFor();
  await shot("8-person");
  await page.keyboard.press("Escape");
  await page.getByRole("link", { name: "Settings" }).click();
  await button("Custom fields").click();
  await button("New field").click();
  await page.getByRole("dialog").getByLabel("Name", { exact: true }).fill("Industry");
  await page.getByRole("dialog").getByRole("button", { name: "Add", exact: true }).click();
  await page.getByText("Industry").waitFor();
  await button("Team").click();
  await page.getByLabel("Email address").fill("teammate@example.test");
  await button("Invite").click();
  await page.getByText(/\/invite\/[0-9a-f]{64}/).waitFor();
  await shot("9-settings");
  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole("button", { name: "Menu" }).click();
  await shot("10-phone-menu");
  await page.getByRole("dialog").getByRole("link", { name: "Clients" }).click();
  await page.getByText("Cedar Law").first().waitFor();
  await shot("11-phone-clients");
  await page.getByText("Northwind Dental").first().click();
  await page.getByText("Ana Ruiz").first().waitFor();
  await shot("12-phone-client");
  const wide = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
  assert.ok(wide <= 0, `the phone page scrolls sideways by ${wide}px`);
  // A deleted note goes at once, and stays gone once its undo time is over.
  await page.getByRole("button", { name: /^Notes/ }).click();
  await button("Delete note").click();
  await page.getByText("No notes yet").waitFor();
  await page.waitForResponse((r) => r.request().method() === "DELETE" && r.url().includes("/notes") && r.ok());
  await page.reload();
  await page.getByText("No notes yet").waitFor();
  console.log("walked it all");
} catch (e) {
  console.log("STOPPED:", e.message.slice(0, 700));
  await page.screenshot({ path: `${out}/stopped.png` });
  process.exitCode = 1;
}
console.log([...new Set(problems)].join("\n") || "no errors in the browser");
await browser.close();
