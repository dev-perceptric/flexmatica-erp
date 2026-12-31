// Flexmatica's own plan in a browser: the line above every screen, choosing and paying, switching, and what a smaller plan leaves out. Run with:
// node --env-file=.env.local dev/walk-plan.mjs <folder for screenshots>
// It turns plans on for the test database, and off again at the end.
import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import { createRequire } from "node:module";
import { admin, ana, api, APP, person, rpc, ws } from "../tests/live/kit.mjs";

const { chromium } = createRequire(import.meta.url)("playwright");
const out = process.argv[2] ?? "walk";
mkdirSync(out, { recursive: true });
const ok = (r) => { assert.ok(r.ok, JSON.stringify(r.data)); return r.data; };
const run = () => fetch(`${APP}/api/jobs/plans`, { method: "POST", headers: { Authorization: `Bearer ${process.env.JOB_SECRET}` }, body: "{}" });
const trial = (days) => api(admin, "PATCH", `workspaces?id=eq.${ws}`, { trial_ends_at: new Date(Date.now() + days * 864e5).toISOString() });
await run();
const max = await person("max");
ok(await rpc(max, "invite_accept", { p_token: ok(await rpc(ana, "invite_create", { p_ws: ws, p_email: max.email, p_role: "member" })) }));
let project = ok(await rpc(ana, "project_create", { p_ws: ws, p_name: "Website" }));
project = project.id ?? project;
await api(admin, "PATCH", `projects?id=eq.${project}`, { parts: ["rules"] });
await trial(3);

const browser = await chromium.launch();
const errors = [];
async function signIn(who, more = {}) {
  const page = await (await browser.newContext({ viewport: { width: 1440, height: 900 }, ...more })).newPage();
  page.setDefaultTimeout(8000);
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => m.type() === "error" && !/favicon/.test(m.location().url) && errors.push(m.text()));
  await page.goto(`${APP}/login`);
  await page.getByLabel("Email", { exact: true }).fill(who.email);
  await page.getByLabel("Password").fill("long-enough-password");
  await page.keyboard.press("Enter");
  await page.getByRole("navigation", { name: "Main" }).or(page.getByRole("button", { name: "Menu" })).first().waitFor();
  return page;
}
const wide = async (page, what) => assert.ok((await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)) <= 0, `${what} scrolls sideways`);
try {
  const page = await signIn(ana);
  const button = (name) => page.getByRole("button", { name, exact: true });
  await page.getByText("Your trial ends in 3 days.").waitFor();
  await page.screenshot({ path: `${out}/p1-home.png` });
  await button("Choose a plan").click();
  await button("Choose Agency").waitFor();
  await page.screenshot({ path: `${out}/p2-trial.png`, fullPage: true });
  // Paying on Stripe's page, and back.
  await button("Choose Agency").click();
  await page.getByText("free until the trial ends").waitFor();
  await page.getByRole("button", { name: "Subscribe" }).click();
  await page.getByText("Active", { exact: true }).waitFor();
  await page.getByText("Your plan", { exact: true }).waitFor();
  assert.equal(await page.getByText("Your trial ends in").count(), 0);
  assert.ok(!page.url().includes("?"));
  await page.screenshot({ path: `${out}/p3-active.png`, fullPage: true });
  await button("Switch to Studio").click();
  await page.getByText("Your trial days stay free").waitFor();
  await page.waitForTimeout(400);
  await page.screenshot({ path: `${out}/p4-switch.png` });
  await page.getByRole("dialog").or(page.getByRole("alertdialog")).getByRole("button", { name: "Switch to Studio" }).click();
  await page.getByText("Studio plan is on").waitFor();
  // Down to Solo, and what it leaves out.
  await button("Switch to Solo").click();
  await page.getByRole("dialog").or(page.getByRole("alertdialog")).getByRole("button", { name: "Switch to Solo" }).click();
  await page.getByText("Solo plan is on").waitFor();
  await page.goto(`${APP}/reports/workload`);
  await page.getByText("It's part of the Agency plan.").waitFor();
  await page.screenshot({ path: `${out}/p5-workload.png` });
  await page.goto(`${APP}/settings/team`);
  await page.getByText("It's part of the Studio plan.").waitFor();
  await page.screenshot({ path: `${out}/p6-team.png` });
  await page.goto(`${APP}/projects/${project}`);
  await page.getByRole("button", { name: "More actions", exact: true }).first().click();
  await page.getByRole("menuitem", { name: "Project settings", exact: true }).click();
  await page.getByText("It's part of the Agency plan.").first().waitFor();
  await page.screenshot({ path: `${out}/p7-project.png`, fullPage: true });
  // Cancelled on Stripe's page.
  await page.goto(`${APP}/settings/plan`);
  await button("Payment details").click();
  await page.getByRole("button", { name: "Cancel plan" }).click();
  await page.getByText("Cancelled", { exact: true }).waitFor();
  await button("Keep Solo").waitFor();
  // The end.
  await trial(-1);
  await api(admin, "PATCH", `subscriptions?workspace_id=eq.${ws}`, { status: "ended" });
  await page.goto(`${APP}/`);
  await page.getByText("Your trial or plan has ended.").waitFor();
  await page.screenshot({ path: `${out}/p8-ended.png` });
  const phone = await signIn(ana, { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  await phone.getByText("Your trial or plan has ended.").waitFor();
  await wide(phone, "Home on a phone");
  await phone.screenshot({ path: `${out}/p9-phone-home.png` });
  await phone.goto(`${APP}/settings/plan`);
  await phone.getByRole("button", { name: "Choose Agency" }).waitFor();
  await wide(phone, "Plans on a phone");
  await phone.screenshot({ path: `${out}/p10-phone-plan.png`, fullPage: true });
  // Someone on the team hears of it, and can't choose.
  const mate = await signIn(max);
  await mate.getByText("An owner can sort this out.").waitFor();
  assert.equal(await mate.getByRole("button", { name: "Choose a plan" }).count(), 0);
  assert.deepEqual(errors, []);
  console.log("OK");
} catch (e) {
  await Promise.all(browser.contexts().flatMap((c) => c.pages()).map((p, i) => p.screenshot({ path: `${out}/failed-${i}.png` }).catch(() => {})));
  console.error(errors);
  throw e;
} finally {
  await api(admin, "DELETE", "plan_power?one=eq.true");
  await browser.close();
}
