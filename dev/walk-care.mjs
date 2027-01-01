// Looks after clients in a real browser: a paste sent again after the connection dropped, two clients with one name, a typed website,
// filtering by one of several choices, archiving and restoring, many late tasks on Home, and meeting hours the setup guide must leave alone.
// Run with: node --env-file=.env.local dev/walk-care.mjs <folder for screenshots>, with APP=http://localhost:3000
import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import { createRequire } from "node:module";
import { admin, ana, api, APP, get, rpc, today, ws } from "../tests/live/kit.mjs";

const { chromium } = createRequire(import.meta.url)("playwright");
const out = process.argv[2] ?? "walk";
mkdirSync(out, { recursive: true });
const good = (r) => (assert.ok(r.ok, JSON.stringify(r.data)), r.data);
const browser = await chromium.launch();
const context = await browser.newContext({ viewport: { width: 1600, height: 900 }, permissions: ["clipboard-read", "clipboard-write"] });
const page = await context.newPage();
page.setDefaultTimeout(10_000);
page.setDefaultNavigationTimeout(40_000);
const errors = [];
page.on("pageerror", (e) => errors.push(e.message));
const shot = async (name) => { await page.waitForTimeout(400); await page.screenshot({ path: `${out}/care-${name}.png` }); };
const button = (name) => page.getByRole("button", { name, exact: true });
const names = () => page.locator("tbody tr:not([data-blank]) [data-cell$=':name']").allInnerTexts().then((all) => all.map((t) => t.trim().replace(/^\S\s+(?=\S)/, "")));
const until = async (check, what) => { for (let i = 0; i < 80; i++) { if (await check()) return; await page.waitForTimeout(100); } assert.fail(what); };
const clients = (q) => get(`companies?workspace_id=eq.${ws}&${q}`);
let failed = null;
try {
  const [one, two, done] = good(await api(ana, "POST", "companies?select=id", [
    { workspace_id: ws, name: "Acme", domain: "acme.test", fields: { services: ["SEO", "Content"] } },
    { workspace_id: ws, name: "Acme", domain: "acme-two.test", fields: { services: ["Content"] } },
    { workspace_id: ws, name: "Old Client", domain: null, fields: {} },
  ])).map((c) => c.id);
  await page.goto(`${APP}/login`);
  await page.getByLabel("Email", { exact: true }).fill(ana.email);
  await page.getByLabel("Password").fill("long-enough-password");
  await page.keyboard.press("Enter");
  await page.getByRole("link", { name: "My tasks" }).first().waitFor();

  // The server saves the rows, and its answer never arrives.
  await page.goto(`${APP}/clients`);
  const blank = page.locator('[data-cell^="blank:"][data-cell$=":name"]').first();
  await blank.waitFor();
  let cut = 0;
  await page.route("**/rpc/records_new", async (route) => { if (cut++) return route.continue(); await route.fetch(); await route.abort(); });
  await page.evaluate(() => navigator.clipboard.writeText("Kiln\nLoom\nMoss"));
  await blank.click();
  await page.keyboard.press("Control+v");
  await until(async () => (await names()).includes("Moss"), "the pasted clients arrive");
  await page.waitForTimeout(1_500);
  assert.ok(cut > 1, "it was sent again");
  assert.equal((await clients("name=in.(Kiln,Loom,Moss)&select=id")).length, 3, "and added once");
  await page.unroute("**/rpc/records_new");

  // One choice of several is enough for a filter.
  const rule = (op) => Buffer.from(JSON.stringify({ f: [{ key: "f:services", op, values: ["SEO"], value: "SEO" }] })).toString("base64url");
  await page.goto(`${APP}/clients?f=${rule("is")}`);
  await page.getByText("Acme", { exact: true }).first().waitFor();
  assert.deepEqual(await names(), ["Acme"], "the one with SEO and Content, not the one with Content");
  await shot("filter");

  // Two clients with one name are told apart.
  good(await api(ana, "POST", "contacts", { workspace_id: ws, company_id: done, name: "Rosa Diaz" }));
  await page.goto(`${APP}/people`);
  await page.locator("tr", { hasText: "Rosa Diaz" }).locator('[data-cell$=":client"]').click();
  await page.keyboard.type("Acme");
  await page.getByRole("option", { name: /acme\.test/ }).waitFor();
  await shot("same-name");
  await page.getByRole("option", { name: /acme-two\.test/ }).click();
  await until(async () => (await get("contacts?name=eq.Rosa%20Diaz&select=company_id"))[0].company_id === two, "the one that was picked");

  // A website is kept the same way wherever it's typed.
  await page.goto(`${APP}/clients/${done}`);
  await page.getByText(/empty fields/).first().click();
  await page.getByText("Empty", { exact: true }).first().click();
  await page.keyboard.type("https://www.old-client.test/about");
  await page.keyboard.press("Enter");
  await until(async () => (await clients(`id=eq.${done}&select=domain`))[0].domain === "old-client.test", "the website is cleaned");
  assert.equal(await page.locator('a[href*="old-client.test"]').first().getAttribute("href"), "https://old-client.test");

  // Archived from its page, out of the list, and back.
  await page.getByRole("button", { name: "More actions" }).first().click();
  await page.getByRole("menuitem", { name: "Archive", exact: true }).click();
  await until(async () => (await clients(`id=eq.${done}&select=archived_at`))[0].archived_at, "archived");
  await page.getByText("Archived", { exact: true }).first().waitFor();
  await shot("archived");
  await page.goto(`${APP}/clients`);
  await page.getByText("Kiln", { exact: true }).waitFor();
  assert.ok(!(await names()).includes("Old Client"), "out of the list");
  await button("Client actions").click();
  await page.getByRole("menuitem", { name: "Archived clients" }).click();
  await page.getByText("Old Client", { exact: true }).waitFor();
  assert.deepEqual(await names(), ["Old Client"]);
  await shot("archived-list");
  good(await rpc(ana, "clients_archive", { p_ids: [done], p_on: false }));

  // Many late tasks don't hide today's.
  good(await api(ana, "POST", "tasks", Array.from({ length: 60 }, (_, i) => ({ workspace_id: ws, company_id: one, title: `Late ${i}`, due_at: "2026-01-05" }))));
  good(await api(ana, "POST", "tasks", { workspace_id: ws, company_id: one, title: "Due this very day", due_at: today() }));
  await page.goto(`${APP}/`);
  await page.getByText("Due this very day").waitFor();
  await page.getByRole("link", { name: "35 more in Tasks" }).waitFor();
  await shot("home");

  // Hours with a break, and the guide gone through without touching them.
  good(await rpc(ana, "meetings_setup", { p_ws: ws }));
  const week = [[], [[540, 720], [780, 1020]], [[540, 720], [780, 1020]], [[600, 660]], [], [], []];
  const kept = async () => (await get(`hours?workspace_id=eq.${ws}&user_id=eq.${ana.id}&select=week`))[0].week;
  good(await api(admin, "PATCH", `hours?workspace_id=eq.${ws}&user_id=eq.${ana.id}`, { week }));
  good(await api(admin, "PATCH", `workspaces?id=eq.${ws}`, { country: "US" }));
  await page.reload();
  await button("Setup guide").click();
  for (let i = 0; i < 9; i++) {
    await page.waitForTimeout(900);
    const at = await page.getByRole("heading").first().innerText();
    if (at === "Meeting availability") break;
    await page.getByRole("button", { name: /^(Skip|Continue)$/ }).first().click();
  }
  await page.getByRole("heading", { name: "Meeting availability" }).waitFor();
  await shot("hours");
  await button("Continue").click();
  await page.getByRole("heading", { name: "Meeting availability" }).waitFor({ state: "detached" });
  assert.deepEqual(await kept(), week, "nobody changed them");
  assert.deepEqual(errors, []);
  console.log("walked it all");
} catch (e) {
  failed = e;
  await page.screenshot({ path: `${out}/care-stopped.png` });
  console.log("STOPPED:", e.message.slice(0, 900));
}
await browser.close();
process.exitCode = failed ? 1 : 0;
