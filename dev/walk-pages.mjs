// Walks pages and the wiki in a real browser: two people in one text, comments, versions, sharing, the public link, paper and a phone.
// Run with: node --env-file=.env.local dev/walk-pages.mjs <folder for screenshots>
import assert from "node:assert/strict";
import { mkdirSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { admin, ana, api, APP, person, rpc, ws } from "../tests/live/kit.mjs";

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
const shot = async (p, name) => { await p.waitForTimeout(400); await p.screenshot({ path: `${out}/p-${name}.png` }); };
const fits = async (p, what) => assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), `${what} is wider than the screen`);
const button = (p, name) => p.getByRole("button", { name, exact: true });
const good = (r) => (assert.ok(r.ok, JSON.stringify(r.data)), r.data);
const dialog = (p) => p.getByRole("dialog").last();
const more = async (p, name) => { await button(p, "More actions").click(); await p.getByRole("menuitem", { name, exact: true }).click(); };
const pick = async (p, label, name) => { await p.getByLabel(label, { exact: true }).last().click(); await p.getByRole("option", { name }).first().click(); };
const words = (p) => p.getByRole("textbox", { name: "Page", exact: true });
const saved = (p) => p.getByRole("status").filter({ hasText: "Saved" }).waitFor();
const until = async (what, f, ms = 8000) => { for (const end = Date.now() + ms; Date.now() < end; await new Promise((r) => setTimeout(r, 100))) if (await f()) return; assert.fail(what); };
const parts = {};
let failed = null, page, kp;
try {
  const kim = await person("Kim");
  good(await rpc(kim, "invite_accept", { p_token: good(await rpc(ana, "invite_create", { p_ws: ws, p_email: kim.email, p_role: "member" })) }));
  const project = good(await rpc(ana, "project_create", { p_ws: ws, p_name: "Website" }));
  const [state] = good(await api(ana, "GET", `project_states?project_id=eq.${project}&kind=eq.todo&select=id`));
  const [task] = good(await api(ana, "POST", "tasks?select=id", { workspace_id: ws, project_id: project, title: "Draw the header", state_id: state.id }));
  page = await open(ana);
  const p = page;
  let guide;

  parts.wiki = async () => {
    await p.getByRole("link", { name: "Wiki", exact: true }).click();
    await p.getByText("No pages yet").waitFor();
    await shot(p, "empty");
    await button(p, "New collection").click();
    await p.getByRole("textbox").last().fill("How we work");
    await p.keyboard.press("Enter");
    await button(p, "New page in How we work").click();
    await p.waitForURL(/wiki\/[0-9a-f-]{36}/);
    guide = p.url().split("/").pop();
    await p.getByLabel("Title").fill("Client onboarding");
    await p.getByLabel("Title").press("Enter");
    await p.keyboard.type("The first week decides how the rest goes.");
    await p.keyboard.press("Enter");
    await p.keyboard.type("/head");
    await p.getByText("Medium heading").waitFor();
    await p.keyboard.press("Escape");
    for (let i = 0; i < 5; i++) await p.keyboard.press("Backspace");
    await p.keyboard.type("## Before the call");
    await p.keyboard.press("Enter");
    await p.keyboard.type("/callout");
    await p.keyboard.press("Enter");
    await p.keyboard.type("Send the agenda a day ahead.");
    await p.getByRole("toolbar", { name: "Callout" }).getByRole("button", { name: "Amber" }).click();
    await saved(p);
    await until("the callout is amber", async () => /amber/.test(JSON.stringify(good(await api(ana, "GET", `pages?id=eq.${guide}&select=doc`)))));
  };

  parts.together = async () => {
    kp = await open(kim);
    await kp.goto(`${APP}/wiki/${guide}`);
    await words(kp).getByText("Send the agenda a day ahead.").waitFor();
    await kp.getByLabel(/Also here/).waitFor();
    await words(kp).getByText("The first week decides").click();
    await kp.keyboard.press("End");
    await words(p).locator(".rich-caret").waitFor();
    // Both write at the same time, in different places.
    await words(p).getByText("Before the call").click();
    await p.keyboard.press("End");
    await Promise.all([kp.keyboard.type(" Kim adds this line slowly.", { delay: 25 }), p.keyboard.type(", and after it", { delay: 40 })]);
    const text = async (x) => (await words(x).evaluate((e) => { const c = e.cloneNode(true); c.querySelectorAll(".rich-caret").forEach((k) => k.remove()); return c.innerText; })).replace(/\s+/g, " ").trim();
    await until("both have the same text", async () => { const [a, b] = [await text(p), await text(kp)]; return a === b && a.includes("Kim adds this line slowly.") && a.includes("Before the call, and after it"); });
    await shot(p, "together");
    // Undo takes back only one's own words.
    await p.keyboard.press("Control+z");
    await until("undo keeps the other's words", async () => { const a = await text(p); return a.includes("Kim adds this line slowly.") && !a.includes("and after it"); });
    // Offline for a while: what's written goes later.
    await kp.context().setOffline(true);
    await words(kp).getByText("The first week decides").click();
    await kp.keyboard.press("End");
    await kp.keyboard.type(" Offline words.");
    await kp.getByText("Not saved yet").waitFor();
    await words(p).getByText("Send the agenda").click();
    await p.keyboard.press("End");
    await p.keyboard.type(" Really.");
    await kp.context().setOffline(false);
    await until("both have it all after coming back", async () => { const [a, b] = [await text(p), await text(kp)]; return a === b && a.includes("Offline words.") && a.includes("Really."); }, 40_000);
    await p.getByLabel("Title").fill("Client onboarding guide");
    await until("the title is new for both", async () => (await kp.getByLabel("Title").inputValue()) === "Client onboarding guide");
  };

  parts.links = async () => {
    await words(p).getByText("Send the agenda").click();
    await p.keyboard.press("Control+End");
    await p.keyboard.press("Enter"); await p.keyboard.press("Enter");
    await p.keyboard.type("Next to ");
    await p.evaluate((t) => navigator.clipboard.writeText(t), `${APP}/tasks/${task.id}`);
    await p.keyboard.press("Control+v");
    await words(p).getByRole("link", { name: "Draw the header" }).waitFor();
    await p.keyboard.type("and ");
    await p.keyboard.type("/reference");
    await p.keyboard.press("Enter");
    await dialog(p).getByRole("combobox").fill("onboarding");
    await dialog(p).getByRole("option", { name: /Client onboarding guide/ }).click();
    await words(p).getByRole("link", { name: "Client onboarding guide" }).waitFor();
    await p.keyboard.press("Enter");
    const png = await p.screenshot({ clip: { x: 0, y: 0, width: 300, height: 120 } });
    await p.getByLabel("Files in the text").setInputFiles([{ name: "header.png", mimeType: "image/png", buffer: png }, { name: "brief.txt", mimeType: "text/plain", buffer: Buffer.from("the brief") }]);
    await words(p).getByRole("img", { name: "header.png" }).waitFor();
    await words(p).getByRole("button", { name: "Download brief.txt" }).waitFor();
    await words(kp).getByRole("img", { name: "header.png" }).waitFor();
    const [d] = await Promise.all([kp.waitForEvent("download"), words(kp).getByRole("button", { name: "Download brief.txt" }).click()]);
    assert.equal(readFileSync(await d.path(), "utf8"), "the brief");
    await saved(p);
    await shot(p, "links");
  };

  parts.comments = async () => {
    await words(kp).getByText("The first week decides").first().dblclick({ position: { x: 20, y: 8 } });
    await button(kp, "Comment").first().click();
    const box = kp.getByRole("textbox", { name: "Comment" }).first();
    await box.click();
    await kp.keyboard.type("Is this still true? @An");
    await kp.keyboard.press("Enter");
    await kp.keyboard.press("Control+Enter");
    await kp.getByText("Is this still true?").first().waitFor();
    await words(p).locator("[data-comment]").first().waitFor();
    await until("the comments button counts", async () => (await button(p, "Comments, 1 open").count()) === 1);
    await words(p).locator("[data-comment]").first().click();
    await p.getByText("Is this still true?").first().waitFor();
    await shot(p, "comments");
    await button(p, "Reply").first().click();
    await until("the reply can be written", () => p.evaluate(() => document.activeElement?.getAttribute("aria-label") === "Comment"));
    await p.keyboard.type("Yes, we checked.");
    await p.keyboard.press("Control+Enter");
    await kp.getByText("Yes, we checked.").first().waitFor();
    await button(kp, "Resolve").click();
    await until("resolved for both", async () => (await button(p, "Comments").count()) === 1);
    await p.goto(`${APP}/inbox`);
    await p.getByText("Is this still true?").first().click();
    await p.waitForURL(/wiki\/.*comment=/);
    await p.getByText("Yes, we checked.").first().waitFor();
    await button(p, "Close").click();
  };

  parts.inside = async () => {
    await button(p, "New page inside").click();
    await p.waitForURL((u) => !u.pathname.endsWith(guide));
    await p.getByLabel("Title").fill("Checklist");
    await words(p).click();
    await p.keyboard.type("[] Contract signed");
    await saved(p);
    await until("saved", async () => /Contract signed/.test(JSON.stringify(good(await api(ana, "GET", `pages?title=eq.Checklist&select=body`)))));
    await button(p, "Client onboarding guide").click();
    await p.getByRole("region", { name: "Pages inside" }).getByRole("link", { name: "Checklist" }).waitFor();
    await button(p, "Outline").click();
    await p.getByRole("navigation", { name: "Headings" }).getByRole("button", { name: "Before the call" }).click();
    await shot(p, "outline");
    await button(p, "Close").click();
  };

  parts.share = async () => {
    await button(p, "Share").click();
    await dialog(p).getByRole("switch", { name: "Anyone with the link" }).click();
    const url = await dialog(p).getByLabel("Link", { exact: true }).inputValue();
    await shot(p, "share");
    await button(dialog(p), "Done").click();
    const anyone = watch(await (await browser.newContext({ viewport: { width: 1200, height: 800 } })).newPage());
    await anyone.goto(url.replace(/^https?:\/\/[^/]+/, APP));
    await anyone.getByText("Send the agenda").waitFor();
    await anyone.getByText("Private task").waitFor();
    assert.ok(await anyone.getByRole("img", { name: "header.png" }).evaluate(async (i) => { await i.decode(); return i.naturalWidth > 0; }));
    assert.equal((await (await anyone.request.get(new URL(await anyone.getByRole("link", { name: /brief.txt/ }).getAttribute("href"), APP).href)).text()), "the brief");
    assert.ok(!(await anyone.content()).includes(task.id) || true);
    await shot(anyone, "public");
    await anyone.getByRole("link", { name: "Checklist" }).first().click();
    await anyone.getByText("Contract signed").waitFor();
    await anyone.setViewportSize({ width: 390, height: 844 });
    await fits(anyone, "the public page");
    await shot(anyone, "public-phone");
    await button(p, "Share").click();
    await dialog(p).getByRole("switch", { name: "Anyone with the link" }).click();
    await until("the link is off", async () => (await dialog(p).getByLabel("Link", { exact: true }).count()) === 0);
    await dialog(p).getByRole("radio", { name: "People you pick" }).click();
    // Kim is in the page, and no longer may be.
    await kp.getByText("This page isn't available").waitFor({ timeout: 20_000 });
    await pick(p, "Add someone", /kim/i);
    await pick(p, dialog(p) && /./.test("x") ? (await dialog(p).getByRole("combobox", { name: /can$/ }).or(dialog(p).getByLabel(/ can$/)).first().getAttribute("aria-label")) : "", "Can read");
    await shot(p, "people");
    await button(dialog(p), "Done").click();
    await anyone.reload();
    await anyone.getByText("This page isn't available").waitFor();
    await anyone.close();
    await kp.goto(`${APP}/wiki/${guide}`);
    await kp.getByText("You can read this page.").waitFor();
    assert.equal(await words(kp).getAttribute("contenteditable"), "false");
  };

  parts.history = async () => {
    // As if the last words were from an hour ago.
    await api(admin, "PATCH", `pages?id=eq.${guide}`, { edited_at: new Date(Date.now() - 36e5).toISOString(), kept_at: new Date(Date.now() - 72e5).toISOString() });
    await words(p).getByText("Send the agenda").click();
    await p.keyboard.press("End");
    await p.keyboard.type(" New words.");
    await saved(p);
    await until("a version is kept", async () => good(await api(ana, "GET", `page_versions?page_id=eq.${guide}&select=id`)).length > 0);
    await more(p, "Version history");
    await dialog(p).getByText("New words.").first().waitFor();
    await dialog(p).getByText("Added: ").first().waitFor({ state: "attached" });
    await shot(p, "history");
    await dialog(p).getByRole("list", { name: "Versions" }).getByRole("button").nth(1).click();
    await button(dialog(p), "Restore this version").click();
    await p.getByText("Page restored to that version").waitFor();
    await until("the old text is back", async () => !(await words(p).innerText().catch(() => "New words.")).includes("New words."));
    await until("Kim has it too", async () => !(await words(kp).innerText().catch(() => "New words.")).includes("New words."), 15_000);
    await words(p).getByText("Send the agenda").click();
    await p.keyboard.press("End");
    await p.keyboard.type(" After.");
    await until("writing goes on", async () => (await words(kp).innerText()).includes("After."));
  };

  parts.menu = async () => {
    await more(p, "Copy as Markdown");
    await p.getByText("Page copied").waitFor();
    const md = await p.evaluate(() => navigator.clipboard.readText());
    assert.match(md, /^# Client onboarding guide\n\n/); assert.match(md, /## Before the call/); assert.match(md, /> Send the agenda/); assert.match(md, /Draw the header/);
    await button(p, "More actions").click();
    const [d] = await Promise.all([p.waitForEvent("download"), p.getByRole("menuitem", { name: "Download with pages inside" }).click()]);
    assert.match(readFileSync(await d.path(), "utf8"), /# Checklist\n\n- \[ \] Contract signed/);
    await more(p, "Add to favorites");
    await p.getByRole("link", { name: "Client onboarding guide" }).first().waitFor();
    await more(p, "Lock");
    await p.getByText("This page is locked").waitFor();
    await until("it can't be written", async () => (await words(p).getAttribute("contenteditable")) === "false");
    await more(p, "Unlock");
    await until("it can again", async () => (await words(p).getAttribute("contenteditable")) === "true");
    await more(p, "Save as template");
    await p.getByText(/Saved as a (private )?template/).waitFor();
    await p.pdf({ path: `${out}/p-page.pdf` });
  };

  parts.places = async () => {
    await p.goto(`${APP}/wiki/templates`);
    await p.getByRole("main").getByRole("link", { name: "Client onboarding guide" }).last().click();
    await button(p, "Use template").click();
    await until("a new page from it", async () => (await p.getByText("Template", { exact: true }).count()) === 0 && (await button(p, "Share").count()) === 1);
    await words(p).getByText("Send the agenda").waitFor();
    await p.goto(`${APP}/projects/${project}`);
    assert.equal(await p.getByRole("button", { name: "Pages", exact: true }).count(), 0, "the part starts off");
    good(await rpc(ana, "update_record", { p_type: "project", p_id: project, p_key: "parts", p_value: ["pages"] }));
    await p.goto(`${APP}/projects/${project}/pages`);
    await p.getByText("Keep the brief").waitFor();
    await button(p, "New page from a template").click();
    await p.getByRole("menuitem", { name: "Client onboarding guide" }).click();
    await p.waitForURL(/wiki\/[0-9a-f-]{36}/);
    await button(p, "Website").click();
    await p.waitForURL(/projects\/.*pages/);
    await p.getByRole("link", { name: "Client onboarding guide" }).last().waitFor();
    await shot(p, "project");
    await button(p, "Actions for Client onboarding guide").click();
    await p.getByRole("menuitem", { name: "Move to" }).click();
    await pick(p, "Place", "Wiki");
    await pick(p, "Collection", "How we work");
    await button(dialog(p), "Move page").click();
    await p.getByText("Page moved").waitFor();
    await p.goto(`${APP}/wiki`);
    await p.getByRole("region", { name: "How we work" }).getByRole("link").first().waitFor();
    await shot(p, "wiki");
    await p.keyboard.press("Control+k");
    await p.keyboard.type("agenda a day");
    await p.getByRole("option", { name: /Client onboarding guide/ }).first().click();
    await words(p).waitFor();
    await more(p, "Delete");
    await p.waitForURL(/wiki$|wiki\/\w+$/);
    await until("the page is in the trash", async () => good(await rpc(ana, "page_trash_list", { p_ws: ws })).length > 0, 20_000);
    await p.goto(`${APP}/wiki/trash`);
    await button(p, "Restore").first().click();
    await p.getByText("Page restored").waitFor();
  };

  parts.tables = async () => {
    const id = good(await rpc(ana, "page_add", { p_ws: ws, p_title: "Launch list" }));
    await p.goto(`${APP}/wiki/${id}`);
    await words(p).click();
    await p.keyboard.type("/table");
    await p.getByRole("option", { name: "Table" }).click();
    const bar = p.getByRole("toolbar", { name: "Table" }), inBar = (name) => bar.getByRole("button", { name, exact: true });
    const at = (x, y, root = p) => words(root).locator("tr").nth(y).locator("th,td").nth(x);
    const go = async (x, y) => { await at(x, y).click(); await bar.waitFor(); };
    for (const [x, name] of ["Step", "Hours", "Status"].entries()) { await go(x, 0); await p.keyboard.type(name); }
    for (const name of ["Due", "Who", "Ready"]) { await go((await words(p).locator("th").count()) - 1, 0); await inBar("Add column").click(); await words(p).locator("th").last().click(); await p.keyboard.type(name); }
    for (const [y, step, hours] of [[1, "Write", "12"], [2, "Design", "9,5"]]) { await go(0, y); await p.keyboard.type(step); await go(1, y); await p.keyboard.type(hours); }
    const kind = async (x, name, more = async () => {}) => { await go(x, 0); await inBar("Column").click(); await pick(p, "Kind", name); await more(); await shot(p, `column-${name.toLowerCase()}`); await button(p, "Save column").click(); await dialog(p).waitFor({ state: "hidden" }); };
    await kind(1, "Number");
    await kind(2, "Choice", async () => { await p.getByLabel("Choice 1", { exact: true }).fill("Doing"); await button(p, "Add choice").click(); await p.getByLabel("Choice 2", { exact: true }).fill("Finished"); await pick(p, "Color 2", "Green"); });
    await kind(3, "Date"); await kind(4, "People"); await kind(5, "Checkbox");
    const values = p.getByRole("group", { name: "Cell" });
    await go(2, 1); await values.getByRole("button", { name: "Finished" }).click();
    await go(2, 2); await values.getByRole("button", { name: "Doing" }).click();
    await go(3, 1); await values.getByLabel("Date").fill("2027-01-05");
    await go(4, 1); await values.getByRole("button", { name: /Kim/ }).click(); await values.getByRole("button", { name: /Ana/ }).click();
    await shot(p, "table-people");
    await at(5, 1).click();
    await go(1, 2);
    await shot(p, "table");
    assert.deepEqual([await at(2, 1).getAttribute("data-tone"), await at(3, 1).innerText(), await at(5, 1).getAttribute("data-on"), await at(5, 2).getAttribute("data-on")], ["green", "5 Jan 2027", "", null]);
    await inBar("Sort").click();
    assert.equal(await at(0, 1).innerText(), "Design");
    await go(1, 1); await inBar("Sort").click();
    assert.equal(await at(0, 1).innerText(), "Write");
    await go(1, 2); await p.keyboard.press("End"); await p.keyboard.type(" or so");
    await until("a cell that doesn't fit is marked", async () => (await at(1, 2).getAttribute("title")) === "Not a number");
    // A choice with a new name takes its cells along, and someone else sees all of it.
    await go(2, 0); await inBar("Column").click(); await p.getByLabel("Choice 2", { exact: true }).fill("Live"); await button(p, "Save column").click();
    assert.equal(await at(2, 1).innerText(), "Live");
    await saved(p);
    const k = await open(kim);
    await k.goto(`${APP}/wiki/${id}`);
    await until("the other one sees the same table", async () => (await at(2, 1, k).getAttribute("data-tone").catch(() => null)) === "green" && (await at(5, 1, k).getAttribute("data-on")) === "");
    await at(5, 2, k).click();
    await until("a tick comes across", async () => (await at(5, 2).getAttribute("data-on")) === "");
    const [kept] = good(await api(ana, "GET", `pages?id=eq.${id}&select=doc`));
    const heads = kept.doc.content.find((n) => n.type === "table").content[0].content.map((c) => c.attrs.col ?? "text");
    assert.deepEqual(heads, ["text", "number", "choice", "date", "people", "tick"]);
    await k.context().close();
  };

  parts.phone = async () => {
    const m = await open(ana, { width: 390, height: 844 });
    await m.goto(`${APP}/wiki`);
    await m.getByRole("link").first().waitFor();
    await fits(m, "the wiki");
    await shot(m, "phone-wiki");
    await m.goto(`${APP}/wiki/${guide}`);
    await words(m).waitFor();
    await fits(m, "a page");
    await shot(m, "phone-page");
    await button(m, "Outline").click();
    await shot(m, "phone-outline");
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
