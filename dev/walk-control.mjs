// Walks the controls for owners in a real browser: rules for the whole agency, the change log, and a script that is written, tried and used by an automation.
// Run with: node --env-file=.env.local dev/walk-control.mjs <folder for screenshots>
import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import { createRequire } from "node:module";
import { ana, api, APP, person, rpc, ws } from "../tests/live/kit.mjs";

const { chromium } = createRequire(import.meta.url)("playwright");
const out = process.argv[2] ?? "walk";
mkdirSync(out, { recursive: true });
const browser = await chromium.launch(), errors = [];
const good = (r) => (assert.ok(r.ok, JSON.stringify(r.data)), r.data);
const enter = async (who, size = { width: 1440, height: 900 }) => {
  const p = await (await browser.newContext({ viewport: size })).newPage();
  p.setDefaultTimeout(12_000);
  p.on("pageerror", (e) => errors.push(e.message));
  p.on("console", (m) => m.type() === "error" && !/favicon/.test(m.location().url) && errors.push(`${m.text()} ${m.location().url}`));
  await p.goto(`${APP}/login`, { timeout: 40_000 });
  await p.getByLabel("Email", { exact: true }).fill(who.email);
  await p.getByLabel("Password").fill("long-enough-password");
  await p.keyboard.press("Enter");
  await p.getByRole("link", { name: "My tasks" }).or(p.getByRole("button", { name: "Menu", exact: true })).first().waitFor({ timeout: 40_000 });
  return p;
};
let p, m;
const shot = async (page, name) => { await page.waitForTimeout(400); await page.screenshot({ path: `${out}/c-${name}.png` }); };
try {
  const max = await person("max");
  good(await rpc(max, "invite_accept", { p_token: good(await rpc(ana, "invite_create", { p_ws: ws, p_email: max.email, p_role: "member" })) }));
  const pid = good(await rpc(ana, "project_create", { p_ws: ws, p_name: "Website" }));
  good(await api(ana, "PATCH", `projects?id=eq.${pid}&select=id`, { parts: ["rules"] }));
  good(await api(ana, "POST", "tasks?select=id", { workspace_id: ws, project_id: pid, title: "Fix the menu", priority: "urgent" }));
  p = await enter(ana);
  const button = (name) => p.getByRole("button", { name, exact: true });
  await p.goto(`${APP}/settings/controls`);
  await p.getByRole("switch", { name: "Start projects" }).waitFor();
  await shot(p, "1-off");
  for (const name of ["Start projects", "Change log", "Scripts"]) { await p.getByRole("switch", { name, exact: true }).click(); await p.waitForTimeout(500); }
  await button("New script").click();
  await p.getByLabel("Name", { exact: true }).fill("Urgent is due soon");
  await button("Try it on a task").click();
  await p.getByPlaceholder(/./).last().fill("menu");
  await p.getByRole("option", { name: /Fix the menu/ }).or(p.getByRole("button", { name: /Fix the menu/ })).first().click();
  await p.getByText("Nothing was changed.").waitFor();
  await shot(p, "2-tried");
  await p.getByLabel("Code").fill('set("status", "Nowhere")');
  await button("Try it on a task").click();
  await p.getByPlaceholder(/./).last().fill("menu");
  await p.getByRole("option", { name: /Fix the menu/ }).or(p.getByRole("button", { name: /Fix the menu/ })).first().click();
  await p.getByText(/There is no status/).waitFor();
  await shot(p, "3-stopped");
  await p.getByLabel("Code").fill('if (task.priority === "urgent") { set("labels", ["Hot"]); log("made hot"); }');
  await button("Save").click();
  await p.getByText("Script saved").waitFor();
  await p.reload();
  await p.getByText("Urgent is due soon").first().waitFor();
  await p.waitForTimeout(800);
  await shot(p, "4-on");

  await p.goto(`${APP}/projects/${pid}`);
  await button("More actions").first().click();
  await p.getByRole("menuitem", { name: "Project settings" }).click();
  await button("Add automation").click();
  await p.getByLabel("Name", { exact: true }).fill("Triage");
  await p.getByLabel("Action 1", { exact: true }).click();
  await p.getByRole("option", { name: "Run a script" }).click();
  await p.getByLabel("Script 1", { exact: true }).click();
  await p.getByRole("option", { name: "Urgent is due soon" }).click();
  await shot(p, "5-rule");
  await button("Save automation").click();
  await p.getByText("Automation saved").waitFor();
  const id = good(await api(ana, "POST", "tasks?select=id", { workspace_id: ws, project_id: pid, title: "Checkout is down", priority: "urgent" }))[0].id;
  let ran = false;
  for (let i = 0; i < 30 && !ran; i++) { await p.waitForTimeout(1000); ran = good(await api(ana, "GET", `tasks?id=eq.${id}&select=labels`))[0].labels.includes("Hot"); }
  assert.ok(ran, "the app ran the script by itself");
  await p.goto(`${APP}/settings/controls`);
  await button("Runs of Urgent is due soon").click();
  await p.getByText("made hot").waitFor();
  await shot(p, "6-runs");

  m = await enter(max, { width: 390, height: 844 });
  await m.goto(`${APP}/settings/controls`);
  await m.waitForTimeout(1500);
  assert.equal(await m.getByRole("switch", { name: "Start projects" }).count(), 0, "members don't see the page");
  await m.goto(`${APP}/projects`);
  await m.waitForTimeout(1500);
  await shot(m, "7-member");
  const phone = await enter(ana, { width: 390, height: 844 });
  await phone.goto(`${APP}/settings/controls`);
  await phone.getByText("Urgent is due soon").first().waitFor();
  await shot(phone, "8-phone");
  assert.equal(await phone.evaluate(() => document.documentElement.scrollWidth > innerWidth), false, "no sideways scroll");
  console.log("Controls work");
} catch (e) { if (p) await shot(p, "failed"); if (m) await shot(m, "failed-max"); console.error(e, errors); process.exitCode = 1; } finally { await browser.close(); }
