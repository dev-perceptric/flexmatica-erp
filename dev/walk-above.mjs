// Walks what is above projects in a real browser: stages, labels, goals, releases and teams, with an owner and a member.
// Run with: node --env-file=.env.local dev/walk-above.mjs <folder for screenshots>
import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import { createRequire } from "node:module";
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
const shot = async (p, name) => { await p.waitForTimeout(400); await p.screenshot({ path: `${out}/a-${name}.png` }); };
const fits = async (p, what) => assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), `${what} is wider than the screen`);
const button = (p, name) => p.getByRole("button", { name, exact: true });
const good = (r) => (assert.ok(r.ok, JSON.stringify(r.data)), r.data);
const dialog = (p) => p.getByRole("dialog").last();
const more = async (p, name) => { await button(p, "More actions").click(); await p.getByRole("menuitem", { name, exact: true }).click(); };
const pick = async (p, label, name) => { await p.getByLabel(label, { exact: true }).last().click(); await p.getByRole("option", { name }).first().click(); };
const parts = {};
let failed = null, page, kp;
try {
  const join = async (name) => { const who = await person(name); good(await rpc(who, "invite_accept", { p_token: good(await rpc(ana, "invite_create", { p_ws: ws, p_email: who.email, p_role: "member" })) })); return who; };
  const kim = await join("Kim"), lee = await join("Lee");
  const project = async (p_name, more = {}) => good(await rpc(ana, "project_create", { p_ws: ws, p_name, ...more }));
  const site = await project("Website"), ads = await project("Spring ads"), hush = await project("Rebrand", { p_private: true });
  const task = async (project_id, title, more = {}) => { const [state] = good(await api(ana, "GET", `project_states?project_id=eq.${project_id}&kind=eq.${more.done ? "done" : "todo"}&select=id&limit=1`)); return good(await api(ana, "POST", "tasks?select=id", { workspace_id: ws, project_id, title, state_id: state.id, ...(more.who ? { assignees: more.who } : {}), ...(more.due ? { due_at: more.due } : {}) }))[0].id; };
  await task(site, "Draw the header", { who: [kim.id] }); await task(site, "Write the About page", { done: true }); await task(ads, "Pick the pictures"); await task(hush, "New logo", { due: "2026-01-05" });
  page = await open(ana);
  const p = page;
  const row = (at, name) => at.getByRole("row").filter({ hasText: name });

  parts.stages = async () => {
    await p.goto(`${APP}/projects`);
    await p.getByText("Spring ads").first().waitFor();
    assert.equal(await p.getByRole("button", { name: "Goals", exact: true }).count(), 0, "goals start off");
    await shot(p, "before");
    await p.goto(`${APP}/settings/projects`);
    await button(p, "Use your own stages").click();
    await p.getByRole("textbox", { name: "Stage 2" }).fill("Design");
    await button(p, "Add stage").click();
    await p.getByRole("textbox", { name: "Stage 4" }).fill("Review");
    await button(p, "Save stages").click();
    await p.getByText("Stages saved").waitFor();
    await p.getByLabel("New label").fill("Retainer");
    await button(p, "Add label").click();
    await button(p, "Delete Retainer").waitFor();
    for (const x of ["Goals", "Releases", "Teams"]) { await Promise.all([p.waitForEvent("load"), p.getByRole("switch", { name: x }).click()]); await p.getByRole("switch", { name: x }).waitFor(); }
    await shot(p, "settings");
    await p.goto(`${APP}/projects`);
    await row(p, "Website").getByText("Design").waitFor();
    await p.goto(`${APP}/projects/${site}`);
    await button(p, "Project settings").or(p.getByRole("button", { name: "More actions" })).first().waitFor();
    good(await rpc(ana, "update_record", { p_type: "project", p_id: site, p_key: "labels", p_value: ["retainer"] }));
    good(await rpc(ana, "update_record", { p_type: "project", p_id: site, p_key: "start_on", p_value: "2026-12-01" }));
    good(await rpc(ana, "update_record", { p_type: "project", p_id: site, p_key: "due_on", p_value: "2027-01-20" }));
  };

  parts.layouts = async () => {
    for (const x of ["board", "timeline"]) { await p.goto(`${APP}/projects?view=${x}`); await p.getByText("Website").first().waitFor(); await shot(p, `projects-${x}`); }
    await p.goto(`${APP}/projects`);
    await button(p, "Display").click();
    await button(p, "Gallery").click();
    await p.keyboard.press("Escape");
    await p.getByRole("listitem").filter({ hasText: "Website" }).first().waitFor();
    await shot(p, "projects-gallery");
  };

  parts.goals = async () => {
    await p.goto(`${APP}/projects/goals`);
    await p.getByText("No goals yet").waitFor();
    await shot(p, "goals-empty");
    await button(p, "New goal").first().click();
    await dialog(p).getByLabel("Name").fill("Ten new retainer clients");
    await button(dialog(p), "Create").click();
    await p.waitForURL(/goals\/[0-9a-f-]{36}/);
    for (const x of ["Website", "Rebrand"]) { await button(p, "Add project").click(); await p.getByPlaceholder("Find a project").fill(x); await p.keyboard.press("Enter"); await button(p, `Take out ${x}`).waitFor(); }
    await button(p, "Add task").click();
    await p.keyboard.type("Pick the");
    await p.getByRole("option", { name: /Pick the pictures/ }).or(p.getByRole("button", { name: /Pick the pictures/ })).first().click();
    await button(p, "Take out Pick the pictures").waitFor();
    await p.getByText("1 of 4").first().waitFor();
    await button(p, "Edit").first().click();
    await p.getByRole("textbox", { name: "Description" }).fill("Steady income, so we can plan the year.");
    await button(p, "Save").click();
    await p.getByText("Steady income").waitFor();
    await shot(p, "goal");
    const url = p.url();
    kp = await open(kim);
    await kp.goto(url);
    await kp.getByText(/1 private project/).waitFor();
    assert.equal(await kp.getByText("Rebrand").count(), 0, "a private project's name stays private");
    await shot(kp, "goal-kim");
    await p.goto(`${APP}/projects/goals`);
    await p.getByText("Ten new retainer clients").first().waitFor();
    await shot(p, "goals");
  };

  parts.releases = async () => {
    await p.goto(`${APP}/projects/releases`);
    for (const x of ["Version 2", "Version 3"]) {
      await button(p, "New release").first().click();
      await dialog(p).getByLabel("Name").fill(x);
      await button(dialog(p), "Create").click();
      await p.waitForURL(/releases\/[0-9a-f-]{36}/);
      if (x === "Version 2") for (const t of ["Write the About page", "Draw the header"]) {
        await button(p, "Add task").click();
        await p.keyboard.type(t.slice(0, 9));
        await p.getByRole("option", { name: new RegExp(t) }).or(p.getByRole("button", { name: new RegExp(`^(?!Take).*${t}`) })).first().click();
        await button(p, `Take out ${t}`).waitFor();
      }
      await shot(p, `release-${x.at(-1)}`);
      await p.goto(`${APP}/projects/releases`);
      await p.getByText(x).first().waitFor();
    }
    await p.getByText("Version 2").first().click();
    await p.waitForURL(/releases\/[0-9a-f-]{36}/);
    await button(p, "Release").click();
    await dialog(p).waitFor();
    await shot(p, "release-out");
    await pick(p, "Unfinished tasks", /Version 3/);
    await button(dialog(p), "Release").click();
    await p.getByText("Released", { exact: true }).first().waitFor();
    await shot(p, "released");
  };

  parts.task = async () => {
    await p.goto(`${APP}/projects/${site}`);
    await p.getByText("Draw the header").first().click();
    const s = p.getByRole("dialog", { name: /task/i }).or(p.getByRole("complementary")).last();
    await p.getByLabel("Release", { exact: true }).last().waitFor();
    await button(p, "Goals").or(p.getByRole("button", { name: /^Goals/ })).last().click();
    await p.getByRole("option", { name: "Ten new retainer clients" }).click();
    await p.keyboard.press("Escape");
    await shot(p, "task");
    void s;
  };

  parts.teams = async () => {
    await p.goto(`${APP}/projects/teams`);
    await button(p, "New team").first().click();
    await dialog(p).getByLabel("Name").fill("Design");
    await button(dialog(p), "Create").click();
    await p.waitForURL(/teams\/[0-9a-f-]{36}/);
    const url = p.url();
    for (const x of ["Rebrand", "Website"]) { await button(p, "Add project").click(); await p.getByPlaceholder("Find a project").fill(x); await p.keyboard.press("Enter"); await button(p, `Take out ${x}`).waitFor(); }
    await kp.goto(url);
    await button(kp, "More actions").waitFor();
    assert.equal(await kp.getByRole("button", { name: "Work", exact: true }).count(), 0, "work is for the team");
    await button(p, "Add people").click(); await p.getByPlaceholder("Find a teammate").fill("Kim"); await p.keyboard.press("Enter");
    await p.getByRole("button", { name: /^Take Kim.* out$/ }).waitFor();
    await shot(p, "team");
    await kp.reload();
    await kp.getByText("Rebrand").waitFor();
    await kp.getByRole("button", { name: "Work", exact: true }).click();
    await kp.getByText("New logo").first().waitFor();
    assert.equal(await kp.getByText("Pick the pictures").count(), 0, "only its own projects");
    await shot(kp, "team-work");
    await kp.getByRole("button", { name: "Pages", exact: true }).click();
    await button(kp, "New page").first().click();
    await kp.waitForURL(/wiki\/[0-9a-f-]{36}/);
    await kp.getByLabel("Title").fill("How we name files");
    await kp.getByLabel("Title").press("Enter");
    await kp.waitForTimeout(1200);
    const at = kp.url();
    await button(kp, "Design").click();
    await kp.getByRole("link", { name: "How we name files" }).waitFor();
    await shot(kp, "team-pages");
    const lp = await open(lee);
    await lp.goto(at);
    await lp.getByText("This page isn't available").waitFor();
    errors.splice(0, errors.length, ...errors.filter((e) => !/page_since/.test(e))); // The refusal that was just asked for.
    await lp.goto(url);
    await button(lp, "More actions").waitFor();
    assert.equal(await lp.getByText("Rebrand").count(), 0);
    await more(kp, "Add to favorites");
    await kp.getByRole("group", { name: "Favorites" }).getByRole("link", { name: "Design" }).waitFor();
    await p.goto(`${APP}/projects/teams`);
    await p.getByText("Design").first().waitFor();
    await shot(p, "teams");
    await p.keyboard.press("Control+k");
    await p.keyboard.type("retainer");
    await p.getByRole("option", { name: /Ten new retainer/ }).first().waitFor();
    await shot(p, "search");
    await p.keyboard.press("Escape");
  };

  parts.phone = async () => {
    const m = await open(ana, { width: 390, height: 844 });
    for (const x of ["projects", "projects/goals", "projects/releases", "projects/teams", "settings/projects"]) { await m.goto(`${APP}/${x}`); await m.getByText(/Website|retainer|Version 2|Design/).first().waitFor(); await fits(m, x); await shot(m, `phone-${x.replace("/", "-")}`); }
    await m.goto(`${APP}/projects/goals`);
    await m.getByText("Ten new retainer clients").first().click();
    await button(m, "Add project").waitFor();
    await fits(m, "a goal");
    await shot(m, "phone-goal");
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
