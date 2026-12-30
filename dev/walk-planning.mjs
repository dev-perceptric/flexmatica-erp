// Walks planning in a real browser: turning the parts on, cycles with their chart, modules, milestones, updates that reach the Inbox,
// repeating tasks, task templates, a project kept as a template and started again, all running cycles, and a phone.
// Run with: node --env-file=.env.local dev/walk-planning.mjs <folder for screenshots>
import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import { createRequire } from "node:module";
import { admin, ana, api, APP, person, rpc, today, ws } from "../tests/live/kit.mjs";

const { chromium } = createRequire(import.meta.url)("playwright");
const out = process.argv[2] ?? "walk";
mkdirSync(out, { recursive: true });
const browser = await chromium.launch();
const errors = [];
const open = async (who, size = { width: 1440, height: 900 }) => {
  const p = await (await browser.newContext({ viewport: size })).newPage();
  p.setDefaultTimeout(8_000);
  p.on("pageerror", (e) => errors.push(e.message));
  p.on("console", (m) => m.type() === "error" && !/favicon/.test(m.location().url) && errors.push(`${m.text()} ${m.location().url}`));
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
const until = async (check, what) => { for (let i = 0; i < 80; i++) { const x = await check(); if (x) return x; await new Promise((r) => setTimeout(r, 100)); } assert.fail(`never happened: ${what}`); };
const day = (n) => new Date(Date.parse(`${today()}T12:00:00Z`) + n * 864e5).toISOString().slice(0, 10);
const pick = async (p, label, name) => { await p.getByLabel(label, { exact: true }).last().click(); await p.getByRole("option", { name }).first().click(); };
const tab = (p, name) => p.getByRole("tab", { name, exact: true }).or(p.getByRole("button", { name, exact: true })).first();
const more = async (on, name, p = on.page?.() ?? on) => { await button(on, "More actions").first().click(); await p.getByRole("menuitem", { name, exact: true }).click(); };
const parts = {};
let failed = null, page, his;
try {
  const max = await person("max");
  good(await rpc(max, "invite_accept", { p_token: good(await rpc(ana, "invite_create", { p_ws: ws, p_email: max.email, p_role: "member" })) }));
  const pid = good(await rpc(ana, "project_create", { p_ws: ws, p_name: "Website" }));
  const states = good(await api(ana, "GET", `project_states?project_id=eq.${pid}&select=id,name,kind&order=position`));
  const done = states.find((s) => s.kind === "done").id;
  const add = async (title, more = {}) => good(await api(ana, "POST", "tasks?select=id", { workspace_id: ws, project_id: pid, title, ...more }))[0].id;
  const home = await add("Home page", { start_on: day(0), due_at: day(3), priority: "high" });
  await add("Write the copy", { state_id: states.at(1).id, due_at: day(-2) });
  await add("Pick photos", { state_id: done });
  [page, his] = await Promise.all([open(ana), open(max)]);
  const p = page;

  parts.settings = async () => {
    await p.goto(`${APP}/projects/${pid}`);
    await p.getByText("Home page").first().waitFor();
    assert.equal(await tab(p, "Cycles").count(), 0, "a new project has no planning tabs");
    await more(p, "Project settings");
    for (const x of ["Cycles", "Modules", "Milestones"]) { await p.getByRole("switch", { name: x, exact: true }).click(); await until(async () => good(await api(ana, "GET", `projects?id=eq.${pid}&select=parts`))[0].parts.includes(x.toLowerCase()), `${x} on`); await p.waitForTimeout(300); }
    await shot(p, "1-settings");
    await p.keyboard.press("Escape");
    await tab(p, "Cycles").waitFor();
  };
  parts.cycles = async () => {
    await tab(p, "Cycles").click();
    await button(p, "New cycle").first().click();
    await p.getByLabel("Goal").fill("Everything needed to show the client");
    await button(p, "Add cycle").click();
    await p.getByRole("heading", { name: /Cycle 1/ }).waitFor();
    await button(p, "New cycle").first().click();
    await button(p, "Add cycle").click();
    await p.getByText("Cycle 2").first().waitFor();
    const [c1] = good(await api(ana, "GET", `cycles?project_id=eq.${pid}&select=id,start_on,end_on&order=start_on`));
    const all = good(await api(ana, "GET", `tasks?project_id=eq.${pid}&select=id`));
    for (const t of all) good(await api(ana, "PATCH", `tasks?id=eq.${t.id}&select=id`, { cycle_id: c1.id, estimate: 4 }));
    // As if it had been running for a while.
    good(await api(admin, "PATCH", `cycles?id=eq.${c1.id}&select=id`, { start_on: day(-6) }));
    good(await api(admin, "POST", "cycle_days?on_conflict=cycle_id,day&select=day", [-6, -5, -4, -3, -2, -1].map((n) => ({ cycle_id: c1.id, day: day(n), total: 3, done: n > -3 ? 1 : 0, work: 12, worked: n > -3 ? 4 : 0 }))));
    await p.reload();
    const chart = p.getByRole("group", { name: /What's left in Cycle 1/ });
    await chart.waitFor();
    await chart.focus();
    await p.keyboard.press("ArrowLeft");
    await shot(p, "2-cycles");
    await button(p, "Show tasks").first().click();
    await p.getByText("Home page").first().waitFor();
    assert.match(p.url(), new RegExp(`/projects/${pid}(\\?|$)`));
    await shot(p, "3-cycle-tasks");
  };
  parts.modules = async () => {
    await tab(p, "Modules").click();
    await button(p, "New module").click();
    await p.getByRole("textbox", { name: "Name" }).fill("Launch pages");
    await pick(p, "Status", "Active");
    await button(p, "Add module").click();
    await p.getByText("Launch pages").waitFor();
    await tab(p, "Milestones").click();
    await button(p, "New milestone").click();
    await p.getByRole("textbox", { name: "Name" }).fill("Go live");
    await p.getByLabel("Due date").fill(day(2));
    await button(p, "Add milestone").click();
    await p.getByText("Go live").waitFor();
    await tab(p, "Tasks").click();
    await button(p, "Clear").or(p.getByRole("button", { name: /Clear all|Reset/ })).first().click().catch(() => {});
    await p.goto(`${APP}/projects/${pid}`);
    await p.getByText("Home page").first().click();
    const sheet = p.getByRole("dialog").last();
    await sheet.getByRole("button", { name: "Modules", exact: true }).click();
    await p.getByText("Launch pages").last().click();
    await p.keyboard.press("Escape");
    await until(async () => good(await api(ana, "GET", `tasks?id=eq.${home}&select=modules`))[0].modules.length === 1, "module saved");
    await pick(p, "Milestone", "Go live");
    await sheet.getByText(/due after the milestone/).waitFor();
    await shot(p, "4-task");
  };
  parts.seeds = async () => {
    const sheet = p.getByRole("dialog").last();
    await more(sheet, "Repeat");
    await p.getByLabel("Tue").or(p.getByRole("checkbox", { name: "Tuesday" })).first().click();
    await shot(p, "5-repeat");
    await button(p, "Add").last().click();
    const [r] = await until(async () => { const x = good(await api(ana, "GET", `task_repeats?project_id=eq.${pid}&select=*`)); return x.length && x; }, "repeat saved");
    assert.deepEqual([r.every, r.days, r.data.title, r.data.modules.length], ["week", [2], "Home page", 1]);
    await p.waitForTimeout(300);
    await more(sheet, "Save as template");
    await p.getByRole("textbox", { name: "New subtask" }).last().fill("Check on a phone");
    await p.keyboard.press("Enter");
    await button(p, "Save template").click();
    await until(async () => good(await api(ana, "GET", `task_templates?project_id=eq.${pid}&select=id`)).length === 1, "template saved");
    await p.goto(`${APP}/projects/${pid}`);
    await button(p, "New task").first().click();
    await p.getByLabel("Use a template").click();
    await p.getByRole("option", { name: "Home page" }).click();
    await p.getByText("Check on a phone").waitFor();
    await shot(p, "6-new-from-template");
    await button(p, "Add task").last().click();
    await until(async () => good(await api(ana, "GET", `tasks?project_id=eq.${pid}&title=eq.Check on a phone&select=id`)).length === 1, "subtask made");
    await more(p, "Project settings");
    await p.getByText("Every week on Tuesday").waitFor().catch(async () => p.getByText(/Tuesday/).first().waitFor());
    await shot(p, "7-settings-seeds");
    await p.keyboard.press("Escape");
  };
  parts.overview = async () => {
    good(await api(max, "POST", "project_followers", { workspace_id: ws, project_id: pid }));
    await tab(p, "Overview").click();
    await button(p, "New update").click();
    await button(p, "At risk").or(p.getByRole("radio", { name: "At risk" })).first().click();
    await p.getByRole("textbox", { name: "Update" }).fill("Waiting on photos from the client.");
    await button(p, "Post update").click();
    await p.getByText("Waiting on photos from the client.").first().waitFor();
    await p.getByText(/moved this task to/).first().waitFor();
    await shot(p, "8-overview");
    await p.goto(`${APP}/projects`);
    await p.getByText("At risk").first().waitFor();
    await shot(p, "9-projects");
    await tab(p, "Running cycles").click();
    await p.getByText("Cycle 1").waitFor();
    await shot(p, "10-running");
  };
  parts.templates = async () => {
    await p.goto(`${APP}/projects/${pid}`);
    await more(p, "Save as template");
    await p.getByRole("textbox", { name: "Name" }).fill("Website project");
    await button(p, "Save template").click();
    await p.getByText("Template saved").waitFor();
    await p.goto(`${APP}/projects/templates`);
    await p.getByText("Website project").waitFor();
    await shot(p, "11-templates");
    await button(p, "New project").last().click();
    await p.getByRole("textbox", { name: "Name" }).fill("Website for Oak");
    await p.getByLabel("Start date").fill(day(30));
    await shot(p, "12-from-template");
    await button(p, "Create").click();
    await p.waitForURL(/projects\/[0-9a-f-]{36}/);
    await p.getByText("Home page").first().waitFor();
    const [np] = good(await api(ana, "GET", "projects?name=eq.Website for Oak&select=id,parts"));
    assert.equal(np.parts.length, 3);
    const [t] = good(await api(ana, "GET", `tasks?project_id=eq.${np.id}&title=eq.Home page&parent_id=is.null&select=due_at&order=due_at&limit=1`));
    assert.ok(t.due_at >= day(30), `dates move along: ${t.due_at}`);
  };
  parts.end = async () => {
    await p.goto(`${APP}/projects/${pid}/cycles`);
    await p.getByRole("button", { name: "Actions for Cycle 1" }).click();
    await p.getByRole("menuitem", { name: "End cycle" }).click();
    await shot(p, "13-end");
    await button(p, "End cycle").last().click();
    await p.getByText(/moved to Cycle 2/).waitFor();
    await p.getByRole("heading", { name: "Ended" }).waitFor();
    await shot(p, "14-ended");
  };
  parts.inbox = async () => {
    await his.goto(`${APP}/inbox`);
    await his.getByText("posted an update: at risk").click();
    await his.waitForURL(/overview/);
    await his.goto(`${APP}/inbox`);
    await his.getByText("posted an update: at risk").waitFor();
    await shot(his, "15-inbox");
  };
  parts.phone = async () => {
    const f = await open(ana, { width: 390, height: 844 });
    for (const [path, name] of [["", "tasks"], ["/overview", "overview"], ["/cycles", "cycles"], ["/modules", "modules"], ["/milestones", "milestones"]]) {
      await f.goto(`${APP}/projects/${pid}${path}`);
      await f.waitForTimeout(1200);
      await fits(f, name);
      await shot(f, `20-phone-${name}`);
    }
    for (const path of ["cycles", "templates"]) { await f.goto(`${APP}/projects/${path}`); await f.waitForTimeout(900); await fits(f, path); await shot(f, `21-phone-${path}`); }
  };
  for (const [name, run] of Object.entries(parts)) {
    try { await run(); console.log(`ok   ${name}`); }
    catch (e) { failed ??= e; console.log(`FAIL ${name}: ${e.message.split("\n").slice(0, 6).join(" | ")}`); await page.screenshot({ path: `${out}/p-fail-${name}.png` }); await page.goto(`${APP}/projects/${pid}`).catch(() => {}); }
  }
} finally { await browser.close(); }
if (errors.length) console.log("page errors:", [...new Set(errors)].slice(0, 10));
if (failed) process.exit(1);
assert.deepEqual(errors, []);
console.log("Planning walk done");
