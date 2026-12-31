// Walks asking the AI in a real browser: a question, a change with a yes, a no, stopping, coming back to a chat, and a phone.
// Needs npm run ai. Run with: node --env-file=.env.local dev/walk-ask.mjs <folder for screenshots>
import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import { createRequire } from "node:module";
import { ana, api, APP, person, rpc, today, ws } from "../tests/live/kit.mjs";

const { chromium } = createRequire(import.meta.url)("playwright");
const out = process.argv[2] ?? "walk";
mkdirSync(out, { recursive: true });
const browser = await chromium.launch(), errors = [];
const open = async (who, size = { width: 1440, height: 900 }) => {
  const p = await (await browser.newContext({ viewport: size })).newPage();
  p.setDefaultTimeout(10_000);
  p.on("pageerror", (e) => errors.push(e.message));
  p.on("console", (m) => m.type() === "error" && !/favicon/.test(m.location().url) && errors.push(`${m.text()} ${m.location().url}`));
  await p.goto(`${APP}/login`, { timeout: 40_000 });
  await p.getByLabel("Email", { exact: true }).fill(who.email);
  await p.getByLabel("Password").fill("long-enough-password");
  await p.keyboard.press("Enter");
  await p.getByRole("link", { name: "My tasks" }).or(p.getByRole("button", { name: /menu/i })).first().waitFor({ timeout: 40_000 });
  return p;
};
const shot = async (p, name) => { await p.waitForTimeout(400); await p.screenshot({ path: `${out}/a-${name}.png` }); };
const good = (r) => (assert.ok(r.ok, JSON.stringify(r.data)), r.data);
const day = (n) => new Date(Date.parse(`${today()}T12:00:00Z`) + n * 864e5).toISOString().slice(0, 10);
try {
  const max = await person("max");
  good(await rpc(max, "invite_accept", { p_token: good(await rpc(ana, "invite_create", { p_ws: ws, p_email: max.email, p_role: "member" })) }));
  const pid = good(await rpc(ana, "project_create", { p_ws: ws, p_name: "Website" })), key = good(await api(ana, "GET", `projects?id=eq.${pid}&select=key`))[0].key;
  const states = good(await api(ana, "GET", `project_states?project_id=eq.${pid}&select=id,name&order=position`));
  const add = async (title, more = {}) => good(await api(ana, "POST", "tasks?select=id,number", { workspace_id: ws, project_id: pid, title, ...more }))[0];
  const home = await add("Home page", { due_at: day(-3), assignees: [max.id] });
  await add("Contact form with a rather long title that has to wrap somewhere", { due_at: day(-1) });
  const p = await open(ana), button = (name) => p.getByRole("button", { name, exact: true });
  const ask = async (text) => { await p.getByLabel("Your question").fill(text); await p.keyboard.press("Enter"); };
  await p.goto(`${APP}/projects/${pid}`);
  await button("Ask AI").click();
  await p.getByText("it asks you before it changes a task").waitFor();
  await shot(p, "1-empty");
  await ask("What is overdue?");
  await p.getByRole("link", { name: /Home page/ }).last().waitFor();
  await p.getByText("Looked at: tasks").waitFor();
  await shot(p, "2-answer");
  await ask(`Move ${key}-${home.number} to ${states.at(-2).name} and give it to me`);
  await button("Yes, do it").waitFor();
  await shot(p, "3-change");
  await button("Yes, do it").click();
  await p.getByRole("region", { name: "Changed a task" }).waitFor();
  assert.equal(good(await api(ana, "GET", `tasks?id=eq.${home.id}&select=state_id`))[0].state_id, states.at(-2).id);
  await p.getByRole("region", { name: states.at(-2).name, exact: true }).getByText("Home page").waitFor();
  await shot(p, "4-done");
  await ask("Create a task for me");
  await button("No").click();
  await p.getByText("Not done").waitFor();
  // Closing the window while it answers: the answer is there afterwards.
  await button("New chat").click();
  await ask("test-slow tell me something longer than usual, with enough words to take a moment to write down");
  await button("Stop").waitFor();
  await p.getByRole("complementary", { name: "Ask AI" }).or(p.getByRole("dialog", { name: "Ask AI" })).getByRole("button", { name: "Close" }).click();
  await p.reload();
  await button("Ask AI").click();
  await button("Earlier chats").click();
  await shot(p, "5-earlier");
  await p.getByRole("menuitem", { name: /test-slow/ }).click();
  await p.getByText(/You said: test-slow .* write down/).waitFor();
  // From the search window, and stopping.
  await button("New chat").click();
  await p.getByLabel("Your question").blur();
  await p.keyboard.press("ControlOrMeta+k");
  await p.getByRole("combobox", { name: "Search" }).fill("test-slow who is free this week and can take on some more work from somebody else");
  await p.getByRole("option", { name: /^Ask AI/ }).click();
  await p.getByLabel("Your question").focus();
  await p.keyboard.press("Enter");
  await button("Stop").click();
  await button("Send").waitFor();
  const phone = await open(ana, { width: 390, height: 800 });
  await phone.getByRole("button", { name: "Menu" }).click();
  await phone.getByRole("button", { name: "Ask AI" }).last().click();
  await phone.getByLabel("Your question").fill("What is overdue?");
  await phone.getByRole("button", { name: "Send" }).click();
  await phone.getByText("Looked at: tasks").waitFor();
  assert.ok(await phone.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), "wider than the phone");
  await shot(phone, "6-phone");
  assert.deepEqual(errors, []);
  console.log("Asking works");
} catch (e) {
  for (const [i, c] of browser.contexts().entries()) await c.pages()[0]?.screenshot({ path: `${out}/a-failed-${i}.png` });
  console.error(e, errors);
  process.exitCode = 1;
} finally { await browser.close(); }
