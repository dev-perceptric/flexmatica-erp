// Walks a project's types and rules in a real browser: types, fields, a formula, allowed moves, an approval, automations with their log,
// old tasks, the project's Slack channel when the stand-in for Composio runs, and a phone.
// Run with: node --env-file=.env.local dev/walk-rules.mjs <folder for screenshots>
import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import { createRequire } from "node:module";
import { ana, api, APP, connect, person, post, rpc, today, ws } from "../tests/live/kit.mjs";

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
const settings = async (p) => { await button(p, "More actions").first().click(); await p.getByRole("menuitem", { name: "Project settings", exact: true }).click(); };
const menu = async (p, of, name) => { await button(p, `Actions for ${of}`).click(); await p.getByRole("menuitem", { name, exact: true }).click(); };
const parts = {};
let failed = null, page;
try {
  await connect({});
  const kim = await person("Kim");
  good(await rpc(kim, "invite_accept", { p_token: good(await rpc(ana, "invite_create", { p_ws: ws, p_email: kim.email, p_role: "member" })) }));
  const pid = good(await rpc(ana, "project_create", { p_ws: ws, p_name: "Website" }));
  const add = async (title, more = {}) => good(await api(ana, "POST", "tasks?select=id", { workspace_id: ws, project_id: pid, title, ...more }))[0].id;
  const home = await add("Home page");
  await add("About page");
  page = await open(ana);
  const p = page;

  parts.types = async () => {
    await p.goto(`${APP}/projects/${pid}`);
    await p.getByText("Home page").first().waitFor();
    await settings(p);
    for (const part of ["Types and fields", "Allowed moves", "Automations"]) { await p.getByRole("switch", { name: part, exact: true }).click(); await p.waitForTimeout(500); }
    await button(p, "Add type").click();
    await dialog(p).getByLabel("Name", { exact: true }).fill("Bug");
    await pick(p, "Color", "Red");
    await shot(p, "type");
    await button(p, "Save type").click();
    await button(p, "Actions for Bug").waitFor();
    const field = async (name, kind, more = async () => {}) => {
      await button(p, "Add field").click();
      await dialog(p).getByLabel("Name", { exact: true }).fill(name);
      if (kind) await pick(p, "Kind", kind);
      await more(dialog(p));
      await shot(p, `field-${name.toLowerCase()}`);
      await button(p, "Save field").click();
      await button(p, `Actions for ${name}`).waitFor();
    };
    await field("Channel", "Choice", async (d) => { await d.getByLabel("Choice 1", { exact: true }).fill("Search"); await d.getByLabel("Choice 2", { exact: true }).fill("Social"); await d.getByLabel("Choice 2", { exact: true }).press("Enter"); await d.getByLabel("Choice 3", { exact: true }).fill("Email"); });
    await field("Hours", "Number");
    await field("Severity", "Slider", async (d) => { await d.getByRole("switch", { name: "Only for some types" }).click(); await d.getByRole("checkbox", { name: "Bug" }).click(); await d.getByRole("checkbox", { name: "Task" }).click(); });
    await field("Browser", null, async (d) => { await d.getByRole("switch", { name: "Required" }).click(); await d.getByRole("switch", { name: "Only for some types" }).click(); await d.getByRole("checkbox", { name: "Bug" }).click(); await d.getByRole("checkbox", { name: "Task" }).click(); });
    await field("Cost", "Formula", async (d) => { await d.getByLabel("Formula", { exact: true }).fill("{Hours} * 80 +"); await d.getByLabel("Formula", { exact: true }).blur(); await shot(p, "formula-wrong"); await d.getByLabel("Formula", { exact: true }).fill("{Hours} * 80"); });
    await button(p, "Add type").scrollIntoViewIfNeeded();
    await shot(p, "types-settings");
  };

  parts.flow = async () => {
    const names = good(await api(ana, "GET", `project_states?project_id=eq.${pid}&select=name,kind&order=position`)).map((s) => s.name);
    console.log("columns:", names.join(", "));
    await button(p, "Edit moves from To do").click();
    await pick(p, "Tasks leave this column", "Only to some columns");
    await dialog(p).getByRole("checkbox", { name: "In progress", exact: true }).click();
    await shot(p, "moves");
    await button(p, "Save moves").click();
    await button(p, "Save moves").waitFor({ state: "hidden" });
    await button(p, "Edit moves from Review").click();
    await pick(p, "Tasks leave this column", "After an approval");
    await pick(p, "Approved tasks go to", "Done");
    await pick(p, "Declined tasks go to", "In progress");
    await shot(p, "approval-form");
    await button(p, "Save moves").click();
    await button(p, "Save moves").waitFor({ state: "hidden" });
    await button(p, "Edit moves from Review").scrollIntoViewIfNeeded();
    await shot(p, "flow-settings");
  };

  parts.rules = async () => {
    await button(p, "Add automation").click();
    const d = dialog(p);
    await d.getByLabel("Name", { exact: true }).fill("Urgent bugs");
    await button(d, "Add condition").click();
    await pick(p, "Condition 1", "Type");
    await d.getByLabel("Values 1", { exact: true }).click();
    await p.getByRole("option", { name: "Bug" }).click();
    await p.keyboard.press("Escape");
    await d.getByLabel("People 1", { exact: true }).click();
    await p.getByRole("option", { name: "Project lead" }).click();
    await p.keyboard.press("Escape");
    await button(d, "Add action").click();
    await d.getByLabel("Comment 2", { exact: true }).fill("{code} is a new bug. Please look today.");
    await button(d, "Add action").click();
    await pick(p, "Action 3", "Set the priority");
    await pick(p, "Priority 3", "Urgent");
    await shot(p, "rule");
    await button(p, "Save automation").click();
    await button(p, "Actions for Urgent bugs").waitFor();
    await pick(p, "Archive closed tasks", "After 1 month");
    await p.waitForTimeout(500);
    await pick(p, "Close open tasks nobody touched", "After 6 months");
    await p.getByLabel("They go to").waitFor();
    await button(p, "Add automation").scrollIntoViewIfNeeded();
    await shot(p, "rules-settings");
    await p.keyboard.press("Escape");
  };

  let bug = "";
  parts.task = async () => {
    await button(p, "New task").click();
    const d = dialog(p);
    await d.getByLabel("Title", { exact: true }).fill("Menu jumps");
    await pick(p, "Type", "Bug");
    await d.getByText("Severity").waitFor();
    await button(d, "Add task").click();
    await d.getByText("Browser is required").waitFor();
    await d.locator('[data-field="Browser"]').getByRole("button").or(d.locator('[data-field="Browser"] input')).first().click();
    await p.keyboard.type("Safari 19");
    await p.keyboard.press("Enter");
    await d.locator('[data-field="Severity"] input[type=range]').focus();
    for (let i = 0; i < 7; i++) await p.keyboard.press("ArrowRight");
    await d.locator('[data-field="Hours"]').getByRole("button").or(d.locator('[data-field="Hours"] input')).first().click();
    await p.keyboard.type("3");
    await p.keyboard.press("Tab");
    await d.getByText("240").waitFor();
    await shot(p, "new-task");
    await button(d, "Add task").click();
    await p.waitForTimeout(800);
    const [t] = good(await api(ana, "GET", `tasks?title=eq.Menu%20jumps&select=id,priority,assignees,fields`));
    bug = t.id;
    assert.equal(t.priority, "urgent");
    assert.deepEqual(t.assignees, [ana.id]);
    await p.goto(`${APP}/tasks/${bug}`);
    await p.getByText("is a new bug. Please look today.").waitFor();
    await p.getByText("Safari 19").waitFor();
    await shot(p, "task");
    await p.getByText("Automation", { exact: true }).last().scrollIntoViewIfNeeded();
    await shot(p, "task-comment");
  };

  const to = async (name) => good(await rpc(ana, "update_record", { p_type: "task", p_id: home, p_key: "state_id", p_value: good(await api(ana, "GET", `project_states?project_id=eq.${pid}&name=eq.${encodeURIComponent(name)}&select=id`))[0].id }));
  parts.approve = async () => {
    await p.goto(`${APP}/tasks/${home}`);
    await p.locator("[data-key=state], [data-field-key=state]").or(button(p, "Status: To do")).or(p.getByRole("button", { name: /^To do$/ })).first().click();
    await p.waitForTimeout(300);
    const options = await p.getByRole("option").allTextContents();
    console.log("ways out of To do:", options.join(" | "));
    await p.keyboard.press("Escape");
    await to("In progress");
    await to("Review");
    await p.reload();
    await button(p, "Approve").waitFor();
    assert.equal(await button(p, "Mark done").count(), 0, "it waits for a yes");
    await shot(p, "waits");
    await button(p, "Decline").click();
    await p.getByLabel("What should change").fill("The headline is too long.");
    await shot(p, "decline");
    await button(dialog(p), "Decline").click();
    await p.getByText("The headline is too long.").waitFor();
    await button(p, "Approve").waitFor({ state: "hidden" });
    await button(p, "Show history").or(p.getByRole("tab", { name: "History" })).or(button(p, "History")).first().click();
    await p.getByText(/declined this task/).waitFor();
    await shot(p, "history");
    // Someone who isn't the lead sees who it waits for.
    await to("In progress");
    await to("Review");
    const k = await open(kim);
    await k.goto(`${APP}/tasks/${home}`);
    await k.getByText("Waiting for approval").waitFor();
    assert.equal(await button(k, "Approve").count(), 0);
    await shot(k, "waits-teammate");
    await k.context().close();
    await p.goto(`${APP}/inbox`);
    await p.waitForTimeout(800);
    await shot(p, "inbox");
  };

  parts.lists = async () => {
    await p.goto(`${APP}/projects/${pid}`);
    await p.getByText("Menu jumps").first().waitFor();
    await shot(p, "board");
    await p.getByText("All tasks", { exact: true }).first().click();
    await p.waitForTimeout(700);
    await shot(p, "table");
    await settings(p);
    await menu(p, "Urgent bugs", "Log");
    await p.getByText("Done", { exact: true }).last().waitFor();
    await shot(p, "log");
    await p.keyboard.press("Escape");
  };

  // A quick way to add a task can't ask for a required field, so the whole window opens with the title there.
  parts.required = async () => {
    const [f] = good(await api(ana, "POST", "task_fields?select=id", { workspace_id: ws, project_id: pid, name: "Budget code", kind: "text", required: true }));
    await p.goto(`${APP}/tasks/${home}`);
    await p.getByLabel("New subtask").fill("Write the intro");
    await p.keyboard.press("Enter");
    await p.getByText("New task in Website").waitFor();
    await dialog(p).getByText("Budget code").first().waitFor();
    assert.ok(await dialog(p).getByRole("textbox").evaluateAll((all) => all.some((x) => x.value === "Write the intro")));
    await shot(p, "required");
    await button(dialog(p), "Discard").click();
    good(await api(ana, "DELETE", `task_fields?id=eq.${f.id}`));
  };

  parts.slack = async () => {
    const step = (name, more = {}) => post("/api/integrations", { ws, step: name, ...more }, ana);
    const { data } = await step("slack_connect");
    if (!data.url) return console.log("no Slack stand-in, so its part is left out");
    const back = new URL((await fetch(data.url, { method: "POST", redirect: "manual", body: new URLSearchParams({ how: "ok" }) })).headers.get("location"));
    good(await step("slack_finish", { attempt: back.searchParams.get("slack") }));
    await p.goto(`${APP}/projects/${pid}`);
    await p.getByText("Menu jumps").first().waitFor();
    await settings(p);
    await p.getByLabel("Channel", { exact: true }).scrollIntoViewIfNeeded();
    await pick(p, "Channel", "#wins");
    await p.getByRole("checkbox", { name: "Status changes" }).click();
    await p.waitForTimeout(700);
    await shot(p, "slack");
    const [s] = good(await api(ana, "GET", `project_slack?project_id=eq.${pid}`));
    assert.deepEqual([s.channel_name, s.types.includes("task.moved")], ["wins", true]);
    await p.keyboard.press("Escape");
  };

  parts.phone = async () => {
    const m = await open(ana, { width: 360, height: 760 });
    await m.goto(`${APP}/tasks/${bug}`);
    await m.getByText("Safari 19").waitFor();
    await fits(m, "the task");
    await shot(m, "phone-task");
    await m.goto(`${APP}/projects/${pid}`);
    await m.waitForTimeout(900);
    await settings(m);
    await button(m, "Add automation").scrollIntoViewIfNeeded();
    await shot(m, "phone-settings");
    await menu(m, "Urgent bugs", "Edit");
    await shot(m, "phone-rule");
    await fits(m, "the automation");
    await dialog(m).getByLabel("Action 3", { exact: true }).scrollIntoViewIfNeeded();
    await shot(m, "phone-rule-2");
    await m.context().close();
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
console.log("Types and rules work", today());
