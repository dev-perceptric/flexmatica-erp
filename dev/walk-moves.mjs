// Walks moving existing clients in, in a real browser: a sheet with strange titles, the rows to fix, and a client's yes on a phone.
// Needs what npm run test:pay needs. Run with:
// node --env-file=.env.local dev/walk-moves.mjs <folder for screenshots>
import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import { createRequire } from "node:module";
import { admin, ana, api, APP, client, connect, fake, get, paid, rpc } from "../tests/live/kit.mjs";

const { chromium } = createRequire(import.meta.url)("playwright");
const out = process.argv[2] ?? "walk";
mkdirSync(out, { recursive: true });
const browser = await chromium.launch();
const errors = [];
const watch = (p, who) => {
  p.setDefaultTimeout(8000);
  p.on("pageerror", (e) => errors.push(`${who}: ${e.message}`));
  p.on("console", (m) => m.type() === "error" && !/favicon/.test(m.location().url) && errors.push(`${who}: ${m.text()} ${m.location().url}`));
  return p;
};
const desk = await browser.newContext({ viewport: { width: 1280, height: 860 }, permissions: ["clipboard-read", "clipboard-write"] });
const page = watch(await desk.newPage(), "agency");
const phone = watch(await (await browser.newContext({ viewport: { width: 360, height: 780 } })).newPage(), "client");
const shot = async (p, name) => { await p.waitForTimeout(450); await p.screenshot({ path: `${out}/${name}.png` }); };
const fits = async (p, what) => assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth && [...document.querySelectorAll("main")].every((m) => m.scrollWidth <= m.clientWidth + 1)), `${what} fits`);
/** The same page at phone width. */
const small = async (name) => { await page.setViewportSize({ width: 360, height: 780 }); await shot(page, `${name}-phone`); await fits(page, name); await page.setViewportSize({ width: 1280, height: 860 }); };
const button = (name, p = page) => p.getByRole("button", { name, exact: true });
const NAMES = [["Harbor Law", "Dana Reyes"], ["Northwind Dental", "Sam Okafor"], ["Summit Roofing", "Lee Martin"], ["Blue Fern Yoga", "Ira Fox"], ["Oak & Iron Kitchens", "Noor Haddad"], ["Cedar Point Physiotherapy and Sports Rehabilitation", "Alexandria Montgomery"], ["Lumen Studio", "Kai Berg"], ["Pike Street Coffee", "Mel Tran"], ["Granite Fitness", "Jo Park"], ["Elm & Co Realty", "Robin Vale"]];
const soon = (n) => new Date(Date.now() + n * 86_400_000);
const us = (d) => d.toLocaleDateString("en-US", { timeZone: "UTC" });
const mail = (i) => `m${i}-${crypto.randomUUID().slice(0, 6)}@example.test`;
let failed = null;
try {
  await connect();
  await fake({ saved: null, hold: false, broken: false });
  // One of them already pays the agency here.
  const c = await client();
  await rpc(ana, "update_record", { p_type: "company", p_id: c.id, p_key: "name", p_value: "Granite Fitness" });
  await paid(c, {});
  await page.goto(`${APP}/login`);
  await page.getByLabel("Email", { exact: true }).fill(ana.email);
  await page.getByLabel("Password").fill("long-enough-password");
  await page.keyboard.press("Enter");
  await page.getByRole("link", { name: "Clients" }).click();
  await page.getByText("Granite Fitness").first().waitFor();
  await page.goto(`${APP}/clients/moves`);
  await page.getByText("No moved clients").waitFor();
  await shot(page, "1-none");
  await button("Move clients in").last().click();
  await page.waitForURL(/moves\/new$/);
  await page.getByText("Client spreadsheet").waitFor();
  await shot(page, "2-start");
  await small("2-start");
  // Titles nobody knows: the columns are asked for. An old file, a wrong address, an old day and a second service.
  const rows = [["Account", "Lead", "Reach", "Work", "Fee", "Bills"], ...NAMES.map(([n, p], i) => [n, p, i === 2 ? "lee at summit" : mail(i), i % 3 ? "SEO retainer" : "Social media", `$${(900 + i * 215).toLocaleString("en-US")}.00`, i === 4 ? "" : us(soon(i === 1 ? -9 : 6 + i))])];
  rows.splice(2, 0, ["", "", "", "Google Ads", "$450.00", ""]);
  await page.getByLabel("Client file").setInputFiles({ name: "clients.csv", mimeType: "text/csv", buffer: Buffer.from(rows.map((r) => r.map((x) => `"${x}"`).join(",")).join("\n")) });
  // Found by what's in them. One is taken away and given back.
  await button("Edit").click();
  const pick = page.getByLabel("Column for next payment");
  await pick.click();
  await page.getByRole("option", { name: "None", exact: true }).click();
  await page.getByText("Columns required").waitFor();
  await shot(page, "3-columns");
  await small("3-columns");
  await pick.click();
  await page.getByRole("option", { name: "Bills", exact: true }).click();
  await button("Done").click();
  await page.getByText("7 of 10 included").waitFor();
  await shot(page, "4-review");
  await small("4-review");
  await page.getByText("To review", { exact: false }).first().click();
  await shot(page, "5-to-review");
  await page.getByRole("button", { name: "Edit Summit Roofing" }).click();
  await page.getByRole("dialog").getByLabel("Email", { exact: true }).fill(mail(2));
  await shot(page, "6-edit");
  await small("6-edit");
  await button("Save and next").click();
  await page.getByRole("dialog").getByLabel("Next payment").click();
  await shot(page, "7-day");
  // The 28th of next month is always ahead.
  await button("Next month").click();
  await page.getByRole("button", { name: /28/ }).last().click();
  await shot(page, "7-day-picked");
  await page.getByRole("dialog").getByRole("button", { name: "Save", exact: true }).click();
  await page.getByText("9 clients", { exact: true }).waitFor();
  await page.getByText("All", { exact: true }).first().click();
  await page.getByRole("button", { name: "Client page of Harbor Law" }).click();
  await page.getByRole("dialog").getByText("Harbor Law").first().waitFor();
  await shot(page, "8-preview");
  await small("8-preview");
  await page.getByRole("dialog").getByRole("button", { name: "Done" }).click();
  await button("Send invitations").click();
  await shot(page, "9-confirm");
  await page.getByRole("dialog").getByRole("button", { name: "Send invitations" }).click();
  await page.waitForURL(/clients\/moves$/);
  await button("Remind 9 pending").waitFor();

  // One confirms on a phone and adds a card, one asks for a change.
  const all = await get("moves?select=quote_id,companies(id,name),quotes(token)");
  const of = (name) => all.find((m) => m.companies.name === name);
  await phone.goto(`${APP}/q/${of("Harbor Law").quotes.token}`);
  await button("Confirm and add card", phone).waitFor();
  await shot(phone, "10-client");
  await phone.screenshot({ path: `${out}/10-client-full.png`, fullPage: true });
  await fits(phone, "client page");
  await phone.setViewportSize({ width: 1280, height: 860 });
  await shot(phone, "10-client-desk");
  await phone.setViewportSize({ width: 360, height: 780 });
  await phone.getByLabel("Full name").fill("Dana Reyes");
  await phone.getByRole("checkbox").first().click();
  await shot(phone, "11-client-filled");
  await button("Confirm and add card", phone).click();
  await phone.getByLabel("Card number").fill("4242424242424242");
  await button("Save card", phone).click();
  await phone.waitForURL(/\/q\//);
  await phone.getByText("Payment method saved").first().waitFor();
  await shot(phone, "12-client-done");
  await fits(phone, "client page, done");
  await phone.goto(`${APP}/q/${of("Blue Fern Yoga").quotes.token}`);
  await button("Request a change", phone).click();
  await phone.locator("textarea").fill("The monthly price is $1,400 since June.");
  await shot(phone, "13-client-change");
  await phone.getByRole("button", { name: /^(Send|Send request|Request change|Request a change)$/ }).last().click();
  await phone.waitForTimeout(700);
  await shot(phone, "14-client-change-sent");

  await page.reload();
  await page.getByText("Change requested").first().waitFor();
  await shot(page, "15-moves");
  await small("15-moves");
  await page.goto(`${APP}/clients/moves/${of("Harbor Law").quote_id}`);
  await page.getByText("Old payment still active").waitFor();
  await shot(page, "16-confirmed");
  await small("16-confirmed");
  await page.goto(`${APP}/quotes/${of("Blue Fern Yoga").quote_id}`);
  await page.waitForURL(/clients\/moves\//);
  await page.getByText("Requested change").waitFor();
  await shot(page, "17-change");
  await small("17-change");
  await button("Edit").click();
  await shot(page, "18-change-edit");
  await button("Send new version").click();
  await page.getByText("Invited", { exact: true }).first().waitFor();
  await shot(page, "19-new-version");
  await page.goto(`${APP}/clients/${of("Harbor Law").companies.id}`);
  await page.getByText("Current services").first().waitFor();
  await shot(page, "20-client-record");
  await api(admin, "PATCH", `quotes?id=eq.${of("Oak & Iron Kitchens").quote_id}`, { sent_at: soon(-3).toISOString() });
  await page.goto(`${APP}/`);
  await page.getByText("Old payment active").first().waitFor();
  await shot(page, "21-home");
  await small("21-home");
  await page.getByText("Old payment active").first().click();
  await page.goto(`${APP}/clients/moves?view=old`);
  await page.getByText("Harbor Law").first().waitFor();
  await shot(page, "22-old");
} catch (e) {
  failed = e;
  await shot(page, "failed").catch(() => {});
  await shot(phone, "failed-client").catch(() => {});
}
await browser.close();
if (failed) throw failed;
assert.deepEqual(errors, []);
console.log("Moving clients in works");
