// Connecting QuickBooks and Xero, as an owner and an admin see it. node --env-file=.env.local dev/walk-accounting.mjs [folder for pictures]
import assert from "node:assert/strict";
import { createRequire } from "node:module";
const { chromium } = createRequire(import.meta.url)("playwright");
const { AUTH_URL, REST_URL, SUPABASE_PUBLISHABLE_KEY: KEY, SUPABASE_SECRET_KEY: SECRET, COMPOSIO_API } = process.env;
const APP = process.env.APP ?? "http://127.0.0.1:3000", dir = process.argv[2], run = Date.now().toString(36);
const password = "long-enough-password", head = { "Content-Type": "application/json", apikey: KEY };
const person = async (name) => (await fetch(`${AUTH_URL}/signup`, { method: "POST", headers: head, body: JSON.stringify({ email: `${name}-${run}@example.test`, password }) })).json();
const rpc = async (who, fn, body) => (await fetch(`${REST_URL}/rpc/${fn}`, { method: "POST", headers: { ...head, Authorization: `Bearer ${who.access_token}` }, body: JSON.stringify(body) })).json();
const [mia, kim] = await Promise.all([person("mia"), person("kim")]);
const ws = await rpc(mia, "create_workspace", { p_name: "Bright Search", p_timezone: "Europe/London" });
await rpc(kim, "invite_accept", { p_token: await rpc(mia, "invite_create", { p_ws: ws, p_email: kim.user.email, p_role: "admin" }) });

const browser = await chromium.launch();
const errors = [];
async function open(who, width = 1280) {
  const page = await (await browser.newContext({ viewport: { width, height: 800 }, deviceScaleFactor: 2 })).newPage();
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => m.type() === "error" && !/Failed to load resource/.test(m.text()) && errors.push(m.text()));
  await page.goto(`${APP}/settings/accounting`);
  await page.getByLabel("Email", { exact: true }).fill(who.user.email);
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await page.getByRole("region", { name: "Accounting" }).waitFor();
  return page;
}
const page = await open(mia);
const box = page.getByRole("region", { name: "Accounting" });
const shot = async (name, p = page) => { if (dir) { await p.waitForTimeout(350); await p.screenshot({ path: `${dir}/ac-${name}.png` }); } };
const connect = async (app, how) => {
  await box.getByRole("listitem").filter({ hasText: app }).getByRole("button", { name: "Connect" }).click();
  await page.getByRole("button", { name: how, exact: true }).click();
  await page.waitForURL(`${APP}/settings/accounting`);
};
const disconnect = async () => {
  await box.getByRole("button", { name: "Disconnect" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Disconnect" }).click();
  await box.getByText("QuickBooks Online").waitFor();
  await box.getByRole("button", { name: "Connect" }).first().waitFor();
};

await box.getByText("Xero").waitFor();
await shot("1-none");
await connect("Xero", "Cancel");
await box.getByText("Xero wasn't connected").waitFor();
await shot("2-cancelled");
await connect("QuickBooks", "Allow");
await box.getByText("Bright Search LLC").waitFor();
await box.getByText("Connected", { exact: true }).first().waitFor();
await shot("3-quickbooks");
await disconnect();
await connect("Xero", "Allow two organizations");
await box.getByText("Organization required").waitFor();
await box.getByLabel("Organization").click();
await shot("4-choose");
await page.getByRole("option", { name: "Bright Search Ireland" }).click();
await box.getByRole("button", { name: "Save" }).click();
await box.getByText("Bright Search Ireland").waitFor();

// An admin sees it and can't change it.
const other = await open(kim, 360);
await other.getByText("Bright Search Ireland").waitFor();
assert.equal(await other.getByRole("region", { name: "Accounting" }).getByRole("button").count(), 0);
assert.ok(await other.evaluate(() => document.documentElement.scrollWidth <= innerWidth), "wider than a phone");
await shot("5-admin-phone", other);

// It ended at Xero: the next look finds out.
const [{ account }] = await (await fetch(`${REST_URL}/accounting_connections?workspace_id=eq.${ws}`, { method: "PATCH", headers: { ...head, apikey: SECRET, Authorization: `Bearer ${SECRET}`, Prefer: "return=representation" }, body: JSON.stringify({ checked_at: "2020-01-01T00:00:00Z" }) })).json();
await fetch(`${COMPOSIO_API}/_test`, { method: "POST", body: JSON.stringify({ account, status: "EXPIRED" }) });
await page.reload();
await box.getByText("Sign-in expired").waitFor();
await page.setViewportSize({ width: 360, height: 780 });
assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), "wider than a phone");
await shot("6-expired-phone");
await box.getByRole("button", { name: "Reconnect" }).click();
await page.getByRole("button", { name: "Allow two organizations" }).click();
await page.waitForURL(`${APP}/settings/accounting`);
await box.getByText("Bright Search Ireland").waitFor();
await box.getByText("Connected", { exact: true }).first().waitFor();
await disconnect();
assert.deepEqual(errors, []);
await browser.close();
console.log("ok: QuickBooks and Xero connect, expire, reconnect and disconnect");
