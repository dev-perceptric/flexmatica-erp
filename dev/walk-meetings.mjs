// Walks meetings in a real browser: a first visit, availability, a new type, a visitor in Tokyo booking on a phone, moving and
// cancelling, someone being faster, and the finished call turning into a quote. Needs the app, the local services, nothing else.
// Run with: node --env-file=.env.local dev/walk-meetings.mjs <folder for screenshots>
import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import { createRequire } from "node:module";
import { admin, ana, api, APP, ws } from "../tests/live/kit.mjs";

const { chromium, devices } = createRequire(import.meta.url)("playwright");
const out = process.argv[2] ?? "walk";
mkdirSync(out, { recursive: true });
const browser = await chromium.launch();
const errors = [];
const watch = async (context) => {
  const p = await context.newPage();
  p.setDefaultTimeout(8000);
  p.on("pageerror", (e) => errors.push(e.message));
  // A refused booking is a 409 the page shows in words.
  p.on("console", (m) => m.type() === "error" && !/favicon/.test(m.location().url) && !/409/.test(m.text()) && errors.push(`${m.text()} ${m.location().url}`));
  return p;
};
const page = await watch(await browser.newContext({ viewport: { width: 1280, height: 860 }, timezoneId: "America/New_York", permissions: ["clipboard-read", "clipboard-write"] }));
// New addresses every run, because the daily limit remembers the last one.
const net = `2001:db8:${Math.floor(Math.random() * 65536).toString(16)}:${Math.floor(Math.random() * 65536).toString(16)}::`;
let ip = 0;
const guest = async (more = {}) => watch(await browser.newContext({ viewport: { width: 1280, height: 860 }, timezoneId: "Asia/Tokyo", extraHTTPHeaders: { "X-Forwarded-For": `${net}${++ip}` }, ...more }));
const shot = async (p, name) => { await p.waitForTimeout(450); await p.screenshot({ path: `${out}/${name}.png` }); };
const fits = async (p, what) => assert.deepEqual(await p.evaluate(() => [...document.querySelectorAll("main *")].filter((e) => { const r = e.getBoundingClientRect(); return r.width && r.right > innerWidth + 1 && !e.parentElement.closest(".overflow-x-auto"); }).map((e) => e.outerHTML.slice(0, 90))), [], what);
const clip = () => page.evaluate(() => navigator.clipboard.readText());
const button = (p, name) => p.getByRole("button", { name, exact: true });
const set = async (path, body) => { const r = await api(admin, "PATCH", path, body); assert.ok(r.ok, JSON.stringify(r.data)); };
const times = (p) => p.getByRole("region", { name: "Times" }).getByRole("button");
/** Opens a later day, so what is left of today doesn't matter. */
const later = async (p, nth = 1) => {
  const days = p.getByRole("group", { name: "Days" }).locator("button:enabled");
  await days.first().waitFor();
  // Near the end of a month, the next one has them.
  if ((await days.count()) <= nth) { await p.getByRole("button", { name: "Next month" }).click(); await p.waitForTimeout(400); }
  await days.nth(nth).click();
};
async function book(p, link, who, nth = 0) {
  await p.goto(link);
  await later(p);
  const t = times(p).nth(nth);
  const words = await t.innerText();
  await t.click();
  for (const [label, v] of Object.entries(who)) await p.getByLabel(label, { exact: true }).fill(v);
  return words;
}
let failed = null;
try {
  await api(admin, "PATCH", `workspaces?id=eq.${ws}`, { name: "Bright Search Agency" });
  await page.goto(`${APP}/login`);
  await page.getByLabel("Email", { exact: true }).fill(ana.email);
  await page.getByLabel("Password").fill("long-enough-password");
  await page.keyboard.press("Enter");
  const setup = page.getByRole("region", { name: "Setup" });
  await setup.getByText("0 of 6").waitFor();
  await setup.getByRole("button", { name: "Set", exact: true }).click();

  // Availability: a lunch break on Monday, a day off, longer notice.
  await page.waitForURL("**/meetings/availability");
  await button(page, "Confirm availability").waitFor();
  await button(page, "Add hours, Monday").click();
  await page.getByRole("switch", { name: "Saturday" }).click();
  await button(page, "Add day").click();
  await page.getByRole("dialog", { name: "Day off" }).getByRole("button", { name: "In 2 weeks" }).click();
  await shot(page, "1-availability");
  await button(page, "Save changes").click();
  await button(page, "Save changes").waitFor({ state: "detached" });
  assert.equal(await button(page, "Confirm availability").count(), 0);
  await page.reload();
  await page.getByRole("switch", { name: "Saturday", checked: true }).waitFor();
  // Hours that can't be are refused in words.
  await page.goto(`${APP}/meetings`);
  await page.getByText("No upcoming meetings").waitFor();
  await shot(page, "2-empty");

  // A second type, with a video link.
  await page.getByRole("button", { name: "Meeting types" }).click();
  await button(page, "New meeting type").click();
  const form = page.getByRole("dialog");
  await form.getByLabel("Name").fill("Strategy session");
  await form.getByRole("radio", { name: "60 min" }).click();
  await form.getByRole("radio", { name: "Video call" }).click();
  await form.getByRole("button", { name: "Save" }).click();
  await form.getByText("Video link starting with https:// required").waitFor();
  await form.getByLabel("Video link").fill("https://meet.example.com/bright-search");
  await form.getByLabel("Description").fill("A look at your rankings, your competitors and the first 90 days.");
  await shot(page, "3-type");
  await form.getByRole("button", { name: "Save" }).click();
  await form.waitFor({ state: "detached" });
  await button(page, "Copy link, Strategy session").click();
  const video = await clip();
  assert.match(video, /\/book\/bright-search-agency-strategy-session(-\d{4})?$/);
  await shot(page, "4-types");
  await button(page, "Copy booking link").click();
  const link = await clip();
  // The agency's own look at its page.
  await page.goto(link);
  await times(page).first().click();
  await page.getByText("Client view.").waitFor();
  assert.ok(await button(page, "Confirm meeting").isDisabled());

  // A visitor in Tokyo.
  const v = await guest();
  await v.goto(video);
  await v.getByText("Asia/Tokyo").waitFor();
  await shot(v, "5-times");
  await fits(v, "times");
  const at = await book(v, video, { "Full name": "Maya Ito", "Email address": "maya@harborlaw.test", Company: "Harbor Law Group", Notes: "We lost traffic after moving the site." }, 1);
  await shot(v, "6-details");
  await v.goBack();
  await times(v).first().waitFor();
  await v.goForward();
  assert.equal(await v.getByLabel("Full name").inputValue(), "Maya Ito", "back and forward keep what was typed");
  await button(v, "Confirm meeting").click();
  await v.getByRole("heading", { name: "Meeting confirmed" }).waitFor();
  assert.ok((await v.locator("main").innerText()).includes(`${at} to`));
  await v.getByRole("link", { name: "https://meet.example.com/bright-search" }).waitFor();
  assert.match(await v.getByRole("link", { name: "Google Calendar" }).getAttribute("href"), /dates=\d{8}T\d{6}Z/);
  await shot(v, "7-confirmed");
  // It moves.
  await button(v, "Reschedule").click();
  // In Tokyo, a Monday of New York's hours only starts at night. The day after has all of them.
  await later(v, 2);
  await times(v).nth(3).click();
  await shot(v, "8-move");
  await button(v, "Confirm").click();
  await v.getByText("New time confirmed.").waitFor();

  // A phone, and someone faster: what was typed stays.
  const phone = await guest({ ...devices["iPhone SE"], defaultBrowserType: undefined, viewport: { width: 320, height: 640 }, timezoneId: "Europe/London" });
  const slow = { "Full name": "Omar Haddad", "Email address": "omar.haddad@gmail.com", "Phone number": "+44 20 7946 0958" };
  await phone.goto(link);
  await times(phone).first().waitFor();
  await shot(phone, "9-phone");
  await fits(phone, "phone times");
  const lost = await book(phone, link, slow);
  await fits(phone, "phone details");
  const fast = await guest({ timezoneId: "Europe/London" });
  assert.equal(await book(fast, link, { "Full name": "Ida Berg", "Email address": "ida@nordbakery.test", "Phone number": "+46 8 123 456", Company: "Nord Bakery" }), lost);
  await button(fast, "Confirm meeting").click();
  await fast.getByRole("heading", { name: "Meeting confirmed" }).waitFor();
  await button(phone, "Confirm meeting").click();
  await phone.getByText("This time is no longer available").waitFor();
  await shot(phone, "10-taken");
  await times(phone).first().click();
  assert.equal(await phone.getByLabel("Full name").inputValue(), "Omar Haddad");
  await shot(phone, "11-phone-details");
  await button(phone, "Confirm meeting").click();
  await phone.getByRole("heading", { name: "Meeting confirmed" }).waitFor();
  await shot(phone, "12-phone-confirmed");
  await fits(phone, "phone confirmed");
  await button(phone, "Cancel meeting").click();
  await phone.getByRole("dialog").getByRole("button", { name: "Cancel meeting" }).click();
  await phone.getByRole("heading", { name: "Meeting cancelled" }).waitFor();
  await shot(phone, "13-cancelled");

  // The agency sees them.
  await page.goto(`${APP}/meetings`);
  await page.getByText("Maya Ito").waitFor();
  await page.getByText("Ida Berg").waitFor();
  assert.equal(await page.getByText("Omar Haddad").count(), 0);
  await shot(page, "14-meetings");
  await fits(page, "meetings");
  await page.getByRole("link", { name: "Harbor Law Group" }).click();
  await page.getByText("Strategy session:").waitFor();
  await page.getByText("booked by").first().waitFor();
  await shot(page, "15-client");

  // Today's meeting and a finished one.
  const near = (h) => ({ start_at: new Date(Date.now() + h * 36e5).toISOString(), end_at: new Date(Date.now() + (h + 0.5) * 36e5).toISOString(), free_at: new Date(Date.now() + (h + 0.5) * 36e5).toISOString() });
  await set("meetings?email=eq.ida@nordbakery.test", near(-0.1));
  await set("meetings?email=eq.maya@harborlaw.test", near(-3));
  await page.goto(APP);
  await page.getByRole("region", { name: "Today's meetings" }).getByText("Ida Berg").waitFor();
  await page.getByText("Meeting complete").waitFor();
  await shot(page, "16-home");
  await fits(page, "home");
  await button(page, "New quote, Harbor Law Group").click();
  await page.waitForURL("**/quotes/*");
  await page.getByText("Harbor Law Group").first().waitFor();
  await page.goto(APP);
  await page.getByRole("region", { name: "Today's meetings" }).waitFor();
  assert.equal(await page.getByText("Meeting complete").count(), 0, "it leaves once there is a quote");
  await page.goto(`${APP}/meetings`);
  await page.getByRole("radio", { name: "Past" }).click();
  await page.getByText("Maya Ito").waitFor();
  await button(page, "Actions, Maya Ito").click();
  await page.getByRole("menuitem", { name: "No-show" }).click();
  await page.getByText("No-show", { exact: true }).waitFor();
  await shot(page, "17-past");

  // The team's side on a phone.
  await page.setViewportSize({ width: 390, height: 844 });
  for (const [path, seen] of [["meetings", "Ida Berg"], ["meetings/types", "Strategy session"], ["meetings/availability", "Booking rules"]]) {
    await page.goto(`${APP}/${path}`);
    await page.getByText(seen).first().waitFor();
    await shot(page, `18-phone-${path.split("/")[1] ?? "list"}`);
    await fits(page, path);
  }
  // A dead link says so.
  await v.goto(`${APP}/book/nothing-here`);
  await v.getByText("Booking unavailable").waitFor();
} catch (e) {
  failed = e;
  for (const c of browser.contexts()) for (const p of c.pages()) await p.screenshot({ path: `${out}/failed-${browser.contexts().indexOf(c)}.png` }).catch(() => {});
}
await browser.close();
if (failed) throw failed;
assert.deepEqual(errors, []);
console.log("Meetings walk passed");
