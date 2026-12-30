// Walks reports on tasks, workload and dashboards in a real browser: the editor, a link for others, paper, and a phone.
// Run with: node --env-file=.env.local dev/walk-analytics.mjs <folder for screenshots>
import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import { createRequire } from "node:module";
import { admin, ana, api, APP, person, rpc, ws } from "../tests/live/kit.mjs";

const { chromium } = createRequire(import.meta.url)("playwright");
const out = process.argv[2] ?? "walk";
mkdirSync(out, { recursive: true });
const browser = await chromium.launch();
const errors = [];
const open = async (who, size = { width: 1440, height: 900 }) => {
  const p = await (await browser.newContext({ viewport: size })).newPage();
  p.setDefaultTimeout(8_000);
  p.setDefaultNavigationTimeout(40_000);
  p.on("pageerror", (e) => errors.push(e.message));
  // Saying no to a move is an answer, and the browser notes every one of those.
  p.on("console", (m) => m.type() === "error" && !/favicon|update_record|v1\/tasks\?select=id$/.test(m.location().url) && errors.push(`${m.text()} ${m.location().url}`));
  await p.goto(`${APP}/login`);
  await p.getByLabel("Email", { exact: true }).fill(who.email);
  await p.getByLabel("Password").fill("long-enough-password");
  await p.keyboard.press("Enter");
  await p.getByRole("link", { name: "My tasks" }).or(p.getByRole("button", { name: /menu/i })).first().waitFor();
  return p;
};
const shot = async (p, name) => { await p.waitForTimeout(400); await p.screenshot({ path: `${out}/p-${name}.png` }); };
const fits = async (p, what) => assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), `${what} is wider than the screen`);
const button = (p, name) => p.getByRole("button", { name, exact: true });
const good = (r) => (assert.ok(r.ok, JSON.stringify(r.data)), r.data);
const pick = async (p, label, name, on = p) => { await on.getByLabel(label, { exact: true }).last().click(); await p.getByRole("option", { name: new RegExp(`^${name}`) }).first().click(); };
const dialog = (p) => p.getByRole("dialog").last();
const menu = async (p, of, name) => { await button(p, `Actions for ${of}`).click(); await p.getByRole("menuitem", { name, exact: true }).click(); };
const menuMore = async (p, name) => { await button(p, "More actions").first().click(); await p.getByRole("menuitem", { name, exact: true }).click(); };
const parts = {};
let failed = null, page;
try {
  const kim = await person("Kim");
  good(await rpc(kim, "invite_accept", { p_token: good(await rpc(ana, "invite_create", { p_ws: ws, p_email: kim.email, p_role: "member" })) }));
  const day = (n) => new Date(Date.now() + n * 864e5).toISOString();
  const project = async (name) => { const id = good(await rpc(ana, "project_create", { p_ws: ws, p_name: name })); return { id, ...Object.fromEntries((await api(ana, "GET", `project_states?project_id=eq.${id}&select=id,kind&order=position.desc`)).data.map((x) => [x.kind, x.id])) }; };
  const web = await project("Website"), shop = await project("Shop"), brand = await project("Brand book");
  // Sixty days of work, some of it late, some of it done.
  for (let i = 0; i < 90; i++) {
    const pr = [web, web, shop, brand][i % 4], made = -(i * 0.65), done = i % 3 !== 0 && made < -3 ? made + 2 + (i % 5) : null;
    const [t] = good(await api(ana, "POST", "tasks?select=id", { workspace_id: ws, project_id: pr.id, title: `${["Write", "Draw", "Check", "Build"][i % 4]} part ${i + 1}`, state_id: done != null && done < 0 ? pr.done : [pr.todo, pr.doing][i % 2], priority: ["none", "low", "high", "urgent"][i % 4], estimate: (i % 6) + 1, due_at: day(made + 6).slice(0, 10), assignees: [[ana.id], [kim.id], [ana.id, kim.id], []][i % 4] }));
    good(await api(admin, "PATCH", `tasks?id=eq.${t.id}`, { created_at: day(made), ...(done != null && done < 0 ? { done_at: day(done) } : {}) }));
  }
  good(await rpc(ana, "update_record", { p_type: "project", p_id: web.id, p_key: "parts", p_value: ["time"] }));
  page = await open(ana);
  const p = page;

  parts.tasks = async () => {
    await p.goto(`${APP}/projects/${web.id}`);
    await menuMore(p, "Reports");
    await p.waitForURL(/reports\/tasks\?project=/);
    await p.getByText("Finished").first().waitFor();
    await shot(p, "tasks");
    await p.mouse.wheel(0, 1200);
    await p.locator("main, [data-scroll]").first().evaluate((x) => x.scrollBy(0, 1200)).catch(() => {});
    await shot(p, "tasks-2");
    await p.goto(`${APP}/reports/workload`);
    await p.getByText("Kim").first().waitFor();
    await shot(p, "workload");
  };

  parts.dashboard = async () => {
    await p.goto(`${APP}/reports/dashboards`);
    await button(p, "New dashboard").click();
    await dialog(p).getByLabel("Name", { exact: true }).fill("Weekly overview");
    await shot(p, "new");
    await button(p, "Add dashboard").click();
    await button(p, "Save dashboard").waitFor();
    await p.getByRole("region", { name: "Created and finished" }).waitFor();
    await shot(p, "edit");
    await button(p, "Add widget").click();
    await pick(p, "Kind", "Over time", dialog(p));
    await pick(p, "Shows", "Finished", dialog(p));
    await pick(p, "Colors", "By project", dialog(p));
    await dialog(p).getByLabel("Title", { exact: true }).fill("Finished by project");
    await button(p, "Add condition").click();
    await pick(p, "Condition 1", "Assignee", dialog(p));
    await dialog(p).getByLabel("Values 1", { exact: true }).click();
    await p.getByRole("option", { name: /Kim/ }).first().click();
    await p.keyboard.press("Escape");
    await shot(p, "widget");
    await dialog(p).getByRole("button", { name: "Add widget" }).click();
    await menu(p, "Finished by project", "Move earlier");
    const names = () => p.locator("section h2").allTextContents();
    assert.equal((await names()).indexOf("Finished by project"), 7);
    await p.getByRole("region", { name: "Finished tasks" }).scrollIntoViewIfNeeded();
    await p.getByRole("region", { name: "Time to finish" }).dragTo(p.getByRole("region", { name: "Finished tasks" }));
    assert.equal((await names())[0], "Time to finish");
    await button(p, "Save dashboard").click();
    await button(p, "Edit").waitFor();
    await p.reload();
    await p.getByRole("region", { name: "Finished by project" }).waitFor();
    assert.equal((await names())[0], "Time to finish", "the order was saved");
    await pick(p, "Period", "Last 90 days");
    await p.waitForTimeout(800);
    await shot(p, "board");
    // Someone else saved it in between.
    await button(p, "Edit").click();
    const id = p.url().match(/dashboards\/([0-9a-f-]+)/)[1];
    good(await api(ana, "PATCH", `dashboards?id=eq.${id}&select=id`, { name: "Weekly overview 2" }));
    await button(p, "Save dashboard").click();
    await p.getByText("Someone else changed this dashboard").waitFor();
    await button(p, "Load their version").click();
    await p.getByText("Weekly overview 2").first().waitFor();
  };

  parts.link = async () => {
    await button(p, "Share").click();
    await dialog(p).getByRole("switch", { name: "Anyone with the link" }).click();
    const url = await dialog(p).getByLabel("Link", { exact: true }).inputValue();
    await shot(p, "share");
    await button(p, "Done").click();
    for (const [name, size] of [["link", { width: 1440, height: 900 }], ["link-phone", { width: 390, height: 844 }]]) {
      const guest = await (await browser.newContext({ viewport: size })).newPage();
      guest.on("pageerror", (e) => errors.push(e.message));
      guest.on("console", (m) => m.type() === "error" && !/favicon/.test(m.location().url) && errors.push(m.text()));
      await guest.goto(url);
      await guest.getByRole("heading", { name: "Weekly overview 2" }).waitFor();
      await fits(guest, name);
      await shot(guest, name);
      await guest.close();
    }
  };

  parts.print = async () => {
    // The browser tells the page before it prints, and the paper has the dashboard without the app around it.
    await p.evaluate(() => window.dispatchEvent(new Event("beforeprint")));
    await p.emulateMedia({ media: "print" });
    await p.setViewportSize({ width: 794, height: 1123 });
    assert.equal(await p.getByRole("link", { name: "My tasks" }).isVisible(), false);
    await p.locator("body > [data-print]").getByText("Weekly overview 2").waitFor();
    await p.screenshot({ path: `${out}/p-print.png`, fullPage: true });
    const pdf = await p.pdf({ format: "A4", path: `${out}/dashboard.pdf` });
    assert.ok(pdf.length > 5000);
    await p.emulateMedia({ media: null });
    await p.setViewportSize({ width: 1440, height: 900 });
    await p.evaluate(() => window.dispatchEvent(new Event("afterprint")));
  };

  parts.phone = async () => {
    const m = await open(kim, { width: 390, height: 844 });
    for (const path of ["tasks", "workload", "dashboards"]) {
      await m.goto(`${APP}/reports/${path}`);
      await m.waitForTimeout(2500);
      await fits(m, path);
      await shot(m, `phone-${path}`);
    }
    await m.getByRole("button", { name: "Weekly overview 2", exact: true }).click();
    await m.getByRole("region", { name: "Finished by project" }).waitFor();
    assert.equal(await button(m, "Edit").count(), 0, "a teammate reads it");
    await fits(m, "dashboard");
    await shot(m, "phone-board");
  };


  for (const [name, go] of Object.entries(parts)) { await go(); console.log("ok", name); }
} catch (e) {
  failed = e;
  await page?.screenshot({ path: `${out}/p-failed.png` }).catch(() => {});
}
await browser.close();
if (errors.length) console.log("In the browser:", [...new Set(errors)]);
if (failed) throw failed;
assert.deepEqual(errors, []);
console.log("Reports on work are fine");
