// Walks projects in a real browser: making one for a client, tasks on the board, an open task with subtasks, a file and a mention,
// columns, a private project, My tasks and Home, a phone, and a board with 1,000 tasks.
// Run with: node --env-file=.env.local dev/walk-projects.mjs <folder for screenshots>
import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import { createRequire } from "node:module";
import { admin, ana, api, APP, ben, client, person, rpc, ws } from "../tests/live/kit.mjs";

const { chromium } = createRequire(import.meta.url)("playwright");
const out = process.argv[2] ?? "walk";
mkdirSync(out, { recursive: true });
const browser = await chromium.launch();
const errors = [];
const open = async (who, size = { width: 1360, height: 880 }) => {
  const p = await (await browser.newContext({ viewport: size, permissions: ["clipboard-read", "clipboard-write"], acceptDownloads: true })).newPage();
  p.setDefaultTimeout(10_000);
  p.on("pageerror", (e) => errors.push(e.message));
  p.on("console", (m) => m.type() === "error" && !/favicon/.test(m.location().url) && errors.push(`${m.text()} ${m.location().url}`));
  await p.goto(`${APP}/login`);
  await p.getByLabel("Email", { exact: true }).fill(who.email);
  await p.getByLabel("Password").fill("long-enough-password");
  await p.keyboard.press("Enter");
  await p.getByRole("link", { name: "My tasks" }).or(p.getByRole("button", { name: /menu/i })).first().waitFor();
  return p;
};
const shot = async (p, name) => { await p.waitForTimeout(450); await p.screenshot({ path: `${out}/p-${name}.png` }); };
const fits = async (p, what) => assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), `${what} is wider than the screen`);
const button = (p, name) => p.getByRole("button", { name, exact: true });
const good = (r) => (assert.ok(r.ok, JSON.stringify(r.data)), r.data);
const lane = (p, name) => p.getByRole("region", { name, exact: true });
let failed = null;
let page;
try {
  const max = await person("max");
  good(await rpc(max, "invite_accept", { p_token: good(await rpc(ana, "invite_create", { p_ws: ws, p_email: max.email, p_role: "member" })) }));
  const maxName = "^Max";
  const c = await client();
  page = await open(ana);

  // A project from the list, for a client.
  await page.getByRole("link", { name: "Projects", exact: true }).first().click();
  await page.getByText("No projects yet").waitFor();
  await shot(page, "1-empty");
  await button(page, "New project").first().click();
  await page.getByLabel("Name", { exact: true }).fill("Website rebuild");
  await page.getByPlaceholder("Client name").fill("Client 1");
  await page.getByRole("option", { name: "Client 1" }).first().click();
  await shot(page, "2-new-project");
  await button(page, "Create").click();
  await page.waitForURL(/\/projects\/[0-9a-f-]{36}/);
  const pid = page.url().match(/projects\/([0-9a-f-]{36})/)[1];
  await lane(page, "To do").waitFor();

  // Tasks: from a column's plus, and from the window.
  await button(page, "Add to To do").click();
  await page.getByLabel("New card in To do").fill("Write the home page");
  await page.keyboard.press("Enter");
  await lane(page, "To do").getByText("Write the home page").waitFor();
  await button(page, "New task").click();
  const box = page.getByRole("dialog", { name: /^New task/ });
  await box.getByLabel("Title").fill("Collect photos");
  await box.getByLabel("Due date").fill("2026-12-01");
  await box.getByRole("button", { name: "Assignees" }).click();
  await page.getByRole("option", { name: new RegExp(maxName) }).first().click();
  await page.keyboard.press("Escape");
  await box.getByRole("button", { name: "Add task", exact: true }).click();
  await lane(page, "To do").getByText("Collect photos").waitFor();
  // The line under a column's cards adds one at the end.
  await lane(page, "To do").getByRole("button", { name: "Add task" }).click();
  await page.getByLabel("New card in To do").fill("Last one");
  await page.keyboard.press("Enter");
  await lane(page, "To do").getByText("Last one").waitFor();
  await page.waitForTimeout(500);
  assert.match((await lane(page, "To do").innerText()).trim(), /Last one\s+Add task$/);
  good(await rpc(ana, "delete_records", { p_type: "task", p_ids: good(await api(ana, "GET", "tasks?title=eq.Last%20one&select=id")).map((x) => x.id) }));
  await page.reload();
  await lane(page, "To do").getByText("Collect photos").waitFor();
  await shot(page, "3-board");

  // An open task.
  await lane(page, "To do").getByText("Write the home page").click();
  const task = page.getByRole("complementary", { name: "Write the home page" }).or(page.getByRole("dialog", { name: "Write the home page" })).first();
  await task.getByLabel("Description").click();
  await page.keyboard.type("Hero, services and a short form.");
  await page.keyboard.press("Enter");
  await page.keyboard.type("Keep it under 300 words.");
  await task.getByLabel("New subtask").fill("Draft the headline");
  await page.keyboard.press("Enter");
  await task.getByText("Draft the headline").waitFor();
  await task.getByLabel("New subtask").fill("Pick a photo");
  await page.keyboard.press("Enter");
  await task.getByText("Pick a photo").waitFor();
  await task.getByLabel("Done: Draft the headline").click();
  await task.getByText("1 of 2 done").waitFor();
  await task.getByRole("button", { name: "Assignees" }).click();
  await page.getByPlaceholder("Find a teammate").fill("Ana");
  await page.keyboard.press("Enter");
  await page.keyboard.press("Escape");
  await task.getByRole("button", { name: "Labels" }).click();
  await page.getByPlaceholder("Find or add a label").fill("Copy");
  await page.keyboard.press("Enter");
  await page.keyboard.press("Escape");
  await task.getByLabel("Files", { exact: true }).setInputFiles({ name: "brief.html", mimeType: "text/html", buffer: Buffer.from("<script>1</script>") });
  await task.getByRole("button", { name: "brief.html", exact: true }).waitFor();
  const [file] = await Promise.all([page.waitForEvent("download"), task.getByRole("button", { name: "brief.html", exact: true }).click()]);
  assert.equal(file.suggestedFilename(), "brief.html");
  await task.getByRole("textbox", { name: "Comment", exact: true }).click();
  await page.keyboard.type("Please check the copy @max");
  await page.getByRole("listbox", { name: "Teammates" }).getByRole("option").first().click();
  await shot(page, "4-task");
  await button(task, "Comment").click();
  await button(task, "Edit comment").waitFor();
  await task.getByText("History", { exact: true }).click();
  await task.getByText("changed the labels").waitFor();
  await shot(page, "5-history");
  const [t] = good(await api(ana, "GET", `tasks?project_id=eq.${pid}&title=eq.Write the home page&select=id,description,labels,assignees,task_comments(mentions)`));
  assert.match(t.description, /under 300 words/);
  assert.deepEqual([t.labels, t.assignees, t.task_comments[0].mentions], [["Copy"], [ana.id], [max.id]]);
  assert.equal(good(await api(admin, "GET", `emails?to_email=eq.${encodeURIComponent(max.email)}&kind=eq.team_mention&select=id`)).length, 1);

  // Escape closes it, and what was being typed is saved.
  await task.getByLabel("Title").fill("Write the home page copy");
  await page.keyboard.press("Escape");
  await lane(page, "To do").getByText("Write the home page copy").waitFor();
  await page.waitForTimeout(700);

  // A card dragged to Done is done.
  const card = await lane(page, "To do").getByText("Collect photos").boundingBox();
  const to = await lane(page, "Done").boundingBox();
  await page.mouse.move(card.x + 20, card.y + 8);
  await page.mouse.down();
  await page.mouse.move(card.x + 60, card.y + 30, { steps: 5 });
  await page.mouse.move(to.x + 120, to.y + 90, { steps: 12 });
  await page.waitForTimeout(200);
  await page.mouse.up();
  await lane(page, "Done").getByText("Collect photos").waitFor();
  await page.waitForTimeout(500);
  assert.ok(good(await api(ana, "GET", `tasks?project_id=eq.${pid}&title=eq.Collect photos&select=done_at`))[0].done_at);

  // Columns and members.
  await button(page, "More actions").click();
  await page.getByRole("menuitem", { name: "Project settings" }).click();
  const set = page.getByRole("dialog", { name: "Project settings" });
  await set.getByLabel("Column 4", { exact: true }).fill("Client review");
  await button(set, "Add column").click();
  await set.getByLabel("Column 5", { exact: true }).fill("Ready to publish");
  await button(set, "Save columns").click();
  await page.getByText("Columns saved").waitFor();
  await shot(page, "6-settings");
  await button(set, "Close").click();
  await lane(page, "Ready to publish").waitFor();

  // The table and the calendar.
  for (const [name, n] of [["Calendar", "7-calendar"]]) {
    await page.getByRole("button", { name, exact: true }).or(page.getByRole("tab", { name, exact: true })).first().click();
    await shot(page, n);
  }

  // The client's page, the list, My tasks and Home.
  await page.goto(`${APP}/clients/${c.id}/projects`);
  await page.getByText("Website rebuild").first().waitFor();
  await shot(page, "8-client");
  await page.goto(`${APP}/projects`);
  await page.getByText("1 of 2", { exact: true }).waitFor();
  await shot(page, "9-list");
  good(await api(ana, "PATCH", `tasks?id=eq.${t.id}`, { due_at: "2026-12-20" }));
  await page.goto(`${APP}/tasks`);
  await page.getByText("Write the home page copy").first().waitFor();
  await shot(page, "10-my-tasks");
  await page.goto(`${APP}/tasks/${t.id}`);
  await page.getByLabel("Title").waitFor();
  assert.equal(await page.getByLabel("Title").inputValue(), "Write the home page copy");
  await page.goto(APP);
  await page.getByRole("link", { name: "Write the home page copy" }).waitFor();
  await shot(page, "11-home");

  // Max is a member: he can't change this project, and a private one isn't there for him.
  const secret = good(await rpc(ana, "project_create", { p_ws: ws, p_name: "Hiring", p_private: true }));
  const his = await open(max);
  await his.goto(`${APP}/projects`);
  await his.getByText("Website rebuild").first().waitFor();
  assert.equal(await his.getByText("Hiring").count(), 0);
  await his.goto(`${APP}/projects/${secret}`);
  await his.getByText("Project not found").waitFor();
  await his.goto(`${APP}/projects/${pid}`);
  await button(his, "More actions").click();
  await his.getByRole("menuitem", { name: "Project details" }).waitFor();
  assert.equal(await his.getByRole("menuitem", { name: "Delete" }).count(), 0);

  // A phone.
  const phone = await open(ana, { width: 360, height: 780 });
  for (const [path, name] of [["projects", "12-phone-list"], [`projects/${pid}`, "13-phone-board"], ["tasks", "14-phone-my-tasks"], [`tasks/${t.id}`, "15-phone-task"], [`clients/${c.id}/projects`, "16-phone-client"]]) {
    await phone.goto(`${APP}/${path}`);
    await phone.waitForTimeout(1200);
    await fits(phone, name);
    await shot(phone, name);
  }

  // 1,000 tasks.
  const big = good(await rpc(ana, "project_create", { p_ws: ws, p_name: "Big one" }));
  const cols = good(await api(ana, "GET", `project_states?project_id=eq.${big}&select=id&order=position`));
  for (let k = 0; k < 5; k++) good(await api(ana, "POST", "tasks", Array.from({ length: 200 }, (_, i) => ({ workspace_id: ws, project_id: big, title: `Task ${k * 200 + i + 1}`, state_id: cols[i % 5].id, assignees: [ana.id], due_at: "2027-01-15" }))));
  let from = Date.now();
  await page.goto(`${APP}/projects/${big}`);
  await lane(page, "Done").getByText(/^Task /).first().waitFor();
  const opened = Date.now() - from;
  const a = await lane(page, "To do").getByText(/^Task /).first().boundingBox();
  await page.evaluate(() => { window.gaps = []; let last = performance.now(); const f = (n) => { window.gaps.push(n - last); last = n; requestAnimationFrame(f); }; requestAnimationFrame(f); });
  await page.mouse.move(a.x + 20, a.y + 8);
  await page.mouse.down();
  for (let i = 1; i <= 40; i++) { await page.mouse.move(a.x + 20 + i * 8, a.y + 8 + i * 3); await page.waitForTimeout(16); }
  await page.mouse.up();
  await page.waitForTimeout(300);
  const gaps = (await page.evaluate(() => window.gaps)).sort((x, y) => x - y);
  console.log(`1,000 tasks: opened in ${opened} ms; dragging, a frame took ${Math.round(gaps[Math.floor(gaps.length / 2)])} ms (median), ${Math.round(gaps[Math.floor(gaps.length * 0.95)])} ms (95%), ${Math.round(gaps.at(-1))} ms (longest)`);
  await shot(page, "17-thousand");
  void ben;
} catch (e) {
  failed = e;
  await page?.screenshot({ path: `${out}/p-failed.png` });
}
await browser.close();
if (errors.length) console.log("Errors on the page:\n" + [...new Set(errors)].join("\n"));
if (failed) throw failed;
assert.deepEqual(errors, []);
console.log("Projects work");
