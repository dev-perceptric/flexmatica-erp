// Home's tasks and New menu, a client's main button and tables, settings one part at a time, and the phone's search. Run with:
// node --env-file=.env.local dev/walk-screens.mjs <folder for screenshots>
import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import { createRequire } from "node:module";
import { ana, api, APP, rpc, ws } from "../tests/live/kit.mjs";

const { chromium } = createRequire(import.meta.url)("playwright");
const out = process.argv[2] ?? "walk";
mkdirSync(out, { recursive: true });
const ok = (r) => { assert.ok(r.ok, JSON.stringify(r.data)); return r.data; };
const { id } = ok(await rpc(ana, "record_new", { p_ws: ws, p_type: "company", p_values: { name: "Harbor Law Group" } }));
// Two days back is overdue in every time zone, and in ten days it isn't due yet.
const day = (n) => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10);
const [task] = ok(await api(ana, "POST", "tasks?select=id", [{ workspace_id: ws, company_id: id, title: "Search Console access", due_at: day(-2) }]));
ok(await api(ana, "POST", "tasks?select=id", [{ workspace_id: ws, company_id: id, title: "January report", due_at: day(10) }]));

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1280, height: 860 } });
page.setDefaultTimeout(8000);
const errors = [];
page.on("pageerror", (e) => errors.push(e.message));
page.on("console", (m) => m.type() === "error" && !/favicon/.test(m.location().url) && errors.push(m.text()));
const button = (name) => page.getByRole("button", { name, exact: true });
const until = async (fn, what) => { for (let i = 0; i < 40; i++) { if (await fn()) return; await page.waitForTimeout(150); } throw new Error(what); };
try {
  await page.goto(`${APP}/login`);
  await page.getByLabel("Email", { exact: true }).fill(ana.email);
  await page.getByLabel("Password").fill("long-enough-password");
  await page.keyboard.press("Enter");
  // A due task on Home, ticked there and saved. A later one stays away.
  const due = page.getByRole("region", { name: "Tasks due" });
  await due.getByText("Search Console access").waitFor();
  assert.equal(await due.getByText("January report").count(), 0);
  await due.getByRole("checkbox").click();
  await until(async () => (await api(ana, "GET", `tasks?id=eq.${task.id}&select=done_at`)).data[0].done_at, "the task is done");
  await button("New").click();
  await page.screenshot({ path: `${out}/n1-home.png` });
  await page.getByRole("menuitem", { name: "Quote" }).click();
  await page.getByRole("dialog", { name: "New quote" }).waitFor();
  await page.keyboard.press("Escape");
  // A client: tables on the tabs, and the main button.
  await page.goto(`${APP}/clients/${id}/quotes`);
  await page.getByRole("table", { name: "Quotes" }).locator("tr[data-blank]").first().waitFor();
  await button("Tasks 1").click();
  await page.getByRole("table", { name: "Tasks" }).getByText("January report").waitFor();
  // Tasks has its own box to write in, so the main button is back on Activity.
  assert.equal(await button("New quote").count(), 0);
  await button("Activity").click();
  await button("New quote").click();
  await page.waitForURL(/\/quotes\/[0-9a-f-]{36}/);
  // Settings: each part has an address, Back works, and an unknown one opens the first.
  for (const [part, name] of [["brand", "Brand"], ["signature", "Agency signature"], ["payments", "Payments"], ["services", "Services"], ["team", "Team"], ["chatgpt", "ChatGPT and Claude"], ["fields", "Custom fields"], ["nothing", "Agency"], ["", "Agency"]]) {
    await page.goto(`${APP}/settings/${part}`);
    await page.getByRole("region", { name, exact: true }).waitFor();
    assert.equal(await page.getByRole("region").filter({ has: page.locator("header h2") }).count() <= 2, true, `${name} stands alone`);
  }
  await button("Team").click();
  await page.waitForURL(/\/settings\/team$/);
  await page.goBack();
  await page.getByRole("region", { name: "Agency", exact: true }).waitFor();
  // A phone: the picked tab is in sight, and search opens from its icon.
  await page.setViewportSize({ width: 360, height: 780 });
  await page.goto(`${APP}/settings/fields`);
  await page.getByRole("region", { name: "Custom fields" }).waitFor();
  const at = await button("Custom fields").boundingBox();
  assert.ok(at.x >= 0 && at.x + at.width <= 361, "the picked tab is in sight");
  await page.goto(`${APP}/clients`);
  assert.equal(await page.getByPlaceholder("Search clients").isVisible(), false);
  await button("Find clients").click();
  await page.keyboard.type("nobody");
  await page.getByText("Harbor Law Group").first().waitFor({ state: "detached" });
  await page.screenshot({ path: `${out}/n2-phone-search.png` });
  assert.deepEqual(errors, []);
  console.log("walked it all\nno errors in the browser");
} catch (e) {
  await page.screenshot({ path: `${out}/n-stopped.png` });
  throw e;
} finally {
  await browser.close();
}
