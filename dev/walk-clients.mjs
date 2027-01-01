// Walks a project's client side in a real browser: the client page, requests from it and each answer, guests, comments for the client,
// tasks that come with a service, and a phone.
// Run with: node --env-file=.env.local dev/walk-clients.mjs <folder for screenshots>
import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import { createRequire } from "node:module";
import { ana, api, APP, connect, person, rpc, today, ws } from "../tests/live/kit.mjs";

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
  await connect({});
  const client = good(await api(ana, "POST", "companies?select=id", { workspace_id: ws, name: "Northwind" }))[0].id;
  const person_ = good(await api(ana, "POST", "contacts?select=id", { workspace_id: ws, company_id: client, name: "Rosa Diaz", email: "rosa@client.test" }))[0].id;
  const pid = good(await rpc(ana, "project_create", { p_ws: ws, p_name: "Website", p_company: client }));
  const add = async (title, more = {}) => good(await api(ana, "POST", "tasks?select=id", { workspace_id: ws, project_id: pid, title, ...more }))[0].id;
  const home = await add("Home page", { due_at: day(3) });
  await add("Secret margin talk");
  page = await open(ana);
  const p = page;
  let link = "";

  parts.settings = async () => {
    await p.goto(`${APP}/projects/${pid}`);
    await p.getByText("Home page").first().waitFor();
    assert.equal(await tab(p, "Requests").count(), 0, "a new project has no Requests tab");
    await more(p, "Project settings");
    await p.getByRole("switch", { name: "Requests", exact: true }).click();
    await p.getByRole("switch", { name: "Client page", exact: true }).click();
    await button(p, "Copy link").waitFor();
    await p.getByRole("switch", { name: "Comments from the client" }).click();
    await p.getByRole("switch", { name: "Requests by email" }).click();
    await p.getByText("@requests.test").waitFor();
    await p.getByLabel("Guest's email").fill("guest@client.test");
    await button(p, "Invite").click();
    await p.getByText("guest@client.test").waitFor();
    await p.getByRole("switch", { name: "Client page", exact: true }).scrollIntoViewIfNeeded();
    await shot(p, "1-settings");
    link = `/c/${good(await api(ana, "GET", `project_shares?project_id=eq.${pid}&select=token`))[0].token}`;
    await p.keyboard.press("Escape");
    await tab(p, "Requests").click();
    await p.getByText("No requests yet").waitFor();
    await shot(p, "2-empty");
  };
  parts.share = async () => {
    await p.goto(`${APP}/tasks/${home}`);
    await p.getByRole("switch", { name: "Visible to client" }).first().click();
    const box = p.locator('.ProseMirror').last();
    await p.waitForTimeout(500);
    await box.click();
    await p.keyboard.type("Draft is ready for you");
    await p.getByRole("switch", { name: "Visible to client" }).last().click();
    await button(p, "Comment").click();
    await p.waitForTimeout(500);
    await shot(p, "3-task");
    assert.equal(good(await api(ana, "GET", `task_comments?task_id=eq.${home}&select=shared`))[0].shared, true);
  };
  parts.client = async () => {
    const c = await (await browser.newContext({ viewport: { width: 1100, height: 900 } })).newPage();
    c.setDefaultTimeout(8_000);
    c.setDefaultNavigationTimeout(40_000);
    c.on("pageerror", (e) => errors.push(e.message));
    await c.goto(`${APP}${link}`);
    await c.getByText("Home page").waitFor();
    assert.equal(await c.getByText("Secret margin talk").count(), 0, "what isn't shared stays hidden");
    await c.getByText("Home page").click();
    await c.getByText("Draft is ready for you").waitFor();
    await c.getByLabel("Your name").fill("Rosa Diaz");
    await c.getByLabel("Comment", { exact: true }).fill("Love it. Can the photo be larger?");
    await button(c, "Send").click();
    await c.locator("p", { hasText: "Love it." }).waitFor();
    for (const title of ["Add a careers page", "Online shop", "Change the hosting", "Larger photo"]) {
      await button(c, "New request").click();
      await c.getByLabel("What do you need?").fill(title);
      await c.getByLabel("Details").fill("As we talked about on Monday.");
      if (title === "Add a careers page") {
        await c.getByLabel("Files").setInputFiles({ name: "brief.pdf", mimeType: "application/pdf", buffer: Buffer.from("%PDF-1.4 brief") });
        await c.getByText("brief.pdf").waitFor();
      }
      await c.getByLabel("Your email").fill("rosa@client.test");
      if (title === "Add a careers page") await shot(c, "4-ask");
      await button(c, "Send request").click();
      await c.getByText(title).first().waitFor();
      await c.getByRole("dialog").waitFor({ state: "detached" });
    }
    await shot(c, "5-client");
  };
  const one = async (title) => { await p.goto(`${APP}/projects/${pid}/requests`); await p.getByText(title).first().click(); await button(p, "Accept").waitFor(); };
  parts.answers = async () => {
    await p.goto(`${APP}/projects/${pid}/requests`);
    await p.getByText("Online shop").waitFor();
    await shot(p, "6-requests");
    await one("Add a careers page");
    await shot(p, "7-request");
    await button(p, "Accept").click();
    await shot(p, "8-accept");
    await button(p, "Add task").click();
    await button(p, "Accept").waitFor({ state: "detached" });
    await one("Change the hosting");
    await button(p, "Decline").click();
    await p.getByLabel("Reason").fill("We don't host sites.");
    await button(p, "Decline").last().click();
    await p.getByLabel("Reason").waitFor({ state: "detached" });
    await one("Larger photo");
    await button(p, "More answers").click();
    await p.getByRole("menuitem", { name: "Same as a task" }).click();
    await p.getByPlaceholder("Title or number").fill("Home");
    await p.getByRole("option", { name: /Home page/ }).or(p.getByRole("button", { name: /Home page/ })).last().click();
    await button(p, "Reopen").waitFor();
    await one("Online shop");
    await button(p, "Send quote").click();
    await p.getByLabel("Price").first().fill("1200");
    await shot(p, "9-quote");
    await p.getByRole("dialog").last().getByRole("button", { name: /Send|Create/ }).last().click();
    await p.waitForTimeout(1500);
    await shot(p, "10-quoted");
    const states = Object.fromEntries(good(await api(ana, "GET", `requests?project_id=eq.${pid}&select=title,state`)).map((r) => [r.title, r.state]));
    assert.deepEqual(states, { "Add a careers page": "accepted", "Online shop": "quoted", "Change the hosting": "declined", "Larger photo": "duplicate" });
    await p.goto(`${APP}/projects/${pid}/requests`);
    await p.getByRole("radio", { name: /Answered/ }).click();
    await shot(p, "11-answered");
  };
  parts.after = async () => {
    const c = await (await browser.newContext({ viewport: { width: 1100, height: 900 } })).newPage();
    await c.goto(`${APP}${link}`);
    await c.getByText("We don't host sites.").waitFor();
    await shot(c, "12-client-after");
    await p.goto(`${APP}/tasks/${home}`);
    await p.getByText("Can the photo be larger?").waitFor();
    await shot(p, "13-client-comment");
    await p.goto(`${APP}/inbox`);
    await p.getByText(/new request from/i).first().waitFor();
    await shot(p, "14-inbox");
    await p.goto(`${APP}/clients/${client}`);
    await p.waitForTimeout(1500);
    await tab(p, "Projects").click();
    await p.getByRole("region", { name: "Requests" }).waitFor();
    await shot(p, "15-client");
  };
  parts.guest = async () => {
    const max = await person("guesty");
    const key = good(await rpc(ana, "guest_invite", { p_project: pid, p_email: max.email, p_role: "commenter" }));
    const c = await (await browser.newContext({ viewport: { width: 1100, height: 900 } })).newPage();
    c.setDefaultTimeout(8_000);
    c.setDefaultNavigationTimeout(40_000);
    c.on("pageerror", (e) => errors.push(e.message));
    await c.goto(`${APP}/guest/${key}`);
    await button(c, "I have an account").click();
    await c.waitForURL(/login/);
    if (!(await c.getByRole("button", { name: /^Sign in$|^Log in$/ }).count())) await c.getByRole("link", { name: /sign in|log in/i }).or(c.getByRole("button", { name: /sign in|log in/i })).first().click();
    await c.getByLabel("Email", { exact: true }).fill(max.email);
    await c.getByLabel("Password").fill("long-enough-password");
    await c.keyboard.press("Enter");
    await button(c, "Accept invitation").click();
    await c.getByText("Home page").waitFor();
    await shot(c, "16-guest");
    await c.goto(`${APP}/`);
    await c.waitForURL(/\/shared/);
    await c.getByText("Home page").waitFor();
    await c.goto(`${APP}/projects/${pid}`);
    await c.waitForURL(/\/shared/);
  };
  parts.service = async () => {
    await p.goto(`${APP}/settings/services`);
    await p.getByRole("button", { name: /(New|Add) service/ }).first().click();
    const box = p.getByRole("dialog").last();
    await box.getByLabel("Name").first().fill("SEO retainer");
    await box.getByLabel(/price/i).first().fill("500");
    await box.getByRole("button", { name: "Add task" }).click();
    const inner = p.getByRole("dialog").last();
    await inner.getByLabel("Title").first().fill("Monthly report");
    await pick(p, "Comes", "Every month");
    await shot(p, "17-service-task");
    await inner.getByRole("button", { name: "Add", exact: true }).last().click();
    await shot(p, "18-service");
    await p.getByRole("dialog").last().getByRole("button", { name: /^(Save|Add|Add service|Create)$/ }).last().click();
    await p.getByRole("dialog").waitFor({ state: "detached" });
    const s = good(await api(ana, "GET", "services?name=eq.SEO retainer&select=id,tasks"))[0];
    assert.equal(s.tasks[0].repeat.every, "month");
    const q = good(await api(ana, "POST", "quotes?select=id", { workspace_id: ws, company_id: client, contact_id: person_, title: "Growth" }))[0].id;
    await p.goto(`${APP}/quotes/${q}`);
    await pick(p, "Project", "New project");
    await p.waitForTimeout(1500);
    await shot(p, "19-quote");
    assert.equal(good(await api(ana, "GET", `quotes?id=eq.${q}&select=project_to`))[0].project_to, "new");
  };
  parts.phone = async () => {
    const f = await open(ana, { width: 390, height: 844 });
    for (const [path, name] of [[`/projects/${pid}/requests`, "requests"], [link, "client"], [`/tasks/${home}`, "task"]]) { await f.goto(`${APP}${path}`); await f.waitForTimeout(1500); await fits(f, name); await shot(f, `20-phone-${name}`); }
  };
  for (const [name, run] of Object.entries(parts)) {
    try { await run(); console.log(`ok   ${name}`); }
    catch (e) { failed ??= e; console.log(`FAIL ${name}: ${e.message.split("\n").slice(0, 6).join(" | ")}`); await page.screenshot({ path: `${out}/p-fail-${name}.png` }); await page.goto(`${APP}/projects/${pid}`).catch(() => {}); }
  }
} finally { await browser.close(); }
if (errors.length) console.log("page errors:", [...new Set(errors)].slice(0, 10));
if (failed) process.exit(1);
assert.deepEqual(errors, []);
console.log("Client walk done");
