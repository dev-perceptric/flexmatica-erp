// Walks the agency's own roles and hidden tasks in a real browser: making a role, giving it to someone, what they see then, and a task for some people only.
// Run with: node --env-file=.env.local dev/walk-roles.mjs <folder for screenshots>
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
const shot = async (page, name) => { await page.waitForTimeout(400); await page.screenshot({ path: `${out}/r-${name}.png` }); };
try {
  const max = await person("max");
  good(await rpc(max, "invite_accept", { p_token: good(await rpc(ana, "invite_create", { p_ws: ws, p_email: max.email, p_role: "member" })) }));
  const client = good(await rpc(ana, "record_new", { p_ws: ws, p_type: "company", p_values: { name: "Northwind Dental" } })).id;
  const pid = good(await rpc(ana, "project_create", { p_ws: ws, p_name: "Website" }));
  const t = good(await api(ana, "POST", "tasks?select=id", { workspace_id: ws, project_id: pid, title: "Salary talks" }))[0].id;
  good(await api(ana, "POST", "tasks?select=id", { workspace_id: ws, project_id: pid, title: "Home page" }));
  p = await enter(ana);
  const button = (name) => p.getByRole("button", { name, exact: true });
  await p.goto(`${APP}/settings/team`);
  await shot(p, "1-none");
  await button("New role").click();
  await p.getByLabel("Name", { exact: true }).fill("Designer");
  for (const [area, level] of [["Clients", "No access"], ["Wiki", "Can view"]]) {
    await p.getByRole("dialog").getByRole("combobox", { name: area, exact: true }).or(p.getByRole("dialog").getByRole("button", { name: area, exact: true })).first().click();
    await p.getByRole("option", { name: level, exact: true }).click();
  }
  await shot(p, "2-role");
  await button("Save").click();
  await p.getByText("Edits projects. Views wiki").waitFor();
  await p.getByLabel(`Role for ${max.email}`).click();
  await p.getByRole("option", { name: "Designer", exact: true }).click();
  await p.waitForTimeout(800);
  await shot(p, "3-given");
  assert.ok(good(await api(ana, "GET", `workspace_members?user_id=eq.${max.id}&select=role_id`))[0].role_id);

  m = await enter(max);
  for (const name of ["Clients", "Quotes", "Invoices"]) assert.equal(await m.getByRole("link", { name, exact: true }).count(), 0, name);
  await shot(m, "4-home");
  await m.goto(`${APP}/clients/${client}`);
  await m.getByText("Your role doesn't include this").waitFor();
  await shot(m, "5-no-access");
  await m.goto(`${APP}/wiki`);
  await m.getByText("View only", { exact: true }).waitFor();
  await m.getByRole("link", { name: "Reports" }).click();
  await m.getByRole("tab", { name: "Tasks" }).or(m.getByRole("button", { name: "Tasks", exact: true })).first().waitFor();
  await shot(m, "6-reports");
  await m.goto(`${APP}/projects/${pid}`);
  await m.getByText("Salary talks").first().waitFor();

  await p.goto(`${APP}/tasks/${t}`);
  await p.getByLabel("Visible to", { exact: true }).click();
  await p.getByRole("option", { name: "Some people" }).click();
  await p.getByText("Its assignees, its creator").waitFor();
  await shot(p, "7-hidden");
  await m.reload();
  await m.getByText("Home page").first().waitFor();
  await m.waitForTimeout(600);
  assert.equal(await m.getByText("Salary talks").count(), 0, "Max doesn't see it");
  await p.getByLabel("Also visible to", { exact: true }).click();
  await p.getByRole("option", { name: /max/i }).first().click();
  await p.keyboard.press("Escape");
  await p.waitForTimeout(600);
  await shot(p, "8-shown-to-max");
  await m.reload();
  await m.getByText("Salary talks").first().waitFor();
  await shot(m, "9-list");
  assert.deepEqual(errors, []);
  console.log("Roles work");
} catch (e) { if (p) await shot(p, "failed"); if (m) await shot(m, "failed-max"); console.error(e, errors); process.exitCode = 1; } finally { await browser.close(); }
