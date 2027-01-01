// Emails against the real database and server, with a stand-in for Claritia: who gets which, once, what stops them, and what
// happens when sending fails. Needs the app, npm run stripe and npm run mail. Run with: npm run test:mail
import assert from "node:assert/strict";
import { test } from "node:test";
import { admin, ana, api, APP, ben, card, check, client, connect, fake, get, inbox, job, mailJob, mails, MONTH, paid, pay, person, post, rpc, signed, today, ws } from "./kit.mjs";

await connect();
const DAY = 86_400_000;
const list = async (filter) => (await api(admin, "GET", `emails?${filter}&order=created_at`)).data;
const set = async (path, body) => { const r = await api(admin, "PATCH", path, body); assert.ok(r.ok, JSON.stringify(r.data)); };
const claritia = async (body) => (await fetch(`${process.env.CLARITIA_API}/_test`, { method: "POST", body: JSON.stringify(body) })).json();
const mailOf = async (c) => (await api(admin, "GET", `contacts?id=eq.${c.who}&select=email`)).data[0].email;
/** `days` from now at an hour in New York, whatever the season. */
const at = (days, hour = 12) => {
  const day = new Date(Date.parse(`${today()}T00:00:00Z`) + days * DAY).toISOString().slice(0, 10);
  const away = Number(new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", hour: "numeric", hourCycle: "h23" }).format(new Date(`${day}T17:00:00Z`)));
  return new Date(Date.parse(`${day}T00:00:00Z`) + (hour + 17 - away) * 3_600_000).toISOString();
};
async function sent(more = {}) {
  const c = await client();
  const q = (await api(ana, "POST", "quotes?select=id,token,number", { workspace_id: ws, company_id: c.id, contact_id: c.who, title: "SEO retainer", lines: MONTH, ...more })).data[0];
  const r = await rpc(ana, "quote_send", { p_id: q.id });
  assert.ok(r.ok, JSON.stringify(r.data));
  return { c, q, to: await mailOf(c) };
}
const file = (m, name) => { const a = m.attachments?.find((x) => x.filename === name); assert.ok(a, `${m.subject}: no ${name}`); return Buffer.from(a.content, "base64"); };
const unfold = (b) => b.toString().replace(/\r\n /g, "");
const team = async (subject) => (await mails(ana.email, null)).filter((m) => m.subject.includes(subject));
/** A client who pays, and how many emails they have by then: a quote signed within seconds is never emailed. */
async function buyer(more) {
  const c = await client();
  const q = await paid(c, more);
  const to = await mailOf(c);
  return { c, q, to, n: (await mails(to, null)).length };
}

test("a sent quote is emailed once, from the agency, with answers going to the sender", async () => {
  const { q, to } = await sent({ title: "SEO & <b>more</b>", intro: "Hello <script>alert(1)</script>\nSecond line" });
  await Promise.all(Array.from({ length: 6 }, () => mailJob()));
  const [m] = await mails(to, 1);
  assert.equal(m.from_name, "Agency A");
  assert.equal(m.reply_to, ana.email);
  assert.equal(m.subject, "Quote from Agency A: SEO & <b>more</b>");
  assert.ok(m.html.includes(`${APP}/q/${q.token}`) && m.text.includes(`${APP}/q/${q.token}`));
  assert.ok(!m.html.includes("<script>") && m.html.includes("&lt;script&gt;") && m.html.includes("SEO &amp; &lt;b&gt;more"));
  assert.match(m.text, /Monthly total: \$1,800\.00/);
});

test("a quote with packages names them all without a total, and the picked one once it's signed and paid", async () => {
  const own = (id, name, price) => ({ ...MONTH[0], id, name, price, package: id, optional: true });
  const packages = [["b", "Basic"], ["s", "Standard"]].map(([id, name]) => ({ id, name, text: "", best: id === "s" }));
  const { q, to, c } = await sent({ lines: [own("b", "Small", 100000), own("s", "Big", 200000)], packages });
  const [m] = await mails(to, 1);
  assert.match(m.text, /Packages: Basic, Standard/);
  assert.doesNotMatch(m.text, /total|\$/i);
  const { statement } = (await rpc(null, "pay_preview", { p_token: q.token, p_picked: ["b"] })).data;
  assert.ok((await rpc(null, "quote_sign", { p_token: q.token, p_version: 1, p_name: "Ana Ruiz", p_picked: ["b"], p_consent: statement })).ok);
  const { data } = await pay(q);
  await card(data.url, "4242424242424242");
  assert.equal(await check(q), "paid");
  const done = (await mails(await mailOf(c), null)).find((x) => /Payment confirmation/.test(x.subject));
  assert.match(done.text, /Package: Basic/);
  assert.match(done.text, /Payment: \$1,000\.00/);
  assert.equal(done.attachments.length, 2);
});

test("an edited quote is sent as an updated one, and a withdrawn one isn't sent at all", async () => {
  const { q, to } = await sent();
  await mails(to, 1);
  await rpc(ana, "quote_reopen", { p_id: q.id });
  await rpc(ana, "quote_send", { p_id: q.id });
  assert.match((await mails(to, 2))[1].subject, /^Updated quote from Agency A/);
  await claritia({ to, next: ["down"] });
  await rpc(ana, "quote_reopen", { p_id: q.id });
  await rpc(ana, "quote_send", { p_id: q.id });
  await mails(to, 2);
  await rpc(ana, "quote_reopen", { p_id: q.id });
  await set(`emails?quote_id=eq.${q.id}&state=eq.waiting`, { due_at: new Date().toISOString() });
  await mails(to, 2);
  assert.deepEqual((await list(`quote_id=eq.${q.id}`)).map((e) => e.state), ["sent", "sent", "skipped"]);
});

test("paying sends the signed copy to both sides, and Stripe sends no second receipt", async () => {
  const { q, to } = await buyer();
  const all = await mails(to, null);
  const m = all.find((x) => /Payment confirmation/.test(x.subject));
  assert.equal(file(m, `signed-quote-${q.number}.pdf`).subarray(0, 4).toString(), "%PDF");
  assert.equal(m.attachments.length, 2);
  assert.match(m.text, /Payment: \$2,300\.00/);
  const [mine] = await team(`Quote ${q.number} signed`);
  assert.equal(mine.from_name, "Flexmatica");
  assert.equal(file(mine, `signed-quote-${q.number}.pdf`).subarray(0, 4).toString(), "%PDF");
});

test("a decline reaches the sender with its reason, and ends the reminders", async () => {
  const { q, to } = await sent();
  await rpc(null, "quote_decline", { p_token: q.token, p_version: 1, p_reason: "Budget moved" });
  const [m] = await team(`Quote ${q.number} declined`);
  assert.match(m.text, /Budget moved/);
  assert.equal(m.reply_to, to);
  // The quote itself went out only if it was faster than the answer.
  const before = (await inbox(to)).length;
  await mails(to, before, at(4));
});

test("reminders: 3 days unopened, 3 days unsigned, the day before expiry, in working hours, never two in a day", async () => {
  const { q, to } = await sent();
  await mails(to, 1);
  await mails(to, 1, at(2));
  await mails(to, 1, at(3.5 | 0, 23));
  assert.match((await mails(to, 2, at(4, 10)))[1].subject, /^Reminder: quote from Agency A/);
  await mails(to, 2, at(4, 16));
  await mails(to, 2, at(6));
  await rpc(null, "quote_seen", { p_token: q.token });
  await mails(to, 3, at(7));
  await mails(to, 3, at(9));
  assert.match((await mails(to, 4, at(29)))[3].subject, /^Quote expiring tomorrow/);
  await mails(to, 4, at(30));
  await mails(to, 4, at(31));
});

test("reminders can be turned off, by hand they still go, and not twice in an hour", async () => {
  const { q, to } = await sent();
  await mails(to, 1);
  await set(`workspaces?id=eq.${ws}`, { reminders: false });
  await mails(to, 1, at(4));
  await set(`workspaces?id=eq.${ws}`, { reminders: true });
  assert.match((await rpc(ana, "quote_remind", { p_id: q.id })).data.message, /within the last hour/);
  await set(`emails?quote_id=eq.${q.id}`, { created_at: new Date(Date.now() - 2 * 3_600_000).toISOString() });
  assert.equal((await rpc(ben, "quote_remind", { p_id: q.id })).ok, false);
  assert.equal((await rpc(ana, "quote_remind", { p_id: q.id })).data, to);
  await mails(to, 2);
});

test("signed and not paid: after 1, 3 and 7 days, until the payment", async () => {
  const c = await client();
  const q = await signed(c);
  const to = await mailOf(c);
  const base = (await mails(to, null)).length;
  await mails(to, base, at(0, 23));
  await mails(to, base + 1, at(2));
  await mails(to, base + 2, at(4));
  await mails(to, base + 2, at(6));
  const last = (await mails(to, base + 3, at(8))).at(-1);
  assert.match(last.subject, /^Payment pending/);
  assert.match(last.text, new RegExp(`/q/${q.token}`));
  await mails(to, base + 3, at(11));
});

test("a failing card: the client hears on the first day and the last, the owner on the last, and a new card ends in one receipt", async () => {
  const { c, to, n } = await buyer({ lines: MONTH });
  await set(`billing?company_id=eq.${c.id}`, { next_on: "2036-05-10", anchor: 10 });
  await fake({ saved: "insufficient_funds" });
  const run = (day) => job(`2036-05-${day}T20:00:00Z`);
  await run("10");
  const first = (await mails(to, n + 1))[n];
  assert.match(first.subject, /^Payment unsuccessful: \$1,800\.00/);
  assert.match(first.text, /May 13, 2036/);
  for (const day of ["13", "15"]) await run(day);
  await mails(to, n + 1);
  assert.equal((await list(`company_id=eq.${c.id}&kind=eq.team_card`)).length, 0);
  await run("17");
  assert.match((await mails(to, n + 2))[n + 1].text, /A new card is required/);
  assert.equal((await team(`Payment failed: ${(await get(`companies?id=eq.${c.id}&select=name`))[0].name}`)).length, 1);
  await fake({ saved: null });
  const { token } = (await api(admin, "GET", `billing?company_id=eq.${c.id}&select=token`)).data[0];
  const page = (await rpc(null, "bill_open", { p_token: token })).data;
  const go = await post(`/api/bill/${token}`, { statement: page.terms.statement });
  await card(go.data.url, "5555555555554444");
  assert.equal((await post(`/api/bill/${token}`, { check: true })).data.state, "paid");
  const receipt = (await mails(to, n + 3))[n + 2];
  assert.match(receipt.subject, /^Receipt from Agency A: invoice \d+$/);
  assert.equal(receipt.attachments.length, 1);
});

test("a failure paid another way before the email goes isn't sent", async () => {
  const { c, to, n } = await buyer({ lines: MONTH });
  await set(`billing?company_id=eq.${c.id}`, { next_on: "2036-08-10", anchor: 10 });
  await fake({ saved: "insufficient_funds" });
  await claritia({ to, next: ["down"] });
  await job("2036-08-10T20:00:00Z");
  await fake({ saved: null });
  await mails(to, n);
  const [i] = await get(`invoices?company_id=eq.${c.id}&status=eq.open&select=id`);
  assert.ok((await rpc(ana, "invoice_decide", { p_id: i.id, p_what: "transfer" })).ok);
  await set(`emails?company_id=eq.${c.id}&state=eq.waiting`, { due_at: new Date().toISOString() });
  await mails(to, n);
});

test("prices: a higher one asks, a lower one tells once, and a different amount is announced 3 days before", async () => {
  const { c, q, to, n } = await buyer({ lines: MONTH });
  const price = (p) => rpc(ana, "billing_price", { p_quote: q.id, p_line: "a", p_price: p });
  assert.equal((await price(200000)).data, "approval");
  const up = (await mails(to, n + 1))[n];
  assert.match(up.subject, /approval required$/);
  assert.match(up.text, /New price: \$2,000\.00 per month/);
  assert.equal((await price(170000)).data, "changed");
  assert.equal((await price(150000)).data, "changed");
  await mails(to, n + 1);
  await set(`emails?company_id=eq.${c.id}&state=eq.waiting`, { due_at: new Date().toISOString() });
  const low = (await mails(to, n + 2))[n + 1];
  assert.match(low.text, /Previous total: \$1,800\.00\nNew total: \$1,500\.00/);
  const { next_on } = (await api(admin, "GET", `billing?company_id=eq.${c.id}&select=next_on`)).data[0];
  const before = (n) => new Date(Date.parse(`${next_on}T17:00:00Z`) - n * DAY).toISOString();
  await mails(to, n + 2, before(5));
  assert.match((await mails(to, n + 3, before(3)))[n + 2].subject, /^Upcoming payment to Agency A: \$1,500\.00/);
  await mails(to, n + 3, before(2));
});

test("meetings: both sides hear of a booking, a new time and a cancellation, with a calendar file, and reminders follow", async () => {
  assert.ok((await rpc(ana, "meetings_setup", { p_ws: ws })).ok);
  await set(`hours?workspace_id=eq.${ws}&user_id=eq.${ana.id}`, { week: Array.from({ length: 7 }, () => [[0, 1440]]), gap: 0, notice: 0 });
  const [{ slug }] = await get("meeting_types?select=slug");
  const ip = `2001:db8:${Math.floor(Math.random() * 65536).toString(16)}:${Math.floor(Math.random() * 65536).toString(16)}::1`;
  const ask = async (path, body) => (await fetch(`${APP}/api/book/${path}`, { method: "POST", headers: { "Content-Type": "application/json", "X-Forwarded-For": ip }, body: JSON.stringify(body) })).json();
  const to = `guest-${Date.now()}@gmail.com`;
  const times = (await ask(slug, {})).slots.filter((s) => s > Date.now() + 3 * DAY);
  const { token } = await ask(slug, { start: times[0], name: 'Lee "L" Park', email: to, phone: "+1 555 010 0200", timezone: "Asia/Tokyo", note: "Traffic; dropped" });
  const one = (await mails(to, 1))[0];
  assert.match(one.subject, /^Meeting confirmed: Intro call with Agency A/);
  assert.match(one.text, /Asia\/Tokyo/);
  const ics = unfold(file(one, "meeting.ics"));
  assert.match(ics, /METHOD:REQUEST\r\n/);
  assert.match(ics, new RegExp(`ORGANIZER;CN="Agency A":mailto:${ana.email}`));
  assert.match(ics, /ATTENDEE;CN="Lee L Park"|ATTENDEE;CN="Lee {2}L {2}Park"/);
  const uid = /UID:(.+)\r/.exec(ics)[1];
  const [host] = (await team("New meeting: Lee"));
  assert.match(host.text, /Traffic; dropped/);
  assert.match(host.text, /America\/New York/);
  assert.ok(!host.text.includes(token) && !unfold(file(host, "meeting.ics")).includes(token), "the guest's private link isn't in the host's email");
  await ask(`m/${token}`, { start: times[8] });
  const two = (await mails(to, 2))[1];
  assert.match(two.subject, /^Meeting rescheduled/);
  assert.ok(unfold(file(two, "meeting.ics")).includes(`UID:${uid}`) && /SEQUENCE:1/.test(unfold(file(two, "meeting.ics"))));
  const when = (h) => new Date(times[8] - h * 3_600_000).toISOString();
  await mails(to, 2, when(30));
  assert.match((await mails(to, 3, when(23)))[2].subject, /^Reminder: Intro call with Agency A/);
  await mails(to, 3, when(22));
  await mails(to, 4, when(0.8));
  await mails(to, 4, when(0.5));
  await rpc(null, "book_cancel", { p_token: token });
  const gone = (await mails(to, 5))[4];
  assert.match(gone.text, /cancelled, as requested/);
  assert.match(unfold(file(gone, "cancelled.ics")), /METHOD:CANCEL[\s\S]*STATUS:CANCELLED/);
  assert.equal((await team("Meeting cancelled: Lee")).length, 1);
  // Cancelled by the host: only the guest needs telling.
  const again = await ask(slug, { start: times[1], name: "Lee Park", email: to, phone: "+1 555 010 0200", timezone: "Asia/Tokyo" });
  const m = (await api(admin, "GET", `meetings?token=eq.${again.token}&select=id`)).data[0];
  await mails(to, 6);
  assert.ok((await rpc(ana, "meeting_cancel", { p_id: m.id })).ok);
  assert.match((await mails(to, 7))[6].text, /Agency A cancelled this meeting/);
  assert.deepEqual((await list(`meeting_id=eq.${m.id}&kind=like.team*`)).map((e) => e.kind), ["team_booked"]);
});

test("a meeting's new video link reaches the client in one email, in the same place of their calendar", async () => {
  const [{ slug }] = await get("meeting_types?select=slug");
  const ip = `2001:db8:${Math.floor(Math.random() * 65536).toString(16)}:${Math.floor(Math.random() * 65536).toString(16)}::2`;
  const ask = async (path, body) => (await fetch(`${APP}/api/book/${path}`, { method: "POST", headers: { "Content-Type": "application/json", "X-Forwarded-For": ip }, body: JSON.stringify(body) })).json();
  const to = `link-${Date.now()}@gmail.com`;
  const start = (await ask(slug, {})).slots.filter((s) => s > Date.now() + 3 * DAY)[20];
  const { token } = await ask(slug, { start, name: "Lee Park", email: to, phone: "+1 555 010 0200", timezone: "Asia/Tokyo" });
  const first = (await mails(to, 1))[0];
  const [m] = (await api(admin, "GET", `meetings?token=eq.${token}&select=id`)).data;
  const change = await rpc(ana, "meeting_change", { p_id: m.id, p_place: "video", p_place_at: "https://meet.example/new" });
  assert.ok(change.ok, JSON.stringify(change.data));
  const two = (await mails(to, 2))[1];
  assert.match(two.subject, /^Meeting updated: Intro call with Agency A/);
  assert.match(two.text, /new video link\. The time stays the same\./);
  const [was, now] = [first, two].map((x) => unfold(file(x, "meeting.ics")));
  const uid = (x) => /UID:(.+)\r/.exec(x)[1];
  assert.equal(uid(now), uid(was));
  assert.match(now, /SEQUENCE:1\r[\s\S]*LOCATION:https:\/\/meet\.example\/new/);
  assert.equal((await list(`meeting_id=eq.${m.id}&kind=eq.team_changed`)).length, 0, "whoever changed it knows");
});

test("an invitation carries its link, and no trace of it stays", async () => {
  const to = `new-${Date.now()}@example.test`;
  const token = (await rpc(ana, "invite_create", { p_ws: ws, p_email: to })).data;
  const [m] = await mails(to, 1);
  assert.ok(m.text.includes(`${APP}/invite/${token}`));
  // Only its hash, which opens nothing: an invitation made again the same day goes on with the link they have.
  const [e] = await list(`to_email=eq.${to}`);
  assert.deepEqual([e.state, Object.keys(e.data)], ["sent", ["hash"]]);
  assert.ok(!JSON.stringify(e).includes(token));
});

test("a lost answer or a broken service is tried again, and it's still one email", async () => {
  const c = await client();
  const to = await mailOf(c);
  await claritia({ to, next: ["lose", "down", "rate"] });
  const q = (await api(ana, "POST", "quotes?select=id", { workspace_id: ws, company_id: c.id, contact_id: c.who, title: "SEO", lines: MONTH })).data[0];
  await rpc(ana, "quote_send", { p_id: q.id });
  const row = async () => (await list(`quote_id=eq.${q.id}`))[0];
  for (let i = 0; i < 3; i++) {
    await mails(to, 1);
    const e = await row();
    if (e.state === "sent") break;
    assert.equal(e.state, "waiting");
    assert.ok(Date.parse(e.due_at) > Date.now() - 5_000);
    await set(`emails?id=eq.${e.id}`, { due_at: new Date().toISOString() });
  }
  await new Promise((r) => setTimeout(r, 1100));
  await mails(to, 1);
  const e = await row();
  assert.deepEqual([e.state, e.tries], ["sent", 3], e.problem);
});

test("a paused or used-up account holds every email, without using up its tries", async () => {
  const c = await client();
  const to = await mailOf(c);
  await claritia({ to, next: ["paused", "quota"] });
  const q = (await api(ana, "POST", "quotes?select=id", { workspace_id: ws, company_id: c.id, contact_id: c.who, title: "SEO", lines: MONTH })).data[0];
  await rpc(ana, "quote_send", { p_id: q.id });
  const row = async () => (await list(`quote_id=eq.${q.id}`))[0];
  for (const code of ["transactional_paused", "transactional_quota_exceeded"]) {
    for (let i = 0; i < 20 && !(await row()).problem?.startsWith(code); i++) await mailJob();
    const e = await row();
    assert.deepEqual([e.state, e.tries, e.problem.split(":")[0]], ["waiting", 0, code]);
    const hours = (Date.parse(e.due_at) - Date.now()) / 3_600_000;
    assert.ok(hours > 0.9 && hours <= 1.05, String(hours));
    await set(`emails?id=eq.${e.id}`, { due_at: new Date().toISOString() });
  }
  await mails(to, 1);
});

test("an email the service refuses, or the address does, shows on Home until a later one arrives", async () => {
  const { c, q, to } = await sent();
  const [m] = await mails(to, 1);
  assert.equal((await fetch(`${APP}/api/mail/webhook`, { method: "POST", body: "{}", headers: { "claritia-signature": `t=${Math.floor(Date.now() / 1000)},v1=${"0".repeat(64)}` } })).status, 400);
  assert.equal((await claritia({ bounce: m.id })).status, 204);
  const seen = async () => (await rpc(ana, "home", { p_ws: ws })).data.needs.filter((n) => n.kind === "undelivered" && n.company === c.id);
  assert.deepEqual((await seen()).map((n) => [n.number, n.note]), [[q.number, to]]);
  await mails(to, 1, at(4));
  // Claritia blocks the address, so sending by hand reaches nobody and says so.
  assert.equal((await rpc(ana, "quote_remind", { p_id: q.id })).data, to);
  await mails(to, 1);
  assert.deepEqual((await list(`to_email=eq.${to}`)).map((e) => e.state), ["bounced", "bounced"]);
  // A new address, and it goes again at once.
  const fixed = `fixed-${to}`;
  await set(`contacts?id=eq.${c.who}`, { email: fixed });
  await claritia({ to: fixed, next: ["invalid"] });
  assert.equal((await rpc(ana, "quote_remind", { p_id: q.id })).data, fixed);
  await mails(fixed, 0);
  assert.deepEqual((await list(`to_email=eq.${fixed}`)).map((e) => e.state), ["failed"]);
  assert.equal((await rpc(ana, "quote_remind", { p_id: q.id })).data, fixed);
  await mails(fixed, 1);
  assert.deepEqual(await seen(), []);
});

const needs = async (kind) => (await rpc(ana, "home", { p_ws: ws })).data.needs.filter((n) => n.kind === kind);

test("one that reached someone else at the client doesn't hide one that didn't arrive", async () => {
  const { c, q, to } = await sent();
  const [m] = await mails(to, 1);
  await claritia({ bounce: m.id });
  const other = `other-${to}`;
  const o = (await api(ana, "POST", "contacts?select=id", { workspace_id: ws, company_id: c.id, name: "Lee Park", email: other })).data[0];
  const k = (await api(ana, "POST", "quotes?select=id", { workspace_id: ws, company_id: c.id, contact_id: o.id, title: "Audit", lines: MONTH })).data[0];
  assert.ok((await rpc(ana, "quote_send", { p_id: k.id })).ok);
  await mails(other, 1);
  const mine = (await needs("undelivered")).filter((n) => n.company === c.id);
  assert.deepEqual(mine.map((n) => [n.number, n.note, n.again, n.spam]), [[q.number, to, false, false]]);
});

test("a receipt that bounced goes once more, to the corrected address, with what it had attached", async () => {
  const { c, to } = await buyer();
  const first = (await mails(to, null)).find((x) => /Payment confirmation/.test(x.subject));
  await claritia({ bounce: first.id });
  const mine = async () => (await needs("undelivered")).filter((n) => n.company === c.id);
  const [n] = await mine();
  assert.deepEqual([n.note, n.again], [to, true]);
  assert.match((await rpc(ana, "mail_again", { p_id: n.email })).data.message, /refused this email\. Please correct the address first/);
  assert.match((await rpc(ben, "mail_again", { p_id: n.email })).data.message, /not found/);
  const fixed = `fixed-${to}`;
  await set(`contacts?id=eq.${c.who}`, { email: fixed });
  assert.equal((await rpc(ana, "mail_again", { p_id: n.email })).data, fixed);
  assert.deepEqual(await mine(), [], "sent again is dealt with, also before it left");
  assert.match((await rpc(ana, "mail_again", { p_id: n.email })).data.message, /within the last hour/);
  const [again] = await mails(fixed, 1);
  assert.equal(again.subject, first.subject);
  assert.deepEqual(again.attachments.map((a) => a.filename), first.attachments.map((a) => a.filename));
  assert.deepEqual(await mine(), []);
  // What asks for something isn't proof, and has its own reminder.
  const quote = await sent();
  const [m] = await mails(quote.to, 1);
  await claritia({ bounce: m.id });
  const [e] = await list(`quote_id=eq.${quote.q.id}`);
  assert.match((await rpc(ana, "mail_again", { p_id: e.id })).data.message, /can't be sent again/);
});

test("owners see whose address on the team refuses our emails, and nobody is emailed about it", async () => {
  const max = await person("gone");
  const yes = (r) => (assert.ok(r.ok, JSON.stringify(r.data)), r.data);
  const invited = `invited-${Date.now()}@example.test`;
  await claritia({ to: invited, next: ["invalid"] });
  yes(await rpc(ana, "invite_create", { p_ws: ws, p_email: invited, p_role: "member" }));
  yes(await rpc(max, "invite_accept", { p_token: yes(await rpc(ana, "invite_create", { p_ws: ws, p_email: max.email, p_role: "member" })) }));
  await mails(invited, 0);
  const [m] = await mails(max.email, 1);
  const before = (await list(`workspace_id=eq.${ws}&select=id`)).length;
  await claritia({ bounce: m.id });
  const un = async (who) => yes(await rpc(who, "team_unreached", { p_ws: ws })).map((x) => [x.email, x.state]).sort();
  assert.deepEqual(await un(ana), [[max.email, "bounced"], [invited, "failed"]].sort());
  assert.deepEqual([await un(max), await un(ben)], [[], []]);
  assert.deepEqual((await needs("mate")).map((n) => n.name), [max.email], "an invitation shows in Settings");
  assert.equal((await rpc(max, "home", { p_ws: ws })).data.needs.filter((n) => n.kind === "mate").length, 0);
  await mailJob();
  assert.equal((await list(`workspace_id=eq.${ws}&select=id`)).length, before);
});

test("a task email says only what's still true when it goes out", async () => {
  const yes = (r) => (assert.ok(r.ok, JSON.stringify(r.data)), r.data);
  const join = async (name) => { const x = await person(name); yes(await rpc(x, "invite_accept", { p_token: yes(await rpc(ana, "invite_create", { p_ws: ws, p_email: x.email, p_role: "member" })) })); await mails(x.email, 1); return x; };
  const [kim, lou, old] = [await join("kim"), await join("lou"), await join("old")];
  const p = yes(await rpc(ana, "project_create", { p_ws: ws, p_name: "Turnaround" }));
  const add = async (title, who) => yes(await api(ana, "POST", "tasks?select=id", { workspace_id: ws, project_id: p, title, assignees: [who.id] }))[0].id;
  const go = (who) => set(`emails?to_email=eq.${encodeURIComponent(who.email)}&state=eq.waiting`, { due_at: new Date(Date.now() - 1000).toISOString() });
  // One of two is taken back: the email names the other.
  const [a] = [await add("Taken back", kim), await add("Stays hers", kim)];
  yes(await api(ana, "PATCH", `tasks?id=eq.${a}&select=id`, { assignees: [] }));
  await go(kim);
  const m = (await mails(kim.email, 2)).at(-1);
  assert.ok(m.text.includes("Stays hers") && !m.text.includes("Taken back"), m.text);
  // All of them: none goes.
  const b = await add("Nobody's now", lou);
  yes(await api(ana, "PATCH", `tasks?id=eq.${b}&select=id`, { assignees: [] }));
  await go(lou);
  await mails(lou.email, 1);
  assert.deepEqual((await list(`to_email=eq.${encodeURIComponent(lou.email)}&kind=eq.team_task`)).map((e) => e.state), ["skipped"]);
  // Someone who left hears nothing more.
  await add("For who left", old);
  yes(await api(admin, "DELETE", `workspace_members?workspace_id=eq.${ws}&user_id=eq.${old.id}`));
  await go(old);
  await mails(old.email, 1);
});

test("nobody outside the team reads the list, nobody reads what's inside, and the job needs its secret", async () => {
  assert.ok((await get("emails?select=id,kind,to_email&limit=1")).length);
  assert.deepEqual((await api(ben, "GET", `emails?workspace_id=eq.${ws}&select=id`)).data, []);
  assert.equal((await api(ana, "GET", "emails?select=data")).ok, false);
  assert.equal((await api(null, "GET", "emails?select=id")).ok, false);
  for (const fn of ["mail_next", "mail_tick"]) assert.equal((await rpc(ana, fn, {})).ok, false);
  assert.equal((await rpc(ana, "mail_switch", { p_on: false })).ok, false);
  assert.equal((await mailJob(undefined, "wrong")).status, 404);
  const mo = await person("mo");
  assert.equal((await fetch(`${APP}/logo/${mo.id}`)).status, 404);
});

test("a teammate hears about their tasks in one email, and about a comment that names them", async () => {
  const max = await person("max");
  const yes = (r) => (assert.ok(r.ok, JSON.stringify(r.data)), r.data);
  yes(await rpc(max, "invite_accept", { p_token: yes(await rpc(ana, "invite_create", { p_ws: ws, p_email: max.email, p_role: "member" })) }));
  const p = yes(await rpc(ana, "project_create", { p_ws: ws, p_name: "Site <b>rebuild</b>" }));
  const made = [];
  for (const title of ["Write <i>copy</i>", "Pick photos"]) made.push(yes(await api(ana, "POST", "tasks?select=id", { workspace_id: ws, project_id: p, title, assignees: [max.id] }))[0].id);
  // The invitation is the only one so far: tasks wait five minutes for more.
  const [invited] = await mails(max.email, 1);
  assert.match(invited.subject, /Agency A/);
  await set(`emails?to_email=eq.${encodeURIComponent(max.email)}&kind=eq.team_task`, { due_at: new Date(Date.now() - 1000).toISOString() });
  const m = (await mails(max.email, 2)).find((x) => x.subject !== invited.subject);
  assert.ok(m.subject.startsWith("Assigned to you: 2 tasks") && m.html.includes(`${APP}/tasks"`) && m.text.includes("Pick photos"), "several lead to My tasks");
  assert.ok(!m.html.includes("<i>copy") && m.html.includes("&lt;i&gt;copy"));
  yes(await api(ana, "POST", "task_comments", { workspace_id: ws, task_id: made[0], body: "@Max can you <u>check</u> this?", mentions: [max.id] }));
  const c = (await mails(max.email, 3)).find((x) => x.subject.includes("mentioned you"));
  assert.ok(c.text.includes("can you <u>check</u> this?") && c.text.includes(`${APP}/tasks/${made[0]}`) && !c.html.includes("<u>check"));
});

test("a teammate who asks for it hears what happened on a task they follow, and everyone hears what's due", async () => {
  const mia = await person("mia");
  const yes = (r) => (assert.ok(r.ok, JSON.stringify(r.data)), r.data);
  const send = (kind) => set(`emails?to_email=eq.${encodeURIComponent(mia.email)}&kind=eq.${kind}`, { due_at: new Date(Date.now() - 1000).toISOString() });
  yes(await rpc(mia, "invite_accept", { p_token: yes(await rpc(ana, "invite_create", { p_ws: ws, p_email: mia.email, p_role: "member" })) }));
  yes(await api(mia, "POST", "task_mail", { workspace_id: ws, assigned: false, comments: true, states: true }));
  const p = yes(await rpc(ana, "project_create", { p_ws: ws, p_name: "Shop" }));
  // Ten days ahead, so the app's own reminders leave it to this test.
  const inDays = (n) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10);
  const [t] = yes(await api(ana, "POST", "tasks?select=id", { workspace_id: ws, project_id: p, title: "Write <i>copy</i>", assignees: [mia.id], due_at: inDays(10) }));
  yes(await api(ana, "POST", "task_comments", { workspace_id: ws, task_id: t.id, body: "First <u>draft</u> is in" }));
  yes(await rpc(ana, "update_record", { p_type: "task", p_id: t.id, p_key: "done_at", p_value: new Date().toISOString() }));
  yes(await rpc(ana, "update_record", { p_type: "task", p_id: t.id, p_key: "done_at", p_value: null }));
  await send("team_update");
  const m = (await mails(mia.email, 2)).find((x) => x.subject.includes("updates:"));
  assert.ok(m.text.includes("First <u>draft</u> is in") && !m.html.includes("<u>draft") && m.text.includes(`${APP}/tasks/${t.id}`), m.text);
  yes(await rpc(admin, "task_tick", { p_now: `${inDays(9)}T18:00:00Z` }));
  yes(await rpc(admin, "task_tick", { p_now: `${inDays(9)}T19:00:00Z` }));
  await send("team_due");
  const due = (await mails(mia.email, 3)).filter((x) => x.subject.startsWith("Due "));
  assert.equal(due.length, 1, "once for each due date");
  assert.ok(due[0].text.includes(`${APP}/tasks/${t.id}`) && due[0].text.includes("Shop") && !due[0].html.includes("<i>copy"));
});

test("the team's answers reach a client in one email that leads back to the page, without what was hidden", async () => {
  const good = (r) => (assert.ok(r.ok, JSON.stringify(r.data)), r.data), rosa = `rosa-told-${Date.now()}@client.test`;
  const p = good(await rpc(ana, "project_create", { p_ws: ws, p_name: "Told back" }));
  good(await rpc(ana, "update_record", { p_type: "project", p_id: p, p_key: "parts", p_value: ["requests"] }));
  const s = good(await rpc(ana, "project_share_set", { p_project: p, d: { on: true, comments: true } }));
  const t = good(await api(ana, "POST", "tasks?select=id", { workspace_id: ws, project_id: p, title: "Logo", shared: true }))[0].id;
  good(await rpc(admin, "client_ask", { p_token: s.token, d: { title: "Banner", body: "", name: "Rosa", email: rosa, once: crypto.randomUUID() }, p_ip: null }));
  good(await rpc(admin, "client_comment", { p_token: s.token, p_task: t, p_name: "Rosa", p_body: "Can it be blue?", p_ip: null, p_email: rosa }));
  const say = async (body, shared = true) => good(await api(ana, "POST", "task_comments?select=id", { workspace_id: ws, task_id: t, body, shared }))[0].id;
  await say("It's <b>blue</b> now"); await say("And bigger"); await say("She asks a lot", false);
  const wrong = await say("Meant for someone else");
  await set(`task_comments?id=eq.${wrong}&select=id`, { hidden_at: new Date().toISOString() });
  await mails(rosa, 0);
  await set(`emails?to_email=eq.${encodeURIComponent(rosa)}&kind=eq.client_answer`, { due_at: new Date().toISOString() });
  const [m] = await mails(rosa, 1);
  assert.equal(m.subject, "2 new answers: Told back");
  assert.ok(m.text.includes("It's <b>blue</b> now") && m.text.includes("And bigger") && m.text.includes(`${APP}/c/${s.token}`), m.text);
  assert.ok(!/asks a lot|someone else/.test(m.text + m.html) && !m.html.includes("<b>blue"));
});
