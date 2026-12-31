// Walks connecting GitHub in a real browser: the address and secret, the first hello, an automation, and pull requests on a task.
// Run with: node --env-file=.env.local dev/walk-github.mjs <folder for screenshots>
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { mkdirSync } from "node:fs";
import { createRequire } from "node:module";
import { ana, api, APP, rpc, ws } from "../tests/live/kit.mjs";

const { chromium } = createRequire(import.meta.url)("playwright");
const out = process.argv[2] ?? "walk";
mkdirSync(out, { recursive: true });
const browser = await chromium.launch(), errors = [];
const good = (r) => (assert.ok(r.ok, JSON.stringify(r.data)), r.data);
const p = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage();
const shot = async (name) => { await p.waitForTimeout(400); await p.screenshot({ path: `${out}/g-${name}.png` }); };
try {
  p.setDefaultTimeout(12_000);
  p.on("pageerror", (e) => errors.push(e.message));
  p.on("console", (m) => m.type() === "error" && !/favicon/.test(m.location().url) && errors.push(`${m.text()} ${m.location().url}`));
  const pid = good(await rpc(ana, "project_create", { p_ws: ws, p_name: "Website" }));
  good(await api(ana, "PATCH", `projects?id=eq.${pid}&select=id`, { parts: ["rules"] }));
  const key = good(await api(ana, "GET", `projects?id=eq.${pid}&select=key`))[0].key;
  const t = good(await api(ana, "POST", "tasks?select=id,number", { workspace_id: ws, project_id: pid, title: "Home page" }))[0];
  await p.goto(`${APP}/login`, { timeout: 40_000 });
  await p.getByLabel("Email", { exact: true }).fill(ana.email);
  await p.getByLabel("Password").fill("long-enough-password");
  await p.keyboard.press("Enter");
  await p.getByRole("link", { name: "My tasks" }).waitFor({ timeout: 40_000 });
  await p.goto(`${APP}/settings/integrations`);
  const button = (name) => p.getByRole("button", { name, exact: true });
  const part = p.locator("section").filter({ has: p.getByRole("heading", { name: "GitHub" }) }).last();
  await part.getByRole("button", { name: "Connect" }).click();
  const url = await p.getByLabel("Payload URL", { exact: true }).inputValue(), secret = await p.getByLabel("Secret", { exact: true }).inputValue();
  await shot("1-connect");
  const hear = async (event, more = {}) => {
    const body = JSON.stringify({ repository: { id: 7, full_name: "acme/site", private: true }, pull_request: { title: `${key}-${t.number}: New home page with a slider`, number: 12, html_url: "https://github.com/acme/site/pull/12", state: "open", updated_at: new Date().toISOString(), user: { login: "octo" }, head: { ref: "x", repo: { id: 7 } }, base: { repo: { id: 7 } }, ...more } });
    assert.equal((await fetch(url, { method: "POST", headers: { "Content-Type": "application/json", "X-GitHub-Event": event, "X-Hub-Signature-256": `sha256=${createHmac("sha256", secret).update(body).digest("hex")}` }, body })).status, 204);
  };
  await hear("ping");
  await p.getByText("GitHub got through.").waitFor();
  await button("Done").click();
  await part.getByText("Connected", { exact: true }).waitFor();
  await shot("2-connected");
  await p.goto(`${APP}/projects/${pid}`);
  await button("More actions").first().click();
  await p.getByRole("menuitem", { name: "Project settings", exact: true }).click();
  await button("Add automation").click();
  await p.getByLabel("When", { exact: true }).click();
  await p.getByRole("option", { name: "A pull request merges" }).click();
  await shot("3-automation");
  await p.keyboard.press("Escape");
  await hear("pull_request");
  await hear("pull_request", { number: 13, title: `${key}-${t.number} Fix the menu`, state: "closed", merged: true, html_url: "https://github.com/acme/site/pull/13" });
  await p.goto(`${APP}/tasks/${t.id}`);
  await p.getByRole("link", { name: /New home page with a slider/ }).waitFor();
  await p.getByText("Merged", { exact: true }).waitFor();
  await shot("4-task");
  assert.deepEqual(errors, []);
  console.log("GitHub works");
} catch (e) { await shot("failed"); console.error(e, errors); process.exitCode = 1; } finally { await browser.close(); }
