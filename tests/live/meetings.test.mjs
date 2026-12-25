// Booking against the real database and server: who gets a time, whose client it becomes, moving, cancelling, limits, and what
// strangers can't see. Needs the app running. Run with: npm run test:meet
import assert from "node:assert/strict";
import { test } from "node:test";
import { admin, ana, api, APP, ben, get, person, rpc, ws } from "./kit.mjs";

// New addresses every run, because the daily limit remembers the last one.
const net = `2001:db8:${Math.floor(Math.random() * 65536).toString(16)}:${Math.floor(Math.random() * 65536).toString(16)}::`;
let hop = 0;
const nextIp = () => `${net}${(++hop).toString(16)}`;
const ask = async (path, body, ip = nextIp()) => {
  const r = await fetch(`${APP}/api/book/${path}`, { method: "POST", headers: { "Content-Type": "application/json", "X-Forwarded-For": ip }, body: JSON.stringify(body) });
  return { ok: r.ok, status: r.status, data: await r.json() };
};
const free = async (path) => (await ask(path, {})).data.slots;
/** The free time at noon in New York, `days` from now: far from midnight at whatever hour this runs. */
const noon = (slots, days) => slots.filter((s) => new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(new Date(s)) === "12:00")[days];
const guest = (n, more = {}) => ({ name: "Lee Park", email: `lee${n}@gmail.com`, phone: "+1 555 010 0200", timezone: "Asia/Tokyo", ...more });
const token = (r) => { assert.ok(r.ok, JSON.stringify(r.data)); return r.data.token; };
const meet = async (t) => (await api(admin, "GET", `meetings?token=eq.${t}`)).data[0];
const set = async (path, body) => { const r = await api(admin, "PATCH", path, body); assert.ok(r.ok, JSON.stringify(r.data)); };
/** Open all week and with room, so the tests don't depend on the day they run. */
const always = { week: Array.from({ length: 7 }, () => [[0, 1440]]), gap: 0, notice: 0, ahead: 30, per_day: null, off: [] };
const mine = `hours?workspace_id=eq.${ws}&user_id=eq.${ana.id}`;

assert.ok((await rpc(ana, "meetings_setup", { p_ws: ws })).ok);
const [first] = await get("meeting_types?select=*");
const link = first.slug;
await set(mine, always);

test("the first visit makes one link, once, and a taken name gets another", async () => {
  assert.equal(first.name, "Intro call");
  assert.match(link, /^agency-a/);
  await rpc(ana, "meetings_setup", { p_ws: ws });
  assert.equal((await get("meeting_types?select=id")).length, 1);
  const cy = await person("cy");
  const other = (await rpc(cy, "create_workspace", { p_name: "Agency A" })).data;
  await rpc(cy, "meetings_setup", { p_ws: other });
  const [theirs] = (await api(cy, "GET", "meeting_types?select=slug,id")).data;
  assert.notEqual(theirs.slug, link);
  await api(cy, "DELETE", `meeting_types?id=eq.${theirs.id}`);
  await rpc(cy, "meetings_setup", { p_ws: other });
  assert.deepEqual((await api(cy, "GET", "meeting_types?select=id")).data, []);
  assert.equal((await rpc(ben, "meetings_setup", { p_ws: ws })).ok, false);
});

test("20 people press the same time at once and one gets it", async () => {
  const start = (await free(link))[10];
  const all = await Promise.all(Array.from({ length: 20 }, (_, i) => ask(link, { ...guest(`race${i}`), start })));
  assert.equal(all.filter((r) => r.ok).length, 1);
  for (const r of all.filter((x) => !x.ok)) assert.equal(r.data.error, "This time is no longer available");
  assert.ok(!(await free(link)).includes(start));
  assert.equal((await get(`meetings?start_at=eq.${new Date(start).toISOString()}&select=id`)).length, 1);
  assert.equal((await get("contacts?email=like.leerace*&select=id")).length, 1, "nobody who lost was added");
});

test("all of a person's links share one calendar, with the gap", async () => {
  await set(mine, { gap: 30 });
  const made = await api(ana, "POST", "meeting_types", { workspace_id: ws, slug: `${link}-long`, name: "Review", minutes: 60, place: "video", place_at: "https://meet.example/abc" });
  assert.ok(made.ok, JSON.stringify(made.data));
  const start = noon(await free(link), 1);
  token(await ask(link, { ...guest("gap"), start }));
  const open = await free(`${link}-long`);
  // 30 minutes and the gap after it, and an hour with its own gap before it.
  for (const n of [-60, -30, 0, 30]) assert.ok(!open.includes(start + n * 60_000), String(n));
  assert.ok(open.includes(start - 90 * 60_000) && open.includes(start + 60 * 60_000));
  await set(mine, { gap: 0 });
});

test("only offered times can be booked, and the rules hold in the database too", async () => {
  const start = noon(await free(link), 3);
  for (const bad of [start + 5 * 60_000, Date.now() - 864e5, start + 400 * 864e5, "soon", null]) assert.equal((await ask(link, { ...guest("odd"), start: bad })).ok, false, String(bad));
  for (const [more, why] of [[{ name: " " }, "Full name required"], [{ email: "no" }, "Valid email address required"], [{ phone: "" }, "Phone number required"], [{ note: "x".repeat(2001) }, "Shorter text required"]])
    assert.equal((await ask(link, { ...guest("odd"), start, ...more })).data.error, why);
  await set(mine, { per_day: 1 });
  const day = new Date(start).toISOString().slice(0, 10);
  token(await ask(link, { ...guest("day1"), start }));
  const local = (at) => new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York" }).format(new Date(at));
  assert.ok(!(await free(link)).some((s) => local(s) === local(start)), day);
  const again = await rpc(admin, "book_take", { p_slug: link, p_start: new Date(start + 36e5 * (new Date(start).getUTCHours() === 4 ? 1 : 0) + 18e5).toISOString(), p: guest("day2"), p_ip: null });
  if (local(start + 18e5) === local(start)) assert.equal(again.ok, false);
  await set(mine, { per_day: null });
});

test("a booking lands on the right client and never renames anyone", async () => {
  const times = await free(link);
  let i = 100;
  const go = async (more) => meet(token(await ask(link, { ...guest(`crm${i}`), start: times[i++], ...more })));
  // A new free address: a new lead under the company they typed.
  const a = await go({ email: "Mia@Gmail.com", company: "Harbor Dental" });
  const [lead] = await get(`companies?id=eq.${a.company_id}&select=name,status,domain,owner_id`);
  assert.deepEqual(lead, { name: "Harbor Dental", status: "lead", domain: null, owner_id: ana.id });
  // The same person again, with another name: same client, same name, no second lead.
  const b = await go({ email: "mia@gmail.com", name: "Someone Else", company: "Other" });
  assert.deepEqual([b.company_id, b.contact_id], [a.company_id, a.contact_id]);
  assert.equal((await get(`contacts?id=eq.${a.contact_id}&select=name`))[0].name, "Lee Park");
  // A work address finds the client by website, however it was typed.
  const c = (await rpc(ana, "record_new", { p_ws: ws, p_type: "company", p_values: { name: "North Clinic" } })).data.id;
  await set(`companies?id=eq.${c}`, { domain: "https://www.northclinic.test/about" });
  assert.equal((await go({ email: "joe@northclinic.test" })).company_id, c);
  // A new work address keeps its website, so the next colleague finds it.
  const d = await go({ email: "kim@brightsmiles.test", company: "" });
  assert.deepEqual((await get(`companies?id=eq.${d.company_id}&select=name,domain`))[0], { name: "Lee Park", domain: "brightsmiles.test" });
  assert.equal((await go({ email: "sam@brightsmiles.test" })).company_id, d.company_id);
  // A person already saved without a client gets one, and keeps the phone they had.
  const p = (await rpc(ana, "record_new", { p_ws: ws, p_type: "person", p_values: { name: "Una", email: "una@gmail.com" } })).data.id;
  await set(`contacts?id=eq.${p}`, { phone: "111" });
  const e = await go({ email: "una@gmail.com", company: "Una Studio" });
  assert.deepEqual((await get(`contacts?id=eq.${p}&select=name,phone,company_id`))[0], { name: "Una", phone: "111", company_id: e.company_id });
  // Two bookings of a new address at once are one client.
  const [x, y] = await Promise.all([0, 1].map((n) => ask(link, { ...guest("twin", { email: "twin@twinco.test" }), start: times[i + n * 2] })));
  assert.equal((await meet(token(x))).company_id, (await meet(token(y))).company_id);
});

test("one email holds two, and one address books five a day", async () => {
  const times = (await free(link)).slice(200);
  token(await ask(link, { ...guest("two"), start: times[0] }));
  const t = token(await ask(link, { ...guest("two"), start: times[2] }));
  assert.match((await ask(link, { ...guest("two"), start: times[4] })).data.error, /Two upcoming/);
  assert.ok((await rpc(null, "book_cancel", { p_token: t })).ok);
  token(await ask(link, { ...guest("two"), start: times[4] }));
  for (let i = 0; i < 5; i++) token(await ask(link, { ...guest(`ip${i}`), start: times[10 + i] }, `${net}ffff`));
  assert.match((await ask(link, { ...guest("ip9"), start: times[20] }, `${net}ffff`)).data.error, /limit/);
});

test("a visitor moves and cancels with their own link only", async () => {
  const times = (await free(link)).slice(300);
  const t = token(await ask(link, { ...guest("mover"), start: times[0] }));
  const taken = token(await ask(link, { ...guest("stay"), start: times[4] }));
  const open = await free(`m/${t}`);
  assert.ok(open.includes(times[0]), "its own time doesn't block it");
  assert.ok(!open.includes(times[4]));
  assert.equal((await ask(`m/${t}`, { start: times[4] })).data.error, "This time is no longer available");
  assert.ok((await ask(`m/${t}`, { start: times[2] })).ok);
  const m = await meet(t);
  assert.deepEqual([Date.parse(m.start_at), m.moves, m.token], [times[2], 1, t]);
  assert.ok((await free(link)).includes(times[0]), "the old time is open again");
  // Two people moving onto the same time: one gets it.
  const race = await Promise.all([t, taken].map((x) => ask(`m/${x}`, { start: times[8] })));
  assert.equal(race.filter((r) => r.ok).length, 1);
  const file = await fetch(`${APP}/book/m/${t}/calendar`);
  assert.match(file.headers.get("content-type"), /text\/calendar/);
  assert.match((await file.text()).replaceAll("\r\n ", ""), new RegExp(`Reschedule or cancel: .*/book/m/${t}`));
  assert.ok((await rpc(null, "book_cancel", { p_token: t })).ok);
  assert.equal((await meet(t)).cancelled_by, "client");
  assert.equal((await ask(`m/${t}`, { start: times[12] })).ok, false);
  assert.equal((await ask(`m/${"0".repeat(64)}`, {})).ok, false);
  // Once it has started, nothing changes it.
  await set(`meetings?token=eq.${taken}`, { start_at: new Date(Date.now() - 6e4).toISOString(), end_at: new Date(Date.now() + 6e5).toISOString(), free_at: new Date(Date.now() + 6e5).toISOString() });
  assert.equal((await rpc(null, "book_cancel", { p_token: taken })).ok, false);
  assert.equal((await ask(`m/${taken}`, { start: times[12] })).ok, false);
});

test("strangers and other agencies see nothing", async () => {
  const start = (await free(link))[400];
  const t = token(await ask(link, { ...guest("private"), start }));
  const { id } = await meet(t);
  for (const who of [ben, null]) for (const table of ["meetings", "hours", "meeting_types", "booking_ips"]) {
    const r = await api(who, "GET", `${table}?select=*${table === "booking_ips" ? "" : `&workspace_id=eq.${ws}`}`);
    assert.ok(!r.ok || r.data.length === 0, table);
  }
  assert.equal((await api(ana, "GET", "booking_ips?select=*")).ok, false);
  for (const who of [ana, ben, null]) for (const [fn, body] of [["book_facts", { p_slug: link }], ["book_take", { p_slug: link, p_start: new Date(start + 36e5).toISOString(), p: guest("x"), p_ip: null }], ["book_move", { p_token: t, p_start: new Date(start + 36e5).toISOString() }]]) assert.equal((await rpc(who, fn, body)).ok, false, fn);
  assert.equal((await rpc(ben, "meeting_cancel", { p_id: id })).ok, false);
  assert.equal((await rpc(ben, "meeting_no_show", { p_id: id, p_on: true })).ok, false);
  assert.equal((await api(ana, "PATCH", `meetings?id=eq.${id}`, { name: "Other" })).ok, false, "nobody edits a booking by hand");
  // The public page says nothing about the video link until someone has booked.
  const page = (await rpc(null, "book_open", { p_slug: `${link}-long` })).data;
  assert.equal(page.place_at, "");
  assert.equal(page.mine, false);
  assert.equal((await rpc(ana, "book_open", { p_slug: link })).data.mine, true);
  assert.equal((await rpc(null, "meeting_open", { p_token: t })).data.name, undefined);
});

test("types and hours are your own, and a link can't carry a script", async () => {
  const guestOf = await person("dee");
  const invite = (await rpc(ana, "invite_create", { p_ws: ws, p_email: guestOf.email })).data;
  assert.ok((await rpc(guestOf, "invite_accept", { p_token: invite })).ok);
  await rpc(guestOf, "meetings_setup", { p_ws: ws });
  await api(guestOf, "PATCH", `meeting_types?id=eq.${first.id}`, { name: "Mine now" });
  await api(guestOf, "PATCH", mine, { gap: 99 });
  assert.equal((await get(`meeting_types?id=eq.${first.id}&select=name`))[0].name, "Intro call");
  assert.equal((await get(`${mine}&select=gap`))[0].gap, 0);
  for (const row of [{ place: "video", place_at: "javascript:alert(1)" }, { place: "video", place_at: "" }, { place: "address", place_at: " " }, { slug: "m" }, { slug: "Bad Name" }, { minutes: 7 }, { slug: link }])
    assert.equal((await api(ana, "POST", "meeting_types", { workspace_id: ws, slug: `${link}-new`, name: "X", ...row })).ok, false, JSON.stringify(row));
  for (const week of [[], [[], [], [], [], [], [], [[600, 540]]], [[], [], [], [], [], [], [[0, 1441]]], [[], [], [], [], [], [], [[540, 720], [700, 800]]], [[], [], [], [], [], [], "x"]])
    assert.equal((await api(ana, "PATCH", mine, { week })).ok, false, JSON.stringify(week));
  // Their link dies when they leave, and yours doesn't.
  const [theirs] = await get(`meeting_types?owner_id=eq.${guestOf.id}&select=slug`);
  assert.ok((await rpc(null, "book_open", { p_slug: theirs.slug })).data);
  assert.ok((await rpc(ana, "member_remove", { p_ws: ws, p_user: guestOf.id })).ok);
  assert.equal((await rpc(null, "book_open", { p_slug: theirs.slug })).data, null);
  await api(ana, "PATCH", `meeting_types?id=eq.${first.id}`, { active: false });
  assert.equal((await ask(link, {})).data.error, "Booking unavailable");
  await api(ana, "PATCH", `meeting_types?id=eq.${first.id}`, { active: true });
});

test("Home shows today's meetings, then the finished ones until a quote or a no-show", async () => {
  const home = async () => (await rpc(ana, "home", { p_ws: ws })).data;
  const times = (await free(link)).slice(500);
  const t = token(await ask(link, { ...guest("home", { email: "zoe@zoeco.test", company: "Zoe Co" }), start: times[0] }));
  const m = await meet(t);
  const kinds = async () => (await home()).needs.filter((n) => n.company === m.company_id).map((n) => n.kind);
  assert.deepEqual(await kinds(), [], "a lead with a meeting ahead needs nothing yet");
  const at = (h, len = 0.5) => ({ start_at: new Date(Date.now() + h * 36e5).toISOString(), end_at: new Date(Date.now() + (h + len) * 36e5).toISOString(), free_at: new Date(Date.now() + (h + len) * 36e5).toISOString() });
  await set(`meetings?id=eq.${m.id}`, at(-0.25));
  assert.ok((await home()).meetings.some((x) => x.id === m.id && x.client === "Zoe Co"));
  await set(`meetings?id=eq.${m.id}`, at(-3));
  assert.ok(!(await home()).meetings.some((x) => x.id === m.id));
  assert.deepEqual(await kinds(), ["met"]);
  assert.ok((await rpc(ana, "meeting_no_show", { p_id: m.id, p_on: true })).ok);
  assert.ok(!(await kinds()).includes("met"));
  await rpc(ana, "meeting_no_show", { p_id: m.id, p_on: false });
  await api(ana, "POST", "quotes", { workspace_id: ws, company_id: m.company_id, title: "SEO" });
  assert.deepEqual(await kinds(), []);
});
