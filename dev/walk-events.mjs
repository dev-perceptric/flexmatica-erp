// Walks webhooks and Slack in a real browser: setting both up, tests, an address that fails, the list of deliveries and Home.
// Needs what npm run test:events needs. Run with: node --env-file=.env.local dev/walk-events.mjs <folder for screenshots>
import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import { createRequire } from "node:module";
import { hooks } from "./fake-hooks.mjs";
import { admin, ana, api, APP, card, client, connect, get, line, pay, post, rpc, signed, ws } from "../tests/live/kit.mjs";

const { chromium } = createRequire(import.meta.url)("playwright");
const out = process.argv[2] ?? "walk";
mkdirSync(out, { recursive: true });
const server = await hooks();
const browser = await chromium.launch();
const errors = [];
const page = await (await browser.newContext({ viewport: { width: 1280, height: 860 } })).newPage();
page.setDefaultTimeout(9000);
page.on("pageerror", (e) => errors.push(e.message));
// Saying no to an address is an answer, and the browser notes every one of those.
page.on("console", (m) => m.type() === "error" && !/favicon|api\/integrations/.test(m.location().url) && errors.push(`${m.text()} ${m.location().url}`));
const shot = async (name) => { await page.waitForTimeout(450); await page.screenshot({ path: `${out}/${name}.png` }); };
const small = async (name) => {
  await page.setViewportSize({ width: 360, height: 780 });
  await shot(`${name}-phone`);
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth && [...document.querySelectorAll("main")].every((m) => m.scrollWidth <= m.clientWidth + 1)), `${name} fits`);
  await page.setViewportSize({ width: 1280, height: 860 });
};
const button = (name) => page.getByRole("button", { name, exact: true });
const now = () => api(admin, "PATCH", `deliveries?workspace_id=eq.${ws}&state=eq.waiting`, { next_at: "2020-01-01T00:00:00Z" });
const until = async (check) => { for (let i = 0; i < 100; i++) { if (await check()) return; await page.waitForTimeout(100); } assert.fail("took too long"); };
let failed = null;
try {
  await connect();
  await page.goto(`${APP}/settings/integrations`);
  await page.getByLabel("Email", { exact: true }).fill(ana.email);
  await page.getByLabel("Password", { exact: true }).fill(ana.password ?? "long-enough-password");
  await button("Sign in").click();
  await page.getByRole("region", { name: "Slack" }).getByRole("button", { name: "Connect", exact: true }).waitFor();
  await shot("1-empty");
  await small("1-empty");

  // Slack: signing in, then the channel.
  await page.getByRole("region", { name: "Slack" }).getByRole("button", { name: "Connect", exact: true }).click();
  await page.waitForURL(/\/link\//);
  await page.locator("button").first().click();
  await page.getByText("Channel required").waitFor();
  assert.equal(new URL(page.url()).search, "", "the way back works once, so it isn't left in the address");
  await page.getByRole("button", { name: "Channel", exact: true }).or(page.getByLabel("Channel", { exact: true })).first().click();
  await page.getByRole("option", { name: "#sales" }).waitFor();
  await shot("2-channel");
  await page.getByRole("option", { name: "#sales" }).click();
  await shot("3-slack");
  await small("3-slack");
  await button("Save changes").click();
  await page.getByText("Active", { exact: true }).waitFor();
  await button("Send test").click();
  await page.getByText("Test delivered").waitFor();

  // A webhook: an address on this server's own network, then a real one.
  await button("New webhook").click();
  await page.getByLabel("Address", { exact: true }).fill("https://127.0.0.1/hook");
  await button("Create webhook").click();
  await page.getByText("This address is not on the public internet").waitFor();
  await shot("4-refused");
  await page.getByLabel("Address", { exact: true }).fill("https://hooks.test/hooks/catch/18244/b0xq2");
  await button("Create webhook").click();
  await page.getByText(/^whsec_/).waitFor();
  await page.getByRole("dialog").getByRole("button", { name: "Send test" }).click();
  await until(() => server.got.length);
  await page.getByText("Test delivered").first().waitFor();
  await shot("5-webhook");
  await small("5-webhook");
  await button("Done").click();

  // Things happen, and one address doesn't answer.
  assert.ok((await post("/api/integrations", { ws, step: "save", url: "https://hooks.test/crm", types: ["quote.signed", "client.added"] }, ana)).data.id);
  server.answers["/crm always"] = 500;
  for (const [i, name] of ["Summit Roofing", "Harbor Law", "Northwind Dental"].entries()) {
    const c = await client();
    await rpc(ana, "update_record", { p_type: "company", p_id: c.id, p_key: "name", p_value: name });
    await now();
    const q = await signed(c, { lines: [line({ price: 120000 + i * 15500 })] });
    if (i) {
      await card((await pay(q, { way: "card" })).data.url, "4242424242424242");
      await post(`/api/pay/${q.token}`, { check: true });
    }
  }
  await until(async () => (await get(`deliveries?workspace_id=eq.${ws}&state=eq.waiting&tries=eq.0&select=id`)).length === 0);
  const crm = (await get("hooks?url=eq.https://hooks.test/crm&select=id"))[0].id;
  await api(admin, "PATCH", `deliveries?hook_id=eq.${crm}&state=eq.waiting`, { tries: 9, next_at: "2020-01-01T00:00:00Z" });
  await until(async () => (await get(`hooks?id=eq.${crm}&select=problem`))[0].problem);
  await page.reload();
  await page.getByText("Turned off").waitFor();
  await page.waitForTimeout(400);
  await page.screenshot({ path: `${out}/6-set-up.png`, fullPage: true });
  await page.getByRole("heading", { name: "Deliveries" }).scrollIntoViewIfNeeded();
  await shot("6-set-up");
  await small("6-set-up");
  await button("Actions for hooks.test").last().click();
  await shot("7-menu");
  await page.keyboard.press("Escape");

  await button("View all deliveries").click();
  await page.getByText("Client added").first().waitFor();
  await shot("8-deliveries");
  await small("8-deliveries");
  await page.getByText("Failed", { exact: true }).first().click();
  await page.waitForTimeout(300);
  await page.locator("table tbody tr").filter({ hasText: "Failed" }).first().getByText(/Quote signed|Client added/).click();
  await page.getByRole("dialog").getByText("Sent to").waitFor();
  await shot("9-delivery");
  await small("9-delivery");
  await page.keyboard.press("Escape");

  await page.goto(`${APP}/`);
  await page.getByText("Not delivering").waitFor();
  await shot("10-home");
  await small("10-home");
} catch (e) {
  failed = e;
  await page.screenshot({ path: `${out}/failed.png` });
}
await browser.close();
await server.stop();
if (failed) throw failed;
assert.deepEqual(errors, []);
console.log("Webhooks and Slack work");
