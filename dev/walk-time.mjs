// Walks time in a real browser: turning it on, the timer through pause, reload and another task, logging by hand, changing and deleting,
// the project's Time tab, the report, and a phone.
// Run with: node --env-file=.env.local dev/walk-time.mjs <folder for screenshots>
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
const day = (n) => new Date(Date.parse(`${today()}T12:00:00Z`) + n * 864e5).toISOString().slice(0, 10);
const pick = async (p, label, name) => { await p.getByLabel(label, { exact: true }).last().click(); await p.getByRole("option", { name }).first().click(); };
const tab = (p, name) => p.getByRole("tab", { name, exact: true }).or(p.getByRole("button", { name, exact: true })).first();
const more = async (on, name, p = on.page?.() ?? on) => { await button(on, "More actions").first().click(); await p.getByRole("menuitem", { name, exact: true }).click(); };
const parts = {};
let failed = null, page;
try {
  const max = await person("max");
  good(await rpc(max, "invite_accept", { p_token: good(await rpc(ana, "invite_create", { p_ws: ws, p_email: max.email, p_role: "member" })) }));
  const client = good(await api(ana, "POST", "companies?select=id", { workspace_id: ws, name: "Northwind" }))[0].id;
  const pid = good(await rpc(ana, "project_create", { p_ws: ws, p_name: "Website", p_company: client }));
  const add = async (title, more = {}) => good(await api(ana, "POST", "tasks?select=id", { workspace_id: ws, project_id: pid, title, assignees: [ana.id], ...more }))[0].id;
  const home = await add("Home page", { estimate: 3 }), copy = await add("Write the copy", { estimate: 1 });
  await add("Launch checklist", { estimate: 2, assignees: [max.id] });
  const entries = async () => good(await api(ana, "GET", `time_entries?project_id=eq.${pid}&select=*&order=created_at`));
  /** As if the timer had been running for this many minutes. */
  const ago = async (minutes) => good(await api(admin, "PATCH", `timers?user_id=eq.${ana.id}&select=task_id`, { since: new Date(Date.now() - minutes * 6e4).toISOString() }));
  page = await open(ana);
  const p = page, side = p.locator("aside"), sheet = (id) => p.locator(`[data-task="${id}"]`);

  parts.settings = async () => {
    await p.goto(`${APP}/projects/${pid}`);
    await p.getByText("Home page").first().waitFor();
    assert.equal(await tab(p, "Time").count(), 0, "a new project has no Time tab");
    await more(p, "Project settings");
    await p.getByRole("switch", { name: "Time", exact: true }).click();
    await p.getByRole("switch", { name: "Time is billable" }).waitFor();
    await shot(p, "1-settings");
    await p.keyboard.press("Escape");
    await tab(p, "Time").click();
    await p.getByText("Start a timer on a task").waitFor();
    await shot(p, "2-empty");
  };
  parts.timer = async () => {
    await p.goto(`${APP}/tasks/${home}`);
    await sheet(home).getByText("of 3 h planned").waitFor();
    await button(sheet(home), "Start timer").click();
    await side.getByRole("group", { name: "Timer" }).waitFor();
    await ago(75);
    await p.reload();
    await side.getByText(/^1:15:/).first().waitFor();
    await shot(p, "3-running");
    await button(sheet(home), "Pause").click();
    await side.getByText("paused").waitFor();
    await button(side, "Resume timer").click();
    await button(sheet(home), "Pause").waitFor();
    // Another task takes over, by key, and the first one is logged.
    await p.goto(`${APP}/tasks/${copy}`);
    await sheet(copy).getByText("of 1 h planned").waitFor();
    await p.locator("main").first().focus().catch(() => {});
    await p.keyboard.press("t");
    await p.getByText("1 h 15 min logged on Home page").waitFor();
    assert.deepEqual((await entries()).map((e) => [e.title, e.minutes]), [["Home page", 75]]);
  };
  parts.stop = async () => {
    await ago(600);
    await p.reload();
    await button(side, "Stop timer").click();
    await p.getByText("The timer counted 10 h").waitFor();
    await shot(p, "4-stop");
    await p.getByLabel("Time", { exact: true }).fill("later");
    await p.keyboard.press("Enter");
    await p.getByText("Write a time like 1:30").waitFor();
    await p.getByLabel("Time", { exact: true }).fill("1h 30m");
    await p.getByRole("textbox", { name: "Note", exact: true }).fill("First draft and one round of changes");
    await button(p.getByRole("dialog", { name: "Log time" }), "Log time").click();
    await side.getByRole("group", { name: "Timer" }).waitFor({ state: "detached" });
    await sheet(copy).getByText("30 min over").waitFor();
    await shot(p, "5-over");
  };
  parts.forgotten = async () => {
    good(await rpc(ana, "timer_start", { p_task: home }));
    await ago(600);
    await p.reload();
    await side.getByText(/^10:0/).first().waitFor();
    await button(sheet(copy), "Start timer").click();
    const ask = p.getByRole("dialog", { name: "Log the last timer first" });
    await ask.getByText("Your next timer starts after this").waitFor();
    await shot(p, "5b-forgotten");
    // The browser writes down the refusal this window comes from.
    const i = errors.findIndex((e) => e.includes("rpc/timer_start"));
    if (i >= 0) errors.splice(i, 1);
    await ask.getByLabel("Time", { exact: true }).fill("2h");
    await button(ask, "Log time").click();
    await p.getByText("2 h logged on Home page").waitFor();
    await button(sheet(copy), "Pause").waitFor();
    good(await rpc(ana, "timer_discard", { p_ws: ws }));
    good(await api(admin, "DELETE", `time_entries?task_id=eq.${home}&minutes=eq.120&select=id`));
    await p.reload();
    await button(sheet(copy), "Start timer").waitFor();
  };
  parts.hand = async () => {
    await button(sheet(copy), "Log time").click();
    await p.getByLabel("Time", { exact: true }).fill("0:20");
    await p.getByLabel("Day", { exact: true }).fill(day(-1));
    await p.getByRole("switch", { name: "Billable" }).click();
    await button(p.getByRole("dialog", { name: "Log time" }), "Log time").click();
    await sheet(copy).getByText("not billable").waitFor();
    await button(sheet(copy), "Actions for 20 min").click();
    await p.getByRole("menuitem", { name: "Edit" }).click();
    await p.getByLabel("Time", { exact: true }).fill("0:25");
    await button(p, "Save").click();
    await button(sheet(copy), "Actions for 25 min").click();
    await p.getByRole("menuitem", { name: "Delete" }).click();
    await sheet(copy).getByText("not billable").waitFor({ state: "detached" });
    await button(p, "Undo").click();
    await sheet(copy).getByText("not billable").waitFor();
    await tab(sheet(copy), "History").click();
    await sheet(copy).getByText("logged 1 h 30 min").waitFor();
    await shot(p, "6-history");
  };
  parts.project = async () => {
    const sums = [[-1, 95, true], [-2, 240, true], [-3, 45, false], [-4, 180, true], [-6, 130, false], [-8, 60, true]];
    for (const [n, minutes, billable] of sums) good(await api(max, "POST", "time_entries?select=id", { workspace_id: ws, task_id: home, day: day(n), minutes, billable, note: "Layout" }));
    await p.goto(`${APP}/projects/${pid}`);
    await p.getByText("All tasks").first().click();
    await p.getByRole("columnheader", { name: /Logged/ }).waitFor();
    await tab(p, "Time").click();
    await p.getByText("Over plan").waitFor();
    await pick(p, "Period", "Other dates");
    await p.getByLabel("From", { exact: true }).fill(day(-10));
    await p.getByLabel("To", { exact: true }).fill(day(0));
    await p.getByText("Layout").first().waitFor();
    await shot(p, "7-project");
    await p.getByRole("tab", { name: "By task" }).or(button(p, "By task")).or(p.getByRole("radio", { name: "By task" })).first().click();
    await shot(p, "8-project-task");
  };
  parts.report = async () => {
    await p.goto(`${APP}/reports/time`);
    await pick(p, "Period", "This year");
    await p.getByText("Northwind").first().waitFor();
    await shot(p, "9-report");
    for (const x of ["By person", "By project", "By client"]) { await p.getByRole("tab", { name: x }).or(button(p, x)).or(p.getByRole("radio", { name: x })).first().click(); await shot(p, `10-report-${x.slice(3)}`); }
    await p.getByText("Write the copy").first().click();
    await p.getByText("Edit time").waitFor();
    await p.keyboard.press("Escape");
  };
  parts.phone = async () => {
    good(await rpc(ana, "timer_start", { p_task: home }));
    const f = await open(ana, { width: 390, height: 844 });
    for (const [path, name] of [[`/projects/${pid}/time`, "project"], ["/reports/time", "report"], [`/tasks/${home}`, "task"]]) { await f.goto(`${APP}${path}`); await f.waitForTimeout(1500); await fits(f, name); await shot(f, `20-phone-${name}`); }
    await f.locator('[data-key="time"]').scrollIntoViewIfNeeded();
    await shot(f, "21-phone-time");
  };
  for (const [name, run] of Object.entries(parts)) {
    try { await run(); console.log(`ok   ${name}`); }
    catch (e) { failed ??= e; console.log(`FAIL ${name}: ${e.message.split("\n").slice(0, 6).join(" | ")}`); await page.screenshot({ path: `${out}/p-fail-${name}.png` }); await page.goto(`${APP}/projects/${pid}`).catch(() => {}); }
  }
} finally { await browser.close(); }
if (errors.length) console.log("page errors:", [...new Set(errors)].slice(0, 10));
if (failed) process.exit(1);
assert.deepEqual(errors, []);
console.log("Time walk done");
