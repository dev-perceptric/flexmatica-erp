// Connecting ChatGPT, as the person sees it: sign in, the question, Settings, disconnect. node --env-file=.env.local dev/walk-assistant.mjs [folder for pictures]
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { createHash } from "node:crypto";
const { chromium } = createRequire(import.meta.url)("playwright");
const { AUTH_URL, REST_URL, SUPABASE_PUBLISHABLE_KEY: KEY } = process.env;
const APP = process.env.APP ?? "http://127.0.0.1:3000", dir = process.argv[2];
const email = `mia-${Date.now().toString(36)}@example.test`, password = "long-enough-password";
const head = { "Content-Type": "application/json", apikey: KEY };
const who = await (await fetch(`${AUTH_URL}/signup`, { method: "POST", headers: head, body: JSON.stringify({ email, password }) })).json();
const rpc = async (fn, body) => (await fetch(`${REST_URL}/rpc/${fn}`, { method: "POST", headers: { ...head, Authorization: `Bearer ${who.access_token}` }, body: JSON.stringify(body) })).json();
await rpc("create_workspace", { p_name: "Bright Search", p_timezone: "Europe/London" });
await rpc("create_workspace", { p_name: "Bright Search Northern Ireland and Scotland", p_timezone: "Europe/London" });

const browser = await chromium.launch();
const errors = [];
const context = await browser.newContext({ viewport: { width: 1280, height: 860 } });
const page = await context.newPage();
page.on("pageerror", (e) => errors.push(e.message));
page.on("console", (m) => m.type() === "error" && !/Failed to load resource/.test(m.text()) && errors.push(m.text()));
let landed = "";
await page.route("https://chatgpt.com/**", (r) => { landed = r.request().url(); return r.fulfill({ contentType: "text/html", body: "<title>ChatGPT</title>back" }); });
const shot = async (name) => { if (dir) { await page.waitForTimeout(350); await page.screenshot({ path: `${dir}/as-${name}.png`, fullPage: true }); } };
const wide = async (name) => assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${name} is wider than the screen`);
const verifier = "v".repeat(50);
const ask = new URLSearchParams({ client_id: "https://chatgpt.com/oauth/client.json", redirect_uri: "https://chatgpt.com/connector_platform_oauth_redirect", response_type: "code", code_challenge: createHash("sha256").update(verifier).digest("base64url"), code_challenge_method: "S256", state: "abc", resource: `${APP}/mcp` });

// Signed out: sign in first, and the request is still there after.
await page.goto(`${APP}/connect?${ask}`);
await page.getByRole("heading", { name: "Sign in" }).waitFor();
await page.getByLabel("Email", { exact: true }).fill(email);
await page.getByLabel("Password", { exact: true }).fill(password);
await page.getByRole("button", { name: "Sign in", exact: true }).click();
await page.getByRole("heading", { name: "ChatGPT access" }).waitFor();
await page.getByText("Bright Search", { exact: true }).waitFor();
await shot("1-ask");
await page.setViewportSize({ width: 360, height: 780 });
await page.getByLabel("Agency", { exact: true }).click();
await page.getByRole("option", { name: /Northern Ireland/ }).click();
await wide("the question");
await shot("2-ask-phone");
await page.setViewportSize({ width: 1280, height: 860 });
await page.getByRole("button", { name: "Cancel" }).click();
await page.waitForURL("https://chatgpt.com/**");
assert.equal(new URL(landed).searchParams.get("error"), "access_denied");
await page.goto(`${APP}/connect?${ask}`);
await page.getByRole("button", { name: "Allow" }).click();
await page.waitForURL("https://chatgpt.com/**");
const code = new URL(landed).searchParams.get("code");
assert.match(code, /^flex_code_/);
const keys = await (await fetch(`${APP}/api/token`, { method: "POST", body: new URLSearchParams({ grant_type: "authorization_code", code, code_verifier: verifier, client_id: ask.get("client_id"), redirect_uri: ask.get("redirect_uri") }) })).json();
assert.ok(keys.access_token);

// A request that isn't ChatGPT's goes nowhere.
landed = "";
await page.goto(`${APP}/connect?${new URLSearchParams({ ...Object.fromEntries(ask), redirect_uri: "https://evil.test/" })}`);
await page.getByText("This request is not valid").waitFor();
await shot("3-not-valid");

// Settings: the address, the connection, and its end. And a country where Stripe doesn't work.
await page.goto(`${APP}/settings/chatgpt`);
const box = page.getByRole("region", { name: "ChatGPT" });
await box.getByText(`${APP}/mcp`).waitFor();
await box.getByText(/^Connected .*, last used/).waitFor();
await shot("4-settings");
await page.getByRole("button", { name: "Agency", exact: true }).click();
await page.getByRole("region", { name: "Agency", exact: true }).getByLabel("Country").click();
await page.keyboard.type("vietn");
await page.keyboard.press("Enter");
await page.getByText("not available in Vietnam").waitFor();
await page.getByRole("region", { name: "Agency", exact: true }).scrollIntoViewIfNeeded();
await shot("5-country");
await page.setViewportSize({ width: 360, height: 780 });
await page.getByRole("button", { name: "ChatGPT", exact: true }).click();
await box.scrollIntoViewIfNeeded();
await wide("Settings");
await shot("6-settings-phone");
await box.getByRole("button", { name: /^Disconnect/ }).click();
await page.getByRole("button", { name: "Disconnect", exact: true }).click();
await box.getByText(/^Connected/).waitFor({ state: "detached" });
assert.equal((await fetch(`${APP}/mcp`, { method: "POST", headers: { Authorization: `Bearer ${keys.access_token}` } })).status, 401);
assert.deepEqual(errors, []);
await browser.close();
console.log("ok: ChatGPT connects, shows in Settings and disconnects");
