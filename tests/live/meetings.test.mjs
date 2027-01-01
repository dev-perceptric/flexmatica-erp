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

const join = async (name, role = "member") => {
  const p = await person(name);
  const t = (await rpc(ana, "invite_create", { p_ws: ws, p_email: p.email, p_role: role })).data;
  assert.ok((await rpc(p, "invite_accept", { p_token: t })).ok);
  await rpc(p, "meetings_setup", { p_ws: ws });
  await set(`hours?workspace_id=eq.${ws}&user_id=eq.${p.id}`, always);
  const [type] = await get(`meeting_types?owner_id=eq.${p.id}&select=id,slug`);
  return { ...p, type: type.id, link: type.slug };
};
const no = (r, why) => { assert.equal(r.ok, false, JSON.stringify(r.data)); assert.match(r.data.message, why); };
const emails = async (m) => (await api(admin, "GET", `emails?meeting_id=eq.${m.id}&select=kind,to_email,reply_to,data,state&order=created_at,kind`)).data;
assert.ok((await rpc(admin, "mail_switch", { p_on: true })).ok);

test("people who share a provider or a website's own site stay two clients", async () => {
  const times = (await free(link)).slice(600);
  const go = async (email, company, i) => (await meet(token(await ask(link, { ...guest("isp"), email, company, start: times[i] })))).company_id;
  for (const [i, host] of ["cox.net", "wp.pl", "sbcglobal.net", "facebook.com"].entries()) {
    const [a, b] = [await go(`ann-${i}@${host}`, `Ann Law ${i}`, i * 4), await go(`bob-${i}@${host}`, `Bob Roofing ${i}`, i * 4 + 2)];
    assert.notEqual(a, b, host);
    assert.deepEqual((await get(`companies?id=in.(${a},${b})&select=domain`)).map((c) => c.domain), [null, null]);
  }
});

test("a teammate who leaves hands their meetings on, and nobody writes to them any more", async () => {
  const [max, eve] = [await join("max"), await join("eve")];
  const book = async (p, n, i) => meet(token(await ask(p.link, { ...guest(n), start: (await free(p.link))[i] })));
  // The way the version before removes someone: whoever removes them takes over.
  const a = await book(max, "left1", 700);
  await api(admin, "PATCH", `emails?meeting_id=eq.${a.id}`, { state: "waiting" });
  assert.ok((await rpc(ana, "member_remove", { p_ws: ws, p_user: max.id })).ok);
  const now = await meet(a.token);
  assert.deepEqual([now.host_id, now.status, now.moves, now.start_at], [ana.id, "booked", 1, a.start_at]);
  assert.equal((await rpc(null, "meeting_open", { p_token: a.token })).data.movable, true);
  const sent = await emails(a);
  assert.ok(sent.some((e) => e.kind === "meeting_changed" && e.data.host === true && e.reply_to === ana.email));
  assert.ok(!sent.some((e) => e.to_email === max.email || (e.state === "waiting" && e.reply_to === max.email)), JSON.stringify(sent));
  // To someone chosen. Their first look at Meetings still makes their own link.
  const zed = await person("zed");
  await rpc(zed, "invite_accept", { p_token: (await rpc(ana, "invite_create", { p_ws: ws, p_email: zed.email })).data });
  const b = await book(eve, "left2", 710);
  no(await rpc(ben, "member_leave", { p_ws: ws, p_user: eve.id }), /Not a member/);
  no(await rpc(zed, "member_leave", { p_ws: ws, p_user: eve.id, p_to: zed.id }), /Only an owner/);
  no(await rpc(ana, "member_leave", { p_ws: ws, p_user: eve.id, p_to: ben.id }), /on your team/);
  no(await rpc(ana, "member_leave", { p_ws: ws, p_user: eve.id, p_to: eve.id }), /on your team/);
  assert.ok((await rpc(ana, "member_leave", { p_ws: ws, p_user: eve.id, p_to: zed.id })).ok);
  assert.equal((await meet(b.token)).host_id, zed.id);
  assert.ok((await emails(b)).some((e) => e.kind === "team_changed" && e.to_email === zed.email));
  assert.ok((await ask(`m/${b.token}`, {})).data.slots, "the client can still move it");
  await rpc(zed, "meetings_setup", { p_ws: ws });
  await rpc(zed, "meetings_setup", { p_ws: ws });
  assert.equal((await get(`meeting_types?owner_id=eq.${zed.id}&select=id`)).length, 1);
  // Leaving by yourself: to an owner. Cancelled only when that's chosen, and the client reads it.
  assert.ok((await rpc(zed, "member_leave", { p_ws: ws, p_user: zed.id })).ok);
  assert.equal((await meet(b.token)).host_id, ana.id);
  const kim = await join("kim");
  const c = await book(kim, "left3", 720);
  assert.ok((await rpc(ana, "member_leave", { p_ws: ws, p_user: kim.id, p_cancel: true })).ok);
  const gone = await meet(c.token);
  assert.deepEqual([gone.status, gone.cancelled_by], ["cancelled", "host"]);
  assert.deepEqual((await emails(c)).map((e) => e.kind).sort(), ["meeting_booked", "meeting_cancelled", "team_booked"]);
  no(await rpc(ana, "member_leave", { p_ws: ws, p_user: ana.id }), /needs an owner/);
});

test("the host or an admin corrects the place or the host, and the client hears once", async () => {
  const [lou, kay, adm] = [await join("lou"), await join("kay"), await join("adm", "admin")];
  const times = await free(lou.link);
  const m = await meet(token(await ask(lou.link, { ...guest("fix"), start: times[740] })));
  const change = (who, more) => rpc(who, "meeting_change", { p_id: m.id, ...more });
  const video = { p_place: "video", p_place_at: "https://meet.example/new" };
  no(await change(kay, video), /Only the host or an admin/);
  no(await change(ben, video), /not found/);
  assert.equal((await change(null, video)).ok, false);
  for (const [bad, why] of [[{ p_place: "video", p_place_at: "javascript:alert(1)" }, /https/], [{ p_place: "address", p_place_at: " " }, /Address/], [{ p_phone: "12" }, /Phone/], [{ p_place: "moon" }, /Location/], [{ p_host: ben.id }, /on your team/]]) no(await change(lou, bad), why);
  assert.ok((await change(lou, video)).ok);
  assert.ok((await change(lou, video)).ok, "the same again changes nothing");
  let now = await meet(m.token);
  assert.deepEqual([now.place, now.place_at, now.moves, now.start_at], ["video", "https://meet.example/new", 1, m.start_at]);
  assert.equal((await rpc(null, "meeting_open", { p_token: m.token })).data.place_at, "https://meet.example/new");
  assert.equal((await emails(m)).filter((e) => e.kind === "meeting_changed").length, 1);
  const file = (await (await fetch(`${APP}/book/m/${m.token}/calendar`)).text()).replaceAll("\r\n ", "");
  assert.match(file, /SEQUENCE:1[\s\S]*LOCATION:https:\/\/meet\.example\/new/);
  // Another host, not one who is busy then.
  const busy = await meet(token(await ask(kay.link, { ...guest("busy"), start: times[740] })));
  no(await change(adm, { p_host: kay.id }), /already have a meeting/);
  assert.ok((await rpc(kay, "meeting_cancel", { p_id: busy.id })).ok);
  assert.ok((await change(adm, { p_host: kay.id })).ok);
  now = await meet(m.token);
  assert.deepEqual([now.host_id, now.moves, now.place_at], [kay.id, 2, "https://meet.example/new"]);
  const told = (await emails(m)).filter((e) => e.kind === "team_changed");
  assert.deepEqual(told.map((e) => [e.to_email, e.data.gone ?? false]).sort(), [[kay.email, false], [lou.email, true]].sort());
  assert.ok((await free(lou.link)).includes(times[740]) && !(await free(kay.link)).includes(times[740]), "the time moves with it");
  await set(`meetings?id=eq.${m.id}`, { start_at: new Date(Date.now() - 6e4).toISOString(), end_at: new Date(Date.now() + 6e5).toISOString(), free_at: new Date(Date.now() + 6e5).toISOString() });
  no(await change(adm, { p_host: lou.id }), /no longer be changed/);
});

test("a link is off while its owner can't see clients, and an admin looks after a teammate's", async () => {
  const [pat, adm, ray] = [await join("pat"), await join("adm2", "admin"), await join("ray")];
  const hours = `hours?workspace_id=eq.${ws}&user_id=eq.${pat.id}`;
  const m = await meet(token(await ask(pat.link, { ...guest("role"), start: (await free(pat.link))[760] })));
  const [{ id: role }] = (await api(ana, "POST", "roles?select=id", { workspace_id: ws, name: "Maker", can: { clients: "none", sales: "none", billing: "none", projects: "edit", wiki: "edit" } })).data;
  assert.ok((await rpc(ana, "member_role", { p_ws: ws, p_user: pat.id, p_role: role })).ok);
  assert.equal((await rpc(null, "book_open", { p_slug: pat.link })).data, null);
  assert.equal((await ask(pat.link, {})).data.error, "Booking unavailable");
  no(await rpc(admin, "book_take", { p_slug: pat.link, p_start: m.start_at, p: guest("late"), p_ip: null }), /unavailable/);
  // What was booked before stays, and the client's answers go to someone who can see it.
  await rpc(null, "book_cancel", { p_token: m.token });
  assert.ok((await emails(m)).filter((e) => /cancelled/.test(e.kind)).every((e) => ![e.to_email, e.reply_to].includes(pat.email)));
  no(await rpc(ana, "member_leave", { p_ws: ws, p_user: ray.id, p_to: pat.id }), /works with clients/);
  assert.ok((await rpc(ana, "member_role", { p_ws: ws, p_user: pat.id, p_role: null })).ok);
  assert.ok((await rpc(null, "book_open", { p_slug: pat.link })).data);
  // A colleague can't touch it, an admin can turn it off and add a day off.
  const off = (who) => api(who, "PATCH", `meeting_types?id=eq.${pat.type}&select=id`, { active: false });
  for (const who of [ray, ben]) assert.equal((await off(who)).data.length, 0);
  assert.equal((await off(adm)).data.length, 1);
  assert.equal((await ask(pat.link, {})).data.error, "Booking unavailable");
  const day = new Date(Date.now() + 864e5).toISOString().slice(0, 10);
  assert.equal((await api(ray, "PATCH", `${hours}&select=user_id`, { off: [day] })).data.length, 0);
  assert.equal((await api(adm, "PATCH", `${hours}&select=user_id`, { off: [day] })).data.length, 1);
});
