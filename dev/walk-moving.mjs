// Walks moving in from ClickUp and Asana in a real browser: the file, the review, the projects, a stop halfway and undo.
// Run with: node --env-file=.env.local dev/walk-moving.mjs <folder for screenshots>
import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { zipSync } from "fflate";
import { ana, api, APP, person, rpc, ws } from "../tests/live/kit.mjs";

const { chromium } = createRequire(import.meta.url)("playwright");
const out = process.argv[2] ?? "walk", only = process.argv.slice(3);
mkdirSync(out, { recursive: true });
const browser = await chromium.launch();
const errors = [];
const watch = (p) => {
  p.setDefaultTimeout(8_000);
  p.setDefaultNavigationTimeout(40_000);
  p.on("pageerror", (e) => errors.push(e.message));
  p.on("console", (m) => m.type() === "error" && !/favicon/.test(m.location().url) && !/ERR_INTERNET_DISCONNECTED/.test(m.text()) && errors.push(`${m.text()} ${m.location().url}`));
  return p;
};
const open = async (who, size = { width: 1440, height: 900 }) => {
  const p = watch(await (await browser.newContext({ viewport: size, permissions: ["clipboard-read", "clipboard-write"] })).newPage());
  await p.goto(`${APP}/login`);
  await p.getByLabel("Email", { exact: true }).fill(who.email);
  await p.getByLabel("Password").fill("long-enough-password");
  await p.keyboard.press("Enter");
  await p.getByRole("link", { name: "My tasks" }).or(p.getByRole("button", { name: /menu/i })).first().waitFor();
  return p;
};
const shot = async (p, name) => { await p.waitForTimeout(400); await p.screenshot({ path: `${out}/m-${name}.png` }); };
const fits = async (p, what) => assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), `${what} is wider than the screen`);
const button = (p, name) => p.getByRole("button", { name, exact: true });
const good = (r) => (assert.ok(r.ok, JSON.stringify(r.data)), r.data);
const dialog = (p) => p.getByRole("dialog").last();
const more = async (p, name) => { await button(p, "More actions").click(); await p.getByRole("menuitem", { name, exact: true }).click(); };
const pick = async (p, label, name) => { await p.getByLabel(label, { exact: true }).last().click(); await p.getByRole("option", { name }).first().click(); };
const parts = {};
let failed = null, page, kp;
const cell = (v) => (/[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);
const file = (name, head, rows) => { const path = `${out}/${name}`; writeFileSync(path, [head, ...rows.map((r) => head.split(",").map((h) => cell(String(r[h] ?? ""))).join(","))].join("\r\n")); return path; };
const CLICKUP = "Task ID,Task Custom ID,Task Name,Task Content,Status,Date Created,Date Created Text,Due Date,Due Date Text,Start Date,Start Date Text,Parent ID,Attachments,Assignees,Tags,Priority,List Name,Folder Name,Space Name,Time Estimated,Time Estimated Text,Checklists,Comments,Assigned Comments,Time Spent,Time Spent Text,Budget (currency),Channel (drop down)";
const ASANA = "Task ID,Created At,Completed At,Last Modified,Name,Section/Column,Assignee,Assignee Email,Start Date,Due Date,Tags,Notes,Projects,Parent task,Blocked By (Dependencies),Blocking (Dependencies)";
try {
  const kim = await person("Kim"); good(await rpc(kim, "invite_accept", { p_token: good(await rpc(ana, "invite_create", { p_ws: ws, p_email: kim.email, p_role: "member" })) }));
  good(await api(ana, "POST", "companies?select=id", { workspace_id: ws, name: "Harbor Law" }));
  const S = ["to do", "in progress", "client review", "complete"];
  const rows = [
    { "Task ID": "1", "Task Name": "Build the homepage", "Task Content": "Goals\\n- Fast\\n- Clear", Status: "client review", "Date Created": "1764583200000", "Due Date": "1767430800000", Assignees: "[Dana Reyes,Ira Fox]", Tags: "[web]", Priority: "1", "List Name": "Website", "Folder Name": "hidden", "Space Name": "Harbor Law", "Time Estimated": "5400000", Checklists: '{"Before launch":["Check links","Tell the client"]}', Comments: '[{"by":"Dana Reyes","date":"1764669600000","text":"Looks good to me"}]', "Budget (currency)": "1200", "Channel (drop down)": "SEO", Attachments: '[{"title":"brief.pdf","url":"https://example.com/brief.pdf"}]' },
    { "Task ID": "2", "Task Name": "Pick the photos", Status: "complete", "Parent ID": "1", "List Name": "Website", "Folder Name": "hidden", "Space Name": "Harbor Law" },
    ...Array.from({ length: 1200 }, (_, i) => ({ "Task ID": `x${i}`, "Task Name": `Post ${i + 1}`, Status: S[i % 4], Assignees: "[Ira Fox]", "List Name": i % 2 ? "Social posts" : "Ads", "Folder Name": "Marketing", "Space Name": "Agency" })),
  ];
  const clickup = file("clickup.csv", CLICKUP, rows);
  const asana = file("Garden.csv", ASANA, [{ "Task ID": "10", "Created At": "2025-12-01", Name: "Plan the beds", "Section/Column": "Doing", Assignee: "Kim", "Assignee Email": kim.email, "Due Date": "2026-01-09", Notes: "Two rows", Projects: "Garden" }, { "Task ID": "11", "Created At": "2025-12-01", "Completed At": "2025-12-05", Name: "Buy seeds", Projects: "Garden" }]);
  const wrong = file("people.csv", "Name,Email", [{ Name: "Dana", Email: "dana@x.com" }]);
  const jira = file("Jira.csv", "Summary,Issue key,Status,Project name,Priority,Assignee,Due Date,Labels", [{ Summary: "Fix the form", "Issue key": "HL-1", Status: "Waiting on them", "Project name": "Harbor forms", Priority: "Highest", Assignee: "Kim", "Due Date": "20/Feb/26", Labels: "web" }]);
  const notion = `${out}/Notion.zip`;
  writeFileSync(notion, zipSync({ "Plans 1f0e2d3c4b5a69788796a5b4c3d2e1f0_all.csv": new TextEncoder().encode("Name,Status,Due\r\nWrite the plan,In progress,\"March 3, 2026\""), "Plans/Write the plan 1f0e2d3c4b5a69788796a5b4c3d2e1f1.md": new TextEncoder().encode("# Write the plan\n\nStatus: In progress\n\nStart with the goals") }));
  page = await open(ana);
  const p = page;

  parts.file = async () => {
    await p.goto(`${APP}/projects`);
    await more(p, "Move in from another app");
    await button(p, "Choose file").waitFor();
    await shot(p, "start");
    await p.getByLabel("Task file").last().setInputFiles(wrong);
    await p.getByText("This isn't a task export from").waitFor();
    await p.getByLabel("Task file").last().setInputFiles(clickup);
    await p.getByText("1,202 tasks from ClickUp").waitFor();
  };

  parts.review = async () => {
    await p.getByText("Harbor Law").first().waitFor();
    await pick(p, "Dana Reyes on your team", /Kim/);
    await p.getByText("1 person isn't matched to your team").waitFor();
    await p.getByRole("checkbox", { name: "Include Ads" }).click();
    await p.getByText("2 projects, 602 tasks").waitFor();
    await shot(p, "review");
    await p.screenshot({ path: `${out}/m-review-all.png`, fullPage: true });
    await p.getByRole("checkbox", { name: "Include Ads" }).click();
  };

  parts.go = async () => {
    // The connection drops on the third batch, and it goes on from there.
    let n = 0;
    await p.route("**/rpc/import_tasks", (r) => (++n === 3 ? r.fulfill({ status: 400, contentType: "application/json", body: '{"message":"This import stopped for a test"}' }) : r.continue()));
    await button(p, "Move in").click();
    await button(p, "Try again").waitFor({ timeout: 30_000 });
    await shot(p, "stopped");
    const from = Date.now();
    await button(p, "Try again").click();
    await p.getByText("Your projects are in").waitFor({ timeout: 60_000 });
    console.log(`   1,202 tasks, the second try in ${Date.now() - from} ms`);
    await shot(p, "done");
    assert.equal(good(await api(ana, "GET", `imports?select=tasks`))[0].tasks, 1202);
    errors.length = 0;
    await p.getByRole("link", { name: "Website" }).click();
    await p.getByText("Build the homepage").first().click();
    await p.getByText("Before launch").first().waitFor();
    await p.getByText("Looks good to me").first().waitFor();
    await shot(p, "task");
  };

  parts.again = async () => {
    // It stops and the tab is closed. The same file goes on with it in another one, and nothing comes twice.
    await p.unroute("**/rpc/import_tasks").catch(() => {});
    const again = file("again.csv", CLICKUP, Array.from({ length: 500 }, (_, i) => ({ "Task ID": `s${i}`, "Task Name": `Stop ${i}`, Status: "to do", "List Name": "Stopped", "Folder Name": "hidden", "Space Name": "Agency" })));
    const stop = (r) => r.fulfill({ status: 400, contentType: "application/json", body: '{"message":"This import stopped for a test"}' });
    let m = 0;
    await p.route("**/rpc/import_tasks", (r) => (++m === 2 ? stop(r) : r.continue()));
    await p.goto(`${APP}/projects/import`);
    await p.getByLabel("Task file").last().setInputFiles(again);
    await button(p, "Move in").click();
    await button(p, "Try again").waitFor({ timeout: 30_000 });
    await p.unroute("**/rpc/import_tasks");
    await p.goto(`${APP}/projects/import`);
    await p.getByText("Add the same file again to go on with it.").waitFor();
    await p.getByLabel("Task file").last().setInputFiles(again);
    await button(p, "Go on with it").waitFor();
    await shot(p, "go-on");
    await button(p, "Go on with it").click();
    await p.getByText("Your projects are in").waitFor({ timeout: 60_000 });
    assert.equal(good(await api(ana, "GET", "tasks?title=like.Stop*&select=id")).length, 500);
    assert.equal(good(await api(ana, "GET", "projects?name=eq.Stopped&select=id")).length, 1);
    errors.length = 0;
  };

  parts.asana = async () => {
    await p.goto(`${APP}/projects/import`);
    await p.getByText("Earlier imports").waitFor();
    await p.getByLabel("Task file").last().setInputFiles(asana);
    await p.getByText("Everyone is on your team.").waitFor();
    await shot(p, "asana");
    await button(p, "Move in").click();
    await p.getByText("Your projects are in").waitFor({ timeout: 30_000 });
    await button(p, "Undo").click();
    await shot(p, "undo");
    await button(dialog(p), "Delete projects").click();
    await button(p, "Choose file").waitFor();
    await p.getByText("Undone", { exact: true }).waitFor();
    await shot(p, "earlier");
    assert.equal(good(await api(ana, "GET", "projects?name=eq.Garden&select=id")).length, 0);
  };

  parts.others = async () => {
    for (const [name, path, title, due] of [["Harbor forms", jira, "Fix the form", "2026-02-20"], ["Plans", notion, "Write the plan", "2026-03-03"]]) {
      await p.goto(`${APP}/projects/import`);
      await p.getByLabel("Task file").last().setInputFiles(path);
      await button(p, "Move in").waitFor();
      await shot(p, name.split(" ")[0].toLowerCase());
      await button(p, "Move in").click();
      await p.getByText("Your projects are in").waitFor({ timeout: 30_000 });
      const [t] = good(await api(ana, "GET", `tasks?title=eq.${encodeURIComponent(title)}&select=due_at,description,projects(name)`));
      assert.deepEqual([t.projects.name, t.due_at], [name, due]);
      if (path === notion) assert.match(t.description, /Start with the goals/);
    }
  };
  parts.phone = async () => {
    const m = await open(ana, { width: 390, height: 844 });
    await m.goto(`${APP}/projects/import`);
    await button(m, "Choose file").waitFor();
    await fits(m, "the start"); await shot(m, "phone-start");
    await m.getByLabel("Task file").last().setInputFiles(clickup);
    await button(m, "Move in").waitFor();
    await fits(m, "the review"); await shot(m, "phone-review");
    kp = await open(kim);
    await kp.goto(`${APP}/projects/import`);
    await kp.getByText("Owner or admin access required").waitFor();
    assert.equal(await kp.getByText("Earlier imports").count(), 0);
  };

  for (const [name, run] of Object.entries(parts)) { if (only.length && !only.includes(name)) continue; const at = Date.now(); await run(); console.log(`ok ${name} ${Date.now() - at} ms`); }
  assert.deepEqual(errors, []);
  console.log("All parts of the walk are fine");
} catch (e) {
  failed = e;
  await page?.screenshot({ path: `${out}/failed.png` }).catch(() => {});
  await kp?.screenshot({ path: `${out}/failed-kim.png` }).catch(() => {});
  console.log("errors in the browser:", errors.slice(0, 8));
}
await browser.close();
if (failed) throw failed;
