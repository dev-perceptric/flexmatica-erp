// Types into the empty lists of a new agency like a spreadsheet: a row by hand, a pasted block, undo, a refused row.
// Needs npm run db:reset and the app running. Run with: node dev/walk-sheet.mjs <folder for the pictures>
import { createRequire } from "node:module";
import assert from "node:assert/strict";
const { chromium } = createRequire("/")("playwright");
const out = process.argv[2] ?? ".";
const base = process.env.APP ?? "http://localhost:3000";
const browser = await chromium.launch();
const context = await browser.newContext({ viewport: { width: 1600, height: 900 }, deviceScaleFactor: 2, permissions: ["clipboard-read", "clipboard-write"] });
const page = await context.newPage();
page.setDefaultTimeout(8_000);
const problems = [];
page.on("pageerror", (e) => problems.push(`page: ${e.message}`));
page.on("console", (m) => m.type() === "error" && problems.push(`console: ${m.text()}`));
const shot = async (name) => { await page.waitForTimeout(400); await page.screenshot({ path: `${out}/${name}.png` }); };
const button = (name) => page.getByRole("button", { name, exact: true });
const link = (name) => page.getByRole("link", { name, exact: true }).first();
const key = (...keys) => keys.reduce((p, k) => p.then(() => page.keyboard.press(k)), Promise.resolve());
const type = (text) => page.keyboard.type(text);
/** The rows that are records, as their cells' words. */
const records = () => page.locator("tbody tr:not([data-blank])").evaluateAll((rows) => rows.map((r) => [...r.cells].map((c, i) => c.innerText.trim().replace(/\s+/g, " ").replace(i ? /^$/ : /^\S (?=\S)/, ""))));
const until = async (check, what) => { for (let i = 0; i < 60; i++) { if (await check()) return; await page.waitForTimeout(100); } assert.fail(`${what}: ${JSON.stringify(await records())}`); };
const blank = (n, col) => page.locator(`[data-cell$=":${col}"][data-cell^="blank:"]`).nth(n);
/** A menu takes a frame to open. */
const menu = () => page.waitForFunction(() => document.activeElement?.matches("input") && document.activeElement.closest('[role="dialog"]'));
const paste = async (text) => { await page.evaluate((t) => navigator.clipboard.writeText(t), text); await key("Control+v"); };
try {
  await page.goto(`${base}/login`);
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

  // The list is there from the first visit, with the agency's fields as columns.
  await link("Clients").click();
  await blank(0, "name").waitFor();
  assert.ok((await page.locator("tr[data-blank]").count()) >= 30, "a sheet's worth of empty rows");
  for (const name of ["Client type", "Services", "Client since", "Contract end"]) await button(`Sort by ${name}`).waitFor();
  await shot("sheet-1-empty");

  // A row by hand: name, Tab to the website, Tab on, a choice from the menu. It's saved once the row is left.
  await blank(0, "name").click();
  await type("Northwind Dental");
  await key("Tab");
  await type("https://www.northwind.example/about");
  await key("Tab", "Tab", "Enter");
  await page.getByRole("option", { name: "Retainer" }).click();
  await key("Tab", "Enter");
  await page.getByRole("option", { name: "SEO", exact: true }).click();
  await page.getByRole("option", { name: "Content" }).click();
  await shot("sheet-2-typing");
  await key("Escape");
  assert.equal((await records()).length, 0, "not saved while it's being typed");
  await key("ArrowDown");
  await until(async () => (await records()).length === 1, "the first client");
  assert.match((await records())[0].join("|"), /Northwind Dental\|Lead\|—\|northwind\.example\|.*\|Retainer\|SEO Content/);

  // Names one after another with Enter, and the last one with a click somewhere else.
  await blank(0, "name").click();
  await type("Cedar Law");
  await key("Enter");
  await type("Harbor Fitness");
  await key("Enter");
  await type("Pine & Co");
  await page.getByRole("heading", { name: "Clients" }).or(page.getByText("Clients", { exact: true })).last().click();
  await until(async () => (await records()).length === 4, "four clients");
  assert.deepEqual((await records()).map((r) => r[0]), ["Northwind Dental", "Cedar Law", "Harbor Fitness", "Pine & Co"], "in the order they were typed");

  // Clicking from cell to cell stays in the same row.
  await blank(0, "domain").click();
  await type("lumen.example");
  await blank(0, "name").click();
  await type("Lumen Studio");
  await blank(0, "f:contract_end").click();
  await menu();
  await type("2027-03-31");
  await key("Enter", "Escape");
  await until(async () => (await records()).length === 5, "a row filled by clicking");
  assert.match((await records())[4].join("|"), /Lumen Studio.*lumen\.example.*Mar 31, 2027/);

  // Fifty rows from another spreadsheet, more than there were empty ones, then undone, then pasted again.
  const lines = Array.from({ length: 50 }, (_, i) => `Pasted ${i + 1}\t\t\tpasted${i + 1}.example`).join("\r\n");
  await blank(0, "name").click();
  await key("Escape");
  await paste(lines);
  await until(async () => (await records()).length === 55, "fifty pasted");
  assert.deepEqual((await records()).slice(5).map((r) => r[0]), Array.from({ length: 50 }, (_, i) => `Pasted ${i + 1}`));
  assert.ok((await page.locator("tr[data-blank]").count()) >= 10, "there are always empty rows");
  await page.getByText("Added 50 clients").waitFor();
  await shot("sheet-3-pasted");
  const solid = await page.locator("tbody tr:hover td").first().evaluate((td) => getComputedStyle(td).backgroundColor).catch(() => "none");
  assert.doesNotMatch(solid, /rgba\(.*, 0(\.\d+)?\)|\/ 0?\./, "the pinned name hides the columns under it");
  await button("Undo").click();
  await until(async () => (await records()).length === 5, "undone");

  // A website that's taken keeps the row, says why, and saves once it's fixed.
  await blank(0, "name").click();
  await type("Copycat");
  await key("Tab");
  await type("northwind.example");
  await key("Enter");
  await page.getByText("A client with this website already exists").waitFor();
  assert.equal((await records()).length, 5);
  await page.getByText("copycat", { exact: false }).first().waitFor();
  await page.locator('tr[data-blank]', { hasText: "Copycat" }).locator('[data-cell$=":domain"]').click();
  await type("copycat.example");
  await key("Enter");
  await until(async () => (await records()).length === 6, "the fixed row");

  // A client who is there already is asked about before they're added twice.
  const question = page.getByRole("dialog").filter({ hasText: "already" });
  await blank(0, "name").click();
  await type("Cedar Law LLC");
  await key("Enter");
  await question.getByText("Cedar Law is already a client").waitFor();
  await shot("sheet-3-twin");
  await question.getByRole("button", { name: "Don't add" }).click();
  await page.getByText("Cedar Law LLC wasn't added").waitFor();
  assert.equal((await records()).length, 6);

  // A header says where its columns go, isn't a client, and what has no column is said. Pasted while typing in a cell.
  await blank(0, "name").dblclick();
  await paste("URL\tPhone\tCompany\tStatus\nhttps://www.birch.example/home\t555 0100\tBirch\tLead\ncall first\t\tElm\t");
  await until(async () => (await records()).length === 8, "two clients from under a header");
  assert.deepEqual((await records()).slice(6).map((r) => [r[0], r[3]]), [["Birch", "birch.example"], ["Elm", "—"]]);
  await page.getByText(/no column with this name: Phone, Status/).waitFor();
  await page.getByText(/1 cell wasn't pasted: the value doesn't fit/).waitFor();
  await button("Undo").click();
  await until(async () => (await records()).length === 6, "the header's rows undone");

  // A name is fixed in place, and a click still opens the client.
  await blank(0, "name").click();
  await key("Escape", "ArrowUp");
  await type("Copycat Ltd");
  await key("Enter");
  await until(async () => (await records())[5]?.[0] === "Copycat Ltd", "renamed");

  // A row without a name waits, and isn't lost.
  await blank(1, "domain").click();
  await type("nameless.example");
  await key("Enter", "Escape");
  await page.getByText("Name required").waitFor();
  await page.locator("tr[data-blank]", { hasText: "nameless.example" }).locator('[data-cell$=":domain"]').click();
  await key("Escape", "Delete", "Escape");
  await page.getByText("Name required").waitFor({ state: "detached" });
  await page.reload();
  await page.getByText("Copycat Ltd").waitFor();
  assert.deepEqual((await records()).map((r) => r[0]), ["Northwind Dental", "Cedar Law", "Harbor Fitness", "Pine & Co", "Lumen Studio", "Copycat Ltd"]);
  await shot("sheet-4-clients");

  // Leaving for another page in the middle of a row saves it.
  await blank(0, "name").click();
  await type("Left Early");
  await link("People").click();
  // The page being left has a name cell too.
  await page.getByRole("heading", { name: "People", exact: true }).waitFor();
  await blank(0, "name").waitFor();

  // People, with a client picked from the list and a new one typed.
  await blank(0, "name").click();
  await type("Ana Ruiz");
  await key("Tab", "Enter");
  await menu();
  await type("Cedar");
  await key("Enter", "Tab");
  await type("ana@cedar.example");
  await key("Enter");
  await until(async () => (await records()).length === 1, "a person");
  await blank(0, "name").click();
  await type("Ben Okafor");
  await key("Tab", "Enter");
  await menu();
  await type("Oak Street Bakery");
  await page.getByRole("option", { name: "Add “Oak Street Bakery”" }).waitFor();
  await shot("sheet-5-people");
  await key("Enter", "ArrowDown");
  await until(async () => (await records()).length === 2, "a person at a new client");
  assert.match((await records()).map((r) => r.join("|")).join("\n"), /Ana Ruiz\|C Cedar Law\|ana@cedar\.example[^]*Ben Okafor\|O Oak Street Bakery/);
  // An existing person moves to another client the same way.
  await page.locator("tr", { hasText: "Ana Ruiz" }).locator('[data-cell$=":client"]').click();
  await menu();
  await type("Harbor");
  await key("Enter");
  await until(async () => /Harbor Fitness/.test((await records())[0]?.[1] ?? ""), "moved");
  await page.reload();
  await page.getByText("Oak Street Bakery").waitFor();
  assert.equal((await records())[0][1], "H Harbor Fitness");

  // A new column, from the + at the end of the headers.
  await button("Add a column").click();
  await page.getByRole("menuitem", { name: "New field" }).click();
  await page.getByRole("dialog").getByLabel("Name", { exact: true }).fill("Birthday");
  await page.getByRole("dialog").getByRole("button", { name: "Add", exact: true }).click();
  await button("Sort by Birthday").waitFor();

  await link("Clients").click();
  await page.getByText("Left Early").waitFor();
  await page.getByText("Oak Street Bakery").waitFor();

  // From the deals board straight back to clients: each list opens on its own view.
  await link("Deals").click();
  await page.getByText("Proposal sent").first().waitFor();
  await page.waitForURL(/view=board/);
  await link("Clients").click();
  await page.getByText("Left Early").waitFor();
  assert.ok((await page.locator("tr[data-blank]").count()) > 0, "clients open as a sheet");

  // Deals open on the board with their stages, and the table is a sheet too.
  await link("Deals").click();
  await page.getByText("Proposal sent").first().waitFor();
  await shot("sheet-6-board");
  await page.goto(`${base}/deals?view=all`);
  await blank(0, "name").click();
  await type("SEO retainer");
  await key("Tab", "Enter");
  await menu();
  await type("Lumen");
  await key("Enter", "Tab", "Enter");
  await page.getByRole("option", { name: "Proposal sent" }).click();
  await key("Tab");
  await type("1800");
  await key("Enter");
  await until(async () => (await records()).length === 1, "a deal");
  assert.match((await records())[0].join("|"), /SEO retainer\|L Lumen Studio\|Proposal sent\|\$1,800/);
  await shot("sheet-7-deals");

  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`${base}/clients`);
  await page.getByText("Cedar Law").waitFor();
  await shot("sheet-8-phone");
  const wide = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
  assert.ok(wide <= 0, `the phone page scrolls sideways by ${wide}px`);
  console.log("walked it all");
} catch (e) {
  console.log("STOPPED:", e.message.slice(0, 900));
  await page.screenshot({ path: `${out}/stopped.png` });
  process.exitCode = 1;
}
console.log([...new Set(problems)].join("\n") || "no errors in the browser");
await browser.close();
