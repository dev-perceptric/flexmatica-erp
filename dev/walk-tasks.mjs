// Walks better tasks in a real browser: writing with formatting and pictures, two people on one description, related tasks, copies,
// labels, the new task window with drafts and a filled-in link, archive, trash, the Inbox, and a phone.
// Run with: node --env-file=.env.local dev/walk-tasks.mjs <folder for screenshots>
import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import { createRequire } from "node:module";
import { ana, api, APP, person, rpc, ws } from "../tests/live/kit.mjs";

const { chromium } = createRequire(import.meta.url)("playwright");
const out = process.argv[2] ?? "walk";
mkdirSync(out, { recursive: true });
const browser = await chromium.launch();
const errors = [];
const open = async (who, size = { width: 1440, height: 900 }) => {
  const p = await (await browser.newContext({ viewport: size, permissions: ["clipboard-read", "clipboard-write"] })).newPage();
  p.setDefaultTimeout(8_000);
  p.on("pageerror", (e) => errors.push(e.message));
  p.on("console", (m) => m.type() === "error" && !/favicon/.test(m.location().url) && !(m.text().includes("400") && /rpc\/task_write$/.test(m.location().url)) && errors.push(`${m.text()} ${m.location().url}`));
  await p.goto(`${APP}/login`);
  await p.getByLabel("Email", { exact: true }).fill(who.email);
  await p.getByLabel("Password").fill("long-enough-password");
  await p.keyboard.press("Enter");
  await p.getByRole("link", { name: "My tasks" }).or(p.getByRole("button", { name: /menu/i })).first().waitFor();
  return p;
};
const shot = async (p, name) => { await p.waitForTimeout(400); await p.screenshot({ path: `${out}/t-${name}.png` }); };
const fits = async (p, what) => assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), `${what} is wider than the screen`);
const button = (p, name) => p.getByRole("button", { name, exact: true });
const good = (r) => (assert.ok(r.ok, JSON.stringify(r.data)), r.data);
const lane = (p, name) => p.getByRole("region", { name, exact: true });
const until = async (check, what) => { for (let i = 0; i < 130; i++) { const x = await check(); if (x) return x; await new Promise((r) => setTimeout(r, 100)); } assert.fail(`never happened: ${what}`); };
const sheet = (p, name) => p.getByRole("complementary", { name, exact: true }).or(p.getByRole("dialog", { name, exact: true })).first();
const row = async (id) => good(await api(ana, "GET", `tasks?id=eq.${id}&select=*`))[0];
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");
let failed = null;
let page, his;
try {
  const max = await person("max");
  good(await rpc(max, "invite_accept", { p_token: good(await rpc(ana, "invite_create", { p_ws: ws, p_email: max.email, p_role: "member" })) }));
  const pid = good(await rpc(ana, "project_create", { p_ws: ws, p_name: "Website" }));
  const other = good(await rpc(ana, "project_create", { p_ws: ws, p_name: "Ads" }));
  const add = async (more) => good(await api(ana, "POST", "tasks?select=id", { workspace_id: ws, project_id: pid, ...more }))[0].id;
  const main = await add({ title: "Home page" });
  const ads = await add({ title: "Launch ads", project_id: other });
  [page, his] = await Promise.all([open(ana), open(max)]);

  // Formatting, a checklist, a table and a picture, written in place.
  await page.goto(`${APP}/projects/${pid}`);
  await lane(page, "Backlog").or(lane(page, "To do")).first().waitFor();
  await page.getByText("Home page").first().click();
  const task = sheet(page, "Home page");
  const text = task.getByRole("textbox", { name: "Description" });
  await text.click();
  await page.keyboard.type("/large");
  await page.getByRole("listbox", { name: "Insert" }).getByRole("option", { name: "Large heading" }).waitFor();
  await shot(page, "1-insert-menu");
  await page.keyboard.press("Enter");
  await page.keyboard.type("Brief");
  await page.keyboard.press("Enter");
  await page.keyboard.type("Ask @max");
  await page.getByRole("listbox", { name: "Teammates" }).getByRole("option").first().waitFor();
  await page.keyboard.press("Enter");
  await page.keyboard.type("about **photos** first.");
  await page.keyboard.press("Enter");
  await page.keyboard.type("/check");
  await page.keyboard.press("Enter");
  await page.keyboard.type("Logo");
  await page.keyboard.press("Enter");
  await page.keyboard.type("Colors");
  await page.keyboard.press("Enter");
  await page.keyboard.press("Enter");
  await task.getByLabel("Pictures").first().setInputFiles({ name: "mood.png", mimeType: "image/png", buffer: PNG });
  await text.locator("img[src^=blob]").waitFor();
  await text.locator("li input[type=checkbox]").first().click();
  const saved = await until(async () => { const r = await row(main); return r.doc && /\[x\] Logo/.test(r.description) && /\[Picture\]/.test(r.description) ? r : null; }, "the description saves by itself");
  assert.match(saved.description, /^Brief\nAsk @.+ about photos first\.\n\[x\] Logo\n\[ \] Colors/);
  assert.ok(JSON.stringify(saved.doc).includes('"bold"'));
  await shot(page, "2-written");

  // The same task somewhere else: a newer text comes in, and a clash asks.
  await his.goto(`${APP}/tasks/${main}`);
  const hisText = sheet(his, "Home page").getByRole("textbox", { name: "Description" });
  await hisText.getByText("photos").waitFor();
  await until(async () => (await hisText.locator("img[src^=blob]").count()) > 0, "his picture shows");
  await hisText.getByText("Brief").click();
  await his.keyboard.press("End");
  await his.keyboard.type(" by Max");
  await until(async () => /Brief by Max/.test((await row(main)).description), "his change saves");
  await text.getByText("Brief").click();
  await page.keyboard.press("End");
  await page.keyboard.type(" by Ana");
  await task.getByText("Someone else changed this description").waitFor();
  await shot(page, "3-clash");
  await button(task, "Keep mine").click();
  await until(async () => /Brief by Ana/.test((await row(main)).description), "hers is kept");
  // Closed while it asks, her text is still there when the task is opened again.
  await hisText.getByText("Brief").click();
  await his.waitForTimeout(300);
  good(await rpc(max, "task_write", { p_task: main, p_rev: (await row(main)).doc_rev, p_doc: { type: "doc", content: [{ type: "heading", attrs: { level: 1 }, content: [{ type: "text", text: "Brief by Max" }] }] } }));
  await text.getByText("Brief by Ana").click();
  await page.keyboard.press("End");
  await page.keyboard.type(" again");
  await task.getByRole("button", { name: "Close", exact: true }).click();
  await page.getByText("Your description isn't saved yet").waitFor();
  await page.getByText("Home page").first().click();
  await text.getByText("Brief by Ana again").waitFor();
  await button(task, "Keep mine").click();
  await until(async () => /Brief by Ana again/.test((await row(main)).description), "her text is kept");
  await button(task, "Stop following").click();
  await button(task, "Follow").click();
  await button(task, "Stop following").waitFor();
  // Excel copies a picture beside the text.
  await text.getByText("Colors", { exact: true }).click();
  await page.keyboard.press("End");
  await text.evaluate((el) => { const d = new DataTransfer(); d.setData("text/plain", " and fonts"); d.items.add(new File(["x"], "image.png", { type: "image/png" })); el.dispatchEvent(new ClipboardEvent("paste", { clipboardData: d, bubbles: true, cancelable: true })); });
  await text.getByText("Colors and fonts", { exact: true }).waitFor();
  await button(task, "More actions").click();
  await page.getByRole("menuitem", { name: "Version history" }).click();
  const versions = page.getByRole("dialog", { name: "Version history" });
  await versions.getByRole("list", { name: "Versions" }).getByRole("button").nth(1).click();
  await versions.getByText("Brief by Max").waitFor();
  await shot(page, "4-versions");
  await button(versions, "Restore this version").click();
  await text.getByText("Brief by Max").waitFor();

  // Related tasks, a parent in another project, links, reactions, answers.
  await button(task, "Blocked by").click();
  await page.getByPlaceholder("Title or number").fill("launch");
  await page.getByRole("option", { name: /Launch ads/ }).click();
  await task.getByRole("region", { name: "Blocked by" }).getByText("Launch ads").waitFor();
  await button(task, "Add link").click();
  await task.getByLabel("Address").fill("javascript:alert(1)");
  await page.keyboard.press("Enter");
  await task.getByText("Enter a web address").waitFor();
  await task.getByLabel("Address").fill("example.com/brief");
  await task.getByLabel("Name (optional)").fill("The brief");
  await page.keyboard.press("Enter");
  assert.equal(await task.getByRole("link", { name: "The brief" }).getAttribute("href"), "https://example.com/brief");
  await task.getByRole("textbox", { name: "Comment", exact: true }).click();
  await page.keyboard.type("Ready to look?");
  await page.keyboard.press("Control+Enter");
  await button(task, "Edit comment").waitFor();
  await his.reload();
  const hisTask = sheet(his, "Home page");
  await button(hisTask, "Reply").first().click();
  await hisTask.getByRole("textbox", { name: "Comment", exact: true }).first().click();
  await his.keyboard.type("Yes, it reads well");
  await button(hisTask, "Reply").last().click();
  await hisTask.getByText("Yes, it reads well").waitFor();
  await button(hisTask, "Add a reaction").first().click();
  await his.getByRole("menuitem", { name: "🎉" }).click();
  await hisTask.getByRole("button", { name: /🎉 1/ }).waitFor();

  // In a window and on the whole page, with the details beside the text.
  await button(task, "Shown: beside the list").click();
  await page.getByRole("menuitem", { name: "Full page" }).click();
  await shot(page, "5-full-page");
  await button(task, "Shown: full page").click();
  await page.getByRole("menuitem", { name: "In a window" }).click();
  await shot(page, "6-window");
  await button(task, "Shown: in a window").click();
  await page.getByRole("menuitem", { name: "Beside the list" }).click();

  // A copy goes to another project and opens there.
  await button(task, "More actions").click();
  await page.getByRole("menuitem", { name: "Make a copy" }).click();
  await button(page.getByRole("dialog", { name: "Make a copy" }), "Copy").click();
  await until(async () => good(await api(ana, "GET", `tasks?project_id=eq.${pid}&title=eq.Home%20page&select=id`)).length === 2, "the copy is made");
  await page.waitForTimeout(500);
  await sheet(page, "Home page").getByRole("button", { name: "Close", exact: true }).click();
  await lane(page, "To do").getByText("Blocked").or(page.getByText("Blocked", { exact: true })).first().waitFor();
  await shot(page, "7-board");

  // The new task window: add another, a draft, and a link that fills it in.
  await button(page, "New task").click();
  let box = page.getByRole("dialog", { name: "New task in Website" });
  await box.getByLabel("Title").fill("One");
  await box.getByLabel("Add another after this one").click();
  await box.getByRole("button", { name: "Add task", exact: true }).click();
  await until(async () => (await box.getByLabel("Title").inputValue()) === "", "the window is ready for the next one");
  await box.getByLabel("Title").fill("Half an idea");
  await box.getByRole("textbox", { name: "Description" }).click();
  await page.keyboard.type("- some notes");
  await shot(page, "8-new-task");
  await box.getByLabel("Title").click();
  await page.keyboard.press("Escape");
  await page.getByText("Saved in Drafts").waitFor();
  await page.goto(`${APP}/tasks/drafts`);
  await page.getByText("Half an idea").click();
  box = page.getByRole("dialog", { name: "New task in Website" });
  await box.getByText("some notes").waitFor();
  await box.getByRole("button", { name: "Add task", exact: true }).click();
  await page.getByText("No drafts").waitFor();
  await page.goto(`${APP}/projects/${pid}?new=task&title=From%20a%20link&priority=high&assignee=me&due_date=2027-02-01&start_date=nope`);
  box = page.getByRole("dialog", { name: "New task in Website" });
  assert.deepEqual([await box.getByLabel("Title").inputValue(), await box.getByLabel("Due date").inputValue(), await box.getByLabel("Start date").inputValue()], ["From a link", "2027-02-01", ""]);
  await box.getByRole("button", { name: "Add task", exact: true }).click();
  await until(async () => good(await api(ana, "GET", `tasks?title=eq.From%20a%20link&select=priority,assignees`)).some((t) => t.priority === "high" && t.assignees[0] === ana.id), "the link's task is made");
  await until(async () => !page.url().includes("new="), "the address is plain again");

  // The Back button keeps what was typed.
  await page.goto(`${APP}/projects`);
  await page.getByText("Website", { exact: true }).first().click();
  await button(page, "New task").click();
  await page.getByRole("dialog", { name: "New task in Website" }).getByLabel("Title").fill("Typed and gone");
  await page.goBack();
  await until(async () => good(await api(ana, "GET", "task_drafts?select=data")).some((d) => d.data.title === "Typed and gone"), "Back keeps a draft");
  await page.goto(`${APP}/projects/${pid}`);

  // Labels and who new tasks go to.
  await button(page, "More actions").click();
  await page.getByRole("menuitem", { name: "Project settings" }).click();
  const set = page.getByRole("dialog", { name: "Project settings" });
  await set.getByLabel("New label").fill("SEO");
  await page.keyboard.press("Enter");
  await set.getByLabel("Name of SEO").waitFor();
  await set.getByLabel("Group of SEO").fill("Channel");
  await page.keyboard.press("Enter");
  await until(async () => good(await api(ana, "GET", `task_labels?project_id=eq.${pid}&name=eq.SEO&select=grp`))[0]?.grp === "Channel", "the group saves");
  await shot(page, "9-labels");
  await button(set, "Close").click();

  // Ana hides a comment: Max doesn't find it anymore, and it comes back.
  const [c] = good(await api(ana, "POST", "task_comments?select=id", { workspace_id: ws, task_id: ads, body: "Between us" }));
  await page.goto(`${APP}/tasks/${ads}`);
  await button(sheet(page, "Launch ads"), "Hide comment").last().click();
  await page.getByText("Only owners and admins see this comment now").waitFor();
  await sheet(page, "Launch ads").getByText("Hidden", { exact: true }).waitFor();
  await shot(page, "9b-hidden");
  assert.equal(good(await api(max, "GET", `task_comments?id=eq.${c.id}&select=id`)).length, 0);
  await button(sheet(page, "Launch ads"), "Show to everyone again").click();
  await page.getByText("Everyone sees this comment again").waitFor();

  // Archive, then the trash.
  good(await rpc(ana, "update_record", { p_type: "task", p_id: main, p_key: "done_at", p_value: new Date().toISOString() }));
  await page.goto(`${APP}/tasks/${main}`);
  await button(sheet(page, "Home page"), "More actions").click();
  await page.getByRole("menuitem", { name: "Archive", exact: true }).click();
  await page.getByText("This task is archived, so it can only be read.").waitFor();
  await shot(page, "10-archived");
  await page.goto(`${APP}/tasks/archived`);
  await page.getByRole("button", { name: /^Restore .*Home page/ }).click();
  await page.getByText("Nothing archived").waitFor();
  await page.goto(`${APP}/tasks/${ads}`);
  await button(sheet(page, "Launch ads"), "More actions").click();
  await page.getByRole("menuitem", { name: "Delete", exact: true }).click();
  await until(async () => !(await row(ads)), "the delete goes through");
  await page.goto(`${APP}/tasks/trash`);
  await page.getByText("Launch ads").waitFor();
  await shot(page, "11-trash");
  await page.getByRole("button", { name: /^Restore .*Launch ads/ }).click();
  await page.getByText("The trash is empty").waitFor();
  assert.ok(await row(ads));

  // Max's Inbox.
  await his.goto(`${APP}/inbox`);
  await his.getByRole("list", { name: "Notifications" }).getByRole("listitem").first().waitFor();
  await his.getByRole("link", { name: /Inbox/ }).getByLabel(/unread/).waitFor();
  await shot(his, "12-inbox");
  await button(his, "Snooze").first().click();
  await his.getByRole("menuitem", { name: "Tomorrow morning" }).click();
  await his.getByText("Snoozed: tomorrow morning").waitFor();
  await his.getByRole("button", { name: "Snoozed", exact: true }).click();
  await button(his, "Bring back now").click();
  await his.getByText("Nothing snoozed").waitFor();
  await his.getByRole("button", { name: "All", exact: true }).click();
  await button(his, "Mark all as read").click();
  await until(async () => (await his.getByRole("link", { name: /Inbox/ }).getByLabel(/unread/).count()) === 0, "nothing is unread");
  await button(his, "Notifications").click();
  await his.getByRole("dialog", { name: "Task notifications" }).getByText("Remind you of a due date").first().waitFor();
  await shot(his, "13-notifications");
  assert.deepEqual(good(await api(ana, "GET", "notices?kind=eq.comment&select=count")).length, 1, "Ana hears about his answer");

  // A phone.
  const phone = await open(max, { width: 360, height: 780 });
  for (const [path, name] of [["inbox", "14-phone-inbox"], [`tasks/${main}`, "15-phone-task"], ["tasks/trash", "16-phone-trash"], [`projects/${pid}?new=task&title=Hi`, "17-phone-new"]]) {
    await phone.goto(`${APP}/${path}`);
    await phone.waitForTimeout(1100);
    await fits(phone, name);
    await shot(phone, name);
  }
} catch (e) {
  failed = e;
  await Promise.all([page?.screenshot({ path: `${out}/t-failed.png` }), his?.screenshot({ path: `${out}/t-failed-his.png` })]);
}
await browser.close();
if (errors.length) console.log("Errors on the page:\n" + [...new Set(errors)].join("\n"));
if (failed) throw failed;
assert.deepEqual(errors, []);
console.log("Tasks work");
