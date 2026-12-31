// Walks the ways to look at work in a real browser: the grouped list, a board with rows, the calendar, the timeline and its links,
// saved views and who sees them, favorites, search, the single keys, notes, all tasks, and a phone.
// Run with: node --env-file=.env.local dev/walk-views.mjs <folder for screenshots>
import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import { createRequire } from "node:module";
import { ana, api, APP, client, person, rpc, today, ws } from "../tests/live/kit.mjs";

const { chromium } = createRequire(import.meta.url)("playwright");
const out = process.argv[2] ?? "walk";
mkdirSync(out, { recursive: true });
const browser = await chromium.launch();
const errors = [];
const open = async (who, size = { width: 1440, height: 900 }) => {
  const p = await (await browser.newContext({ viewport: size, permissions: ["clipboard-read", "clipboard-write"] })).newPage();
  p.setDefaultTimeout(6_000);
  p.on("pageerror", (e) => errors.push(e.message));
  p.on("console", (m) => m.type() === "error" && !/favicon/.test(m.location().url) && errors.push(`${m.text()} ${m.location().url}`));
  await p.goto(`${APP}/login`);
  await p.getByLabel("Email", { exact: true }).fill(who.email);
  await p.getByLabel("Password").fill("long-enough-password");
  await p.keyboard.press("Enter");
  await p.getByRole("link", { name: "My tasks" }).or(p.getByRole("button", { name: /menu/i })).first().waitFor();
  return p;
};
const shot = async (p, name) => { await p.waitForTimeout(400); await p.screenshot({ path: `${out}/v-${name}.png` }); };
const fits = async (p, what) => assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), `${what} is wider than the screen`);
const button = (p, name) => p.getByRole("button", { name, exact: true });
const good = (r) => (assert.ok(r.ok, JSON.stringify(r.data)), r.data);
const until = async (check, what) => { for (let i = 0; i < 60; i++) { const x = await check(); if (x) return x; await new Promise((r) => setTimeout(r, 100)); } assert.fail(`never happened: ${what}`); };
const day = (n) => new Date(Date.parse(`${today()}T12:00:00Z`) + n * 864e5).toISOString().slice(0, 10);
const row = async (id) => good(await api(ana, "GET", `tasks?id=eq.${id}&select=*`))[0];
const layout = async (p, name) => { await button(p, "Display").click(); await p.getByRole("button", { name, exact: true }).last().click(); await p.keyboard.press("Escape"); };
const drag = async (p, from, dx, dy) => { const b = await from.boundingBox(); const [x, y] = [b.x + b.width / 2, b.y + b.height / 2]; await p.mouse.move(x, y); await p.mouse.down(); await p.mouse.move(x + dx / 2, y + dy / 2, { steps: 4 }); await p.mouse.move(x + dx, y + dy, { steps: 4 }); await p.waitForTimeout(80); await p.mouse.up(); };
const dragTo = async (p, from, to) => { const [a, b] = [await from.boundingBox(), await to.boundingBox()]; await drag(p, from, b.x + b.width / 2 - a.x - a.width / 2, b.y + Math.min(b.height / 2, 60) - a.y - a.height / 2); };
const parts = {};
let failed = null;
let page, his;
try {
  const max = await person("max");
  good(await rpc(max, "invite_accept", { p_token: good(await rpc(ana, "invite_create", { p_ws: ws, p_email: max.email, p_role: "member" })) }));
  const pid = good(await rpc(ana, "project_create", { p_ws: ws, p_name: "Website" }));
  const other = good(await rpc(ana, "project_create", { p_ws: ws, p_name: "Launch ads" }));
  const states = good(await api(ana, "GET", `project_states?project_id=eq.${pid}&select=id,name,kind&order=position`));
  const c = await client();
  const add = async (title, more = {}) => good(await api(ana, "POST", "tasks?select=id", { workspace_id: ws, project_id: pid, title, ...more }))[0].id;
  const home = await add("Home page", { start_on: day(0), due_at: day(3), priority: "high" });
  const copy = await add("Write the copy", { start_on: day(1), due_at: day(4), state_id: states.at(1).id });
  const photos = await add("Pick photos", { state_id: states.at(1).id, priority: "low" });
  const ads = await add("Plan the ads", { project_id: other, due_at: day(2) });
  await add("Launch day", { due_at: day(1) });
  [page, his] = await Promise.all([open(ana), open(max)]);
  const p = page;

  parts.board = async () => {
    await p.goto(`${APP}/projects/${pid}`);
    await p.getByRole("region", { name: states[0].name, exact: true }).waitFor();
    await shot(p, "1-board");
    // Rows across the board.
    await button(p, "Display").click();
    await shot(p, "2-display");
    await p.getByLabel("Rows by").selectOption({ label: "Priority" }).catch(async () => { await p.getByLabel("Rows by").click(); await p.getByRole("option", { name: "Priority" }).click(); });
    await p.keyboard.press("Escape");
    await p.getByText("Low", { exact: true }).first().waitFor();
    await shot(p, "3-rows");
    await fits(p, "The board with rows");
  };
  parts.list = async () => {
    await p.goto(`${APP}/projects/${pid}`);
    await layout(p, "List");
    await button(p, "Display").click();
    await p.getByLabel("Group by").selectOption({ label: "Status" }).catch(async () => { await p.getByLabel("Group by").click(); await p.getByRole("option", { name: "Status" }).click(); });
    await p.keyboard.press("Escape");
    await p.getByRole("region", { name: new RegExp(states[1].name) }).first().waitFor();
    await shot(p, "4-grouped-list");
  };
  parts.calendar = async () => {
    await p.goto(`${APP}/projects/${pid}`);
    await layout(p, "Calendar");
    await p.getByText("Launch day").first().waitFor();
    await shot(p, "5-calendar");
    await fits(p, "The calendar");
  };
  parts.timeline = async () => {
    await p.goto(`${APP}/projects/${pid}`);
    await layout(p, "Timeline");
    const bar = p.locator(`[data-bar="${home}"]`);
    await bar.waitFor();
    await shot(p, "6-timeline");
    const w = (await bar.boundingBox()).width / 4;
    await drag(p, bar, w * 2, 0);
    await until(async () => (await row(home)).start_on === day(2), "the bar moved two days");
    assert.equal((await row(home)).due_at.slice(0, 10), day(5));
    // Drawing dates for a task with none.
    const none = p.locator(`[data-empty="${photos}"]`);
    const b = await none.boundingBox();
    const x = (await bar.boundingBox()).x;
    await p.mouse.move(x + w / 2, b.y + b.height / 2); await p.mouse.down(); await p.mouse.move(x + w * 2.5, b.y + b.height / 2, { steps: 6 }); await p.mouse.up();
    await until(async () => (await row(photos)).start_on === day(2) && (await row(photos)).due_at?.slice(0, 10) === day(4), "dates drawn");
    // A link from one bar to another.
    await bar.hover();
    const end = p.locator(`[data-bar="${home}"]`).locator("xpath=..").locator("[data-link=end]").or(bar.locator("[data-link=end]")).first();
    await dragTo(p, end, p.locator(`[data-bar="${copy}"]`));
    await until(async () => good(await rpc(ana, "task_ties", { p_ws: ws, p_project: pid })).some((t) => t.a === home && t.b === copy && t.kind === "blocks"), "a link between the bars");
    await shot(p, "7-timeline-link");
    // The keyboard moves a bar too.
    await bar.focus();
    await p.keyboard.press("ArrowRight");
    await until(async () => (await row(home)).start_on === day(3), "an arrow key moved the bar");
    await fits(p, "The timeline");
  };
  parts.views = async () => {
    await p.goto(`${APP}/projects/${pid}`);
    await layout(p, "Timeline");
    await button(p, "Save as view").click();
    await p.getByLabel("View name").fill("My plan");
    await shot(p, "8-save-view");
    await p.keyboard.press("Enter");
    await until(async () => good(await api(ana, "GET", `views?workspace_id=eq.${ws}&name=eq.My%20plan&select=id,private`)).length, "a saved view");
    const v = good(await api(ana, "GET", `views?workspace_id=eq.${ws}&name=eq.My%20plan&select=id`))[0].id;
    await button(p, "View options").click();
    await p.getByRole("menuitem", { name: "Who can see it" }).click();
    await p.getByRole("dialog").getByText("Only me", { exact: true }).click();
    await shot(p, "9-who-sees");
    await p.getByRole("dialog").getByRole("button", { name: "Save", exact: true }).click();
    await until(async () => !good(await api(max, "GET", `views?id=eq.${v}&select=id`)).length, "Max no longer sees the view");
    await button(p, "View options").click();
    await p.getByRole("menuitem", { name: /favorites/i }).click();
    const fav = p.getByRole("group", { name: "Favorites" });
    await fav.getByText("My plan").waitFor();
    await button(p, "More actions").click();
    await p.getByRole("menuitem", { name: /favorites/i }).click();
    await fav.getByText("Website").waitFor();
    await fav.locator("[aria-current=page]", { hasText: "My plan" }).waitFor();
    await shot(p, "10-favorites");
    await p.goto(APP);
    await fav.getByText("My plan").click();
    await p.locator("[data-bar]").first().waitFor();
    // A copy of a private view is private too.
    await button(p, "View options").click();
    await p.getByRole("menuitem", { name: "Duplicate" }).click();
    const copied = await until(async () => good(await api(ana, "GET", `views?workspace_id=eq.${ws}&name=eq.Copy%20of%20My%20plan&select=id,private`))[0], "a copy");
    assert.equal(copied.private, true);
    // Max opens its address and gets the project as usual.
    await his.goto(`${APP}/projects/${pid}?view=${v}`);
    await his.getByText("Home page").first().waitFor();
    assert.equal(await his.getByText("My plan").count(), 0);
    assert.equal(await his.getByRole("group", { name: "Favorites" }).count(), 0);
  };
  parts.typed = async () => {
    await p.goto(`${APP}/projects/${pid}`);
    await button(p, "Filter").click();
    await p.getByRole("menuitem", { name: "Advanced filter" }).click();
    const box = p.getByRole("dialog", { name: "Advanced filter" });
    await box.getByRole("radio", { name: "Typed" }).click();
    const words = box.getByRole("combobox", { name: "Typed filter" });
    await words.click();
    await p.keyboard.type("prio");
    await box.getByRole("option", { name: "Priority" }).waitFor();
    await p.keyboard.press("Tab");
    await p.keyboard.type("is");
    await box.getByRole("option", { name: "is not", exact: true }).waitFor();
    await shot(p, "11a-typed");
    await p.keyboard.type(" High or Task contains zzz");
    await p.getByText("Advanced filter").first().waitFor();
    await box.getByText("There's no field").waitFor({ state: "detached" });
    await until(() => decodeURIComponent(p.url()).includes("f="), "the filter in the address");
    await shot(p, "11b-typed");
    await box.getByRole("radio", { name: "Rules" }).click();
    await box.getByLabel("Join rules with").waitFor();
    await box.getByRole("radio", { name: "Typed" }).click();
    assert.match(await words.inputValue(), /^Priority is High or \S+ contains zzz$/);
    await words.fill("Colour is red");
    await box.getByText("There's no field called “Colour”").waitFor();
    await words.fill("");
    await p.waitForTimeout(400);
    assert.ok(await words.isVisible(), "an emptied filter stays open");
    await box.getByRole("radio", { name: "Rules" }).click();
    await p.keyboard.press("Escape");
  };
  parts.search = async () => {
    await p.goto(APP);
    await p.getByRole("link", { name: "My tasks" }).waitFor();
    await p.keyboard.press("Control+k");
    const box = p.getByRole("dialog", { name: "Search" });
    await box.getByRole("combobox").waitFor();
    await shot(p, "11-search");
    await p.keyboard.type("home page");
    await box.getByRole("option", { name: /Home page/ }).first().waitFor();
    await shot(p, "12-search-found");
    await p.keyboard.press("Enter");
    const task = p.locator(`[data-task="${home}"]`);
    await task.getByRole("button", { name: /^Status/ }).or(task.getByText("Assignees")).first().waitFor();
    assert.match(p.url(), new RegExp(home));
    // Keys on the open task.
    await p.keyboard.press("s");
    await p.locator("[data-floating]").first().waitFor();
    await shot(p, "13-key-status");
    await p.keyboard.press("Escape");
    await p.keyboard.press("d");
    await until(() => p.evaluate(() => document.activeElement?.tagName === "INPUT"), "D opens the due date");
    await p.keyboard.press("Escape");
    await p.waitForTimeout(500);
    assert.ok(await task.isVisible(), "Escape closed the choices only");
    await p.keyboard.press("i");
    await until(async () => (await row(home)).assignees.includes(ana.id), "I assigned me");
    await p.keyboard.press("c");
    await until(() => p.evaluate(() => document.activeElement?.isContentEditable), "C goes to the comment");
    await p.keyboard.type("g c is only text here");
    await p.waitForTimeout(300);
    assert.match(p.url(), new RegExp(home));
    await p.keyboard.press("Control+k");
    await p.keyboard.press("Escape");
  };
  parts.keys = async () => {
    await p.goto(APP);
    await p.getByRole("link", { name: "My tasks" }).waitFor();
    await p.waitForTimeout(300);
    await p.keyboard.press("g"); await p.keyboard.press("c");
    await p.waitForURL(/\/clients$/);
    await p.keyboard.press("n"); await p.keyboard.press("p");
    await p.getByRole("dialog", { name: "New project" }).waitFor();
    await p.keyboard.press("Escape");
    await p.getByRole("dialog").waitFor({ state: "detached" });
    await p.keyboard.press("?");
    await p.getByRole("dialog", { name: "Keyboard shortcuts" }).waitFor();
    await shot(p, "14-keys");
    await p.getByRole("switch", { name: "Single keys" }).click();
    await p.keyboard.press("Escape");
    await p.getByRole("dialog").waitFor({ state: "detached" });
    const at = p.url();
    await p.keyboard.press("g"); await p.keyboard.press("h");
    await p.waitForTimeout(400);
    assert.equal(p.url(), at, "keys that are off do nothing");
    await p.evaluate(() => localStorage.removeItem("flexmatica:keys-off"));
    // A person in search opens beside the list.
    const who = good(await api(ana, "POST", "contacts?select=id", { workspace_id: ws, company_id: c.id ?? c, name: "Zelda Quill", email: `zelda-${Date.now()}@example.com` }))[0].id;
    await p.keyboard.press("Control+k");
    await p.keyboard.type("zelda");
    await p.getByRole("option", { name: /Zelda Quill/ }).click();
    await p.waitForURL(new RegExp(`/people\\?open=${who}`));
    await p.getByRole("complementary").or(p.getByRole("dialog")).filter({ hasText: "Zelda Quill" }).first().waitFor();
    await shot(p, "15-person");
  };
  parts.notes = async () => {
    await p.goto(APP);
    await p.getByRole("link", { name: "My tasks" }).waitFor();
    await button(p, "Notes").click();
    const box = p.getByRole("dialog", { name: "Notes" }).or(p.getByRole("complementary", { name: "Notes" })).first();
    await box.getByText("No notes yet").waitFor();
    await button(box, "New note").click();
    await box.getByRole("textbox", { name: "Note" }).click();
    await p.keyboard.type("Call the printer about **paper**.");
    await until(async () => /printer/.test(good(await api(ana, "GET", "stickies?select=body"))[0]?.body ?? ""), "the note saved");
    await button(box, "New note").click();
    await box.getByRole("button", { name: /Edit note: Call the printer/ }).waitFor();
    await box.getByRole("textbox", { name: "Note" }).click();
    await p.keyboard.type("Second thing");
    await box.getByRole("button", { name: "Color" }).first().click();
    await box.getByRole("button", { name: "blue", exact: true }).click();
    await until(async () => good(await api(ana, "GET", "stickies?select=color&order=position"))[0].color === "sky", "the color saved");
    await shot(p, "16-notes");
    await box.getByRole("button", { name: "Move note" }).first().focus();
    await p.keyboard.press("Space"); await p.keyboard.press("ArrowDown"); await p.keyboard.press("Space");
    await until(async () => /printer/.test(good(await api(ana, "GET", "stickies?select=body&order=position"))[0].body), "the notes changed places");
    assert.equal(good(await api(max, "GET", "stickies?select=id")).length, 0);
  };
  parts.all = async () => {
    await p.goto(`${APP}/tasks/all`);
    await p.getByText("Plan the ads").first().waitFor();
    await p.getByText("Home page").first().waitFor();
    await shot(p, "17-all-tasks");
    await fits(p, "All tasks");
    await layout(p, "Board");
    await p.getByRole("region").first().waitFor();
    await shot(p, "18-all-board");
    await layout(p, "Timeline");
    await p.locator(`[data-bar="${ads}"]`).waitFor();
    await shot(p, "19-all-timeline");
  };
  parts.phone = async () => {
    const small = await open(ana, { width: 390, height: 844 });
    await small.goto(`${APP}/projects/${pid}`);
    await small.getByText("Home page").first().waitFor();
    await shot(small, "20-phone-board");
    await fits(small, "The board on a phone");
    for (const l of ["Calendar", "List", "Timeline"]) { await layout(small, l); await shot(small, `21-phone-${l.toLowerCase()}`); await fits(small, `${l} on a phone`); }
    await button(small, "Search").click();
    await small.getByRole("combobox", { name: "Search" }).fill("ads");
    await small.getByRole("option", { name: /Plan the ads/ }).waitFor();
    await shot(small, "22-phone-search");
    await small.getByRole("option", { name: /Plan the ads/ }).click();
    await small.locator(`[data-task="${ads}"]`).waitFor();
  };
  // A view saved before this looks as it did: its own order, and cards with everything on them.
  parts.old = async () => {
    const own = good(await rpc(ana, "project_create", { p_ws: ws, p_name: "Older" }));
    const [first, second] = [await add("First made", { project_id: own, priority: "high" }), await add("Second made", { project_id: own })];
    good(await api(ana, "PATCH", `tasks?id=eq.${first}`, { board_position: 9000 }));
    good(await api(ana, "PATCH", `tasks?id=eq.${second}`, { board_position: 1 }));
    const make = async (name, config) => good(await api(ana, "POST", "views?select=id", { workspace_id: ws, object: "task", project_id: own, name, config: { filters: [], sort: null, ...config } }))[0].id;
    const order = async (id) => { await p.goto(`${APP}/projects/${own}?view=${id}`); await p.getByText("First made").first().waitFor(); return p.locator("main").getByText(/ made$/).allInnerTexts(); };
    const [was, is] = [await order(await make("Old", { layout: "list", hidden: [] })), await order(await make("New", { layout: "list", hidden: [], v: 2 }))];
    assert.deepEqual(is.map((x) => x.split(" ")[0]), ["Second", "First"], "a new list keeps the dragged order");
    assert.notDeepEqual(was, is, "an old list keeps its own order");
    await order(await make("Old board", { layout: "kanban", hidden: ["priority"] }));
    await p.locator("main").getByText("High", { exact: true }).first().waitFor();
    await order(await make("New board", { layout: "kanban", hidden: ["priority"], v: 2 }));
    assert.equal(await p.locator("main").getByText("High", { exact: true }).count(), 0);
  };
  // 1,000 tasks in each layout: how long until they show, and how long a frame takes while one is dragged.
  parts.speed = async () => {
    const big = good(await rpc(ana, "project_create", { p_ws: ws, p_name: "Big one" }));
    const cols = good(await api(ana, "GET", `project_states?project_id=eq.${big}&select=id&order=position`));
    for (let k = 0; k < 5; k++) good(await api(ana, "POST", "tasks", Array.from({ length: 200 }, (_, i) => ({ workspace_id: ws, project_id: big, title: `Task ${k * 200 + i + 1}`, state_id: cols[i % 4].id, assignees: [ana.id], priority: ["low", "high", "none"][i % 3], start_on: day((i % 5) - 9), due_at: day((i % 20) - 4) }))));
    const measure = async (name, first, at) => {
      const from = Date.now();
      await p.goto(`${APP}/${at}`);
      await first().waitFor();
      const opened = Date.now() - from;
      await p.waitForTimeout(600);
      const b = await first().boundingBox();
      await p.evaluate(() => { window.gaps = []; let last = performance.now(); const f = (n) => { window.gaps.push(n - last); last = n; requestAnimationFrame(f); }; requestAnimationFrame(f); });
      await p.mouse.move(b.x + 20, b.y + 8);
      await p.mouse.down();
      for (let i = 1; i <= 40; i++) { await p.mouse.move(b.x + 20 + i * 5, b.y + 8 + i * 3); await p.waitForTimeout(16); }
      await p.keyboard.press("Escape");
      await p.mouse.up();
      const gaps = (await p.evaluate(() => window.gaps)).sort((x, y) => x - y);
      const at95 = gaps[Math.floor(gaps.length * 0.95)];
      console.log(`  ${name}: opened in ${opened} ms; a frame while dragging took ${Math.round(gaps[Math.floor(gaps.length / 2)])} ms (median), ${Math.round(at95)} ms (95%), ${Math.round(gaps.at(-1))} ms (longest)`);
      assert.ok(at95 < 50, `${name} is slow to drag`);
    };
    const view = async (name, config) => good(await api(ana, "POST", "views?select=id", { workspace_id: ws, object: "task", project_id: big, name, config }))[0].id;
    const [rows, list, cal, time] = [await view("Rows", { layout: "kanban", rows: "priority" }), await view("List", { layout: "list", sections: "status" }), await view("Calendar", { layout: "calendar" }), await view("Timeline", { layout: "timeline" })];
    const task = () => p.locator("main").getByText(/Task \d+$/).first();
    await measure("Board with rows", task, `projects/${big}?view=${rows}`);
    await measure("Grouped list", task, `projects/${big}?view=${list}`);
    await measure("Calendar", task, `projects/${big}?view=${cal}`);
    await measure("Timeline", () => p.locator("[data-bar]").first(), `projects/${big}?view=${time}`);
    await measure("All tasks", task, "tasks/all");
  };
  const only = process.env.PARTS?.split(",");
  for (const [name, run] of Object.entries(parts)) {
    if (only && !only.includes(name)) continue;
    try { await run(); console.log(`ok ${name}`); } catch (e) { failed ??= e; console.log(`FAILED ${name}: ${e.message.split("\n").slice(0, 6).join(" | ")}`); await page.screenshot({ path: `${out}/v-failed-${name}.png` }).catch(() => {}); }
  }
} catch (e) { failed = e; console.log(e); }
await browser.close();
assert.deepEqual(errors, []);
if (failed) process.exit(1);
console.log("Views: all good");
