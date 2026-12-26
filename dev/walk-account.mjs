// Walks the ways into an account in a real browser: a forgotten password, a link used twice, an address that was never confirmed,
// and an address nobody has. Needs what npm run test:mail needs.
// Run with: node --env-file=.env.local dev/walk-account.mjs <folder for screenshots>
import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import { createRequire } from "node:module";
import { APP, ana, mails } from "../tests/live/kit.mjs";

const { chromium } = createRequire(import.meta.url)("playwright");
const { AUTH_URL, SUPABASE_SECRET_KEY: SECRET, SUPABASE_PUBLISHABLE_KEY: KEY } = process.env;
const out = process.argv[2] ?? "walk";
mkdirSync(out, { recursive: true });
const browser = await chromium.launch();
const errors = [];
async function visitor(size = { width: 1280, height: 860 }) {
  const page = await (await browser.newContext({ viewport: size })).newPage();
  page.setDefaultTimeout(8000);
  page.on("pageerror", (e) => errors.push(e.message));
  page.shot = async (name) => { await page.waitForTimeout(400); await page.screenshot({ path: `${out}/${name}.png` }); };
  page.press = (name) => page.getByRole("button", { name, exact: true }).click();
  page.title_ = (name) => page.getByRole("heading", { name, exact: true }).waitFor();
  page.inside = () => page.getByRole("heading", { name: "Your role" }).or(page.getByRole("heading", { name: "Home" })).or(page.getByText("Setup")).first().waitFor();
  return page;
}
const signIn = async (page, email, password) => { await page.getByLabel("Email", { exact: true }).fill(email); await page.getByLabel("Password").fill(password); await page.press("Sign in"); };
const link = (m) => m.text.match(/https?:\/\/\S+/)[0].replace(/^https?:\/\/[^/]+/, APP);
let failed = null;
try {
  const page = await visitor();
  await page.goto(`${APP}/login`);
  await page.shot("1-sign-in");
  await page.press("Reset password");
  await page.getByLabel("Email", { exact: true }).fill(ana.email);
  await page.shot("2-reset");
  await page.press("Send link");
  await page.getByText("a link is on its way").waitFor();
  await page.shot("3-sent");
  const [m] = await mails(ana.email, 1);
  assert.equal(m.from_name, "Flexmatica");
  assert.match(link(m), /\/password\?token=[\w-]+$/);
  await page.setContent(m.html);
  await page.shot("4-email");
  // Opening the link, as a mail program does to check it, doesn't use it up.
  await fetch(link(m));
  const phone = await visitor({ width: 390, height: 780 });
  await phone.goto(link(m));
  await phone.getByLabel("Password").fill("short");
  await phone.press("Save password");
  assert.equal(await phone.getByLabel("Password").evaluate((e) => e.validity.tooShort), true);
  await phone.getByLabel("Password").fill("a-brand-new-password");
  await phone.shot("5-new-password");
  await phone.press("Save password");
  await phone.inside();
  // Every other place that was signed in has to use the new password.
  const old = await fetch(`${AUTH_URL}/user`, { headers: { Authorization: `Bearer ${ana.token}`, apikey: KEY } });
  assert.equal(old.status, 403, "the earlier sign-in still works");

  await page.goto(link(m));
  await page.getByLabel("Password").fill("another-new-password");
  await page.press("Save password");
  await page.getByText("This link has expired or was already used.").waitFor();
  await page.shot("6-used");
  await page.getByRole("link", { name: "Request a new link" }).click();
  await page.title_("Password reset");
  await page.press("Sign in instead");
  await signIn(page, ana.email, "long-enough-password");
  await page.getByText("Incorrect email or password").waitFor();
  await signIn(page, ana.email, "a-brand-new-password");
  await page.inside();

  // Nobody's address: the same answer, and no email.
  const guess = await visitor();
  await guess.goto(`${APP}/login?reset`);
  await guess.getByLabel("Email", { exact: true }).fill("nobody@example.test");
  await guess.press("Send link");
  await guess.getByText("a link is on its way").waitFor();
  assert.equal((await mails("nobody@example.test", null)).length, 0);

  // An account that never opened its link gets a new one by signing in, and ends up on the page it wanted.
  const email = ana.email.replace("ana", "late");
  await fetch(`${AUTH_URL}/admin/users`, { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${SECRET}` }, body: JSON.stringify({ email, password: "long-enough-password", email_confirm: false }) });
  const late = await visitor();
  await late.goto(`${APP}/login`);
  await signIn(late, email, "long-enough-password");
  await late.getByText("Please open the link sent to").waitFor();
  const [c] = await mails(email, 1);
  await late.goto(link(c));
  await late.shot("7-confirm");
  await late.press("Confirm email");
  await late.inside();
  assert.deepEqual(errors, []);
  console.log("account walk ok");
} catch (e) {
  failed = e;
  console.error(e);
}
await browser.close();
if (failed) process.exitCode = 1;
