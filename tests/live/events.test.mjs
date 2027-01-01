// Telling other apps what happened: webhooks against a server of our own, Slack against the stand-in for Composio.
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { after, test } from "node:test";
import { hooks } from "../../dev/fake-hooks.mjs";
import { admin, ana, api, APP, bank, ben, card, client, connect, fake, get, line, MONTH, paid, pay, person, post, rpc, signed, ws } from "./kit.mjs";

const server = await hooks();
after(() => server.stop());
const { COMPOSIO_API } = process.env;
const composio = async (body = {}) => (await fetch(`${COMPOSIO_API}/_test`, { method: "POST", body: JSON.stringify(body) })).json();
const step = (name, more = {}, who = ana) => post("/api/integrations", { ws, step: name, ...more }, who);
const ok = async (name, more) => { const r = await step(name, more); assert.ok(!r.data.error, `${name}: ${r.data.error}`); return r.data; };
const all = ["client.added", "quote.viewed", "quote.signed", "quote.declined", "payment.received", "payment.failed", "agreement.ending"];
const deliveries = (more = "") => get(`deliveries?workspace_id=eq.${ws}&select=*,events(id,type,at,data,path,test)&order=created_at${more}`);
/** Lets everything that waits go now. The app looks every few seconds. */
const now = (more = "") => api(admin, "PATCH", `deliveries?workspace_id=eq.${ws}&state=eq.waiting${more}`, { next_at: "2020-01-01T00:00:00Z" });
const until = async (check, what) => { for (let i = 0; i < 120; i++) { const x = await check(); if (x) return x; await new Promise((r) => setTimeout(r, 100)); } assert.fail(`never happened: ${what}`); };
const gotOf = (type, path = "/a") => server.got.filter((g) => g.path === path && g.body.type === type && !g.body.test);
const heard = (type, test_ = () => true) => until(() => gotOf(type).find((g) => test_(g.body.data)), type);
let main;

test("only owners and admins set it up, and only addresses on the open internet", async () => {
  await connect();
  const kim = await person("kim");
  const token = (await rpc(ana, "invite_create", { p_ws: ws, p_email: kim.email, p_role: "member" })).data;
  assert.ok((await rpc(kim, "invite_accept", { p_token: token })).ok);
  for (const who of [ben, kim]) for (const s of ["save", "test", "retry", "switch", "secret", "remove", "slack_connect", "slack_channels", "slack_save", "slack_project"]) assert.match((await step(s, { url: "https://hooks.test/x", types: all }, who)).data.error, /Owner or admin/, s);
  const no = async (url) => (await step("save", { url, types: all })).data.error;
  assert.match(await no(""), /Address required/);
  assert.match(await no("hooks"), /not a web address/);
  assert.match(await no("http://hooks.test/a"), /https/);
  assert.match(await no("https://me:pw@hooks.test/a"), /password/);
  for (const inside of ["https://127.0.0.1/", "https://10.0.0.5:8080/x", "https://169.254.169.254/latest/meta-data", "https://[::1]/", "https://[::ffff:127.0.0.1]/", "https://2130706433/", "https://localhost/x"]) assert.match(await no(inside), /public internet/, inside);
  assert.match(await no("https://no-such-name.invalid/"), /not found/);
  assert.match((await step("save", { url: "https://hooks.test/a", types: ["made.up"] })).data.error, /At least one event/);
  main = (await ok("save", { url: "https://hooks.test/a", types: all })).id;
  assert.match(await no("https://hooks.test/a"), /already in use/);
  // The secret isn't in the list, and only an admin can ask for it.
  assert.equal((await api(ana, "GET", "hooks?select=secret")).ok, false);
  assert.match((await rpc(ana, "hook_secret", { p_id: main })).data, /^whsec_[A-Za-z0-9+/]{32}$/);
  for (const who of [ben, kim]) {
    assert.match((await rpc(who, "hook_secret", { p_id: main })).data.message, /not found/);
    for (const t of ["hooks?select=id", "events?select=id", "deliveries?select=id"]) assert.deepEqual((await api(who, "GET", t)).data, [], t);
  }
  assert.equal((await api(ana, "PATCH", `hooks?id=eq.${main}`, { url: "https://127.0.0.1/" })).ok, false, "only the server, which checks the address");
});

test("a test arrives signed, and the signature checks out", async () => {
  assert.equal((await ok("test", { id: main })).state, "sent");
  const g = server.got.at(-1);
  assert.deepEqual([g.body.test, g.body.type, g.body.url, g.body.data.client.name], [true, "quote.signed", null, "Example Client"]);
  const secret = (await rpc(ana, "hook_secret", { p_id: main })).data;
  const sign = (s) => `v1,${createHmac("sha256", Buffer.from(s.slice(6), "base64")).update(`${g.headers["webhook-id"]}.${g.headers["webhook-timestamp"]}.${g.text}`).digest("base64")}`;
  assert.equal(g.headers["webhook-signature"], sign(secret));
  assert.equal(g.headers["webhook-id"], g.body.id);
  assert.ok(Math.abs(Date.now() / 1000 - Number(g.headers["webhook-timestamp"])) < 10);
  // A new secret, and the old one signs along for a day.
  await ok("secret", { id: main });
  await ok("test", { id: main });
  const h = server.got.at(-1);
  const both = h.headers["webhook-signature"].split(" ");
  const resign = (s) => `v1,${createHmac("sha256", Buffer.from(s.slice(6), "base64")).update(`${h.headers["webhook-id"]}.${h.headers["webhook-timestamp"]}.${h.text}`).digest("base64")}`;
  const second = (await rpc(ana, "hook_secret", { p_id: main })).data;
  assert.deepEqual(both, [resign(second), resign(secret)]);
  // Replaced again the same day: each old one keeps its own day.
  await ok("secret", { id: main });
  await ok("test", { id: main });
  const k = server.got.at(-1);
  const third = (s) => `v1,${createHmac("sha256", Buffer.from(s.slice(6), "base64")).update(`${k.headers["webhook-id"]}.${k.headers["webhook-timestamp"]}.${k.text}`).digest("base64")}`;
  assert.deepEqual(k.headers["webhook-signature"].split(" "), [third((await rpc(ana, "hook_secret", { p_id: main })).data), third(second), third(secret)]);
  for (let i = 3; i <= 10; i++) await ok("secret", { id: main });
  assert.match((await step("secret", { id: main })).data.error, /replaced 10 times today/);
  // A day later the old ones are gone.
  await rpc(admin, "events_tick", { p_now: new Date(Date.now() + 25 * 3_600_000).toISOString() });
  await ok("test", { id: main });
  assert.equal(server.got.at(-1).headers["webhook-signature"].split(" ").length, 1);
});

test("a client, their quote and their payments are told, each once, with nothing that opens anything", async () => {
  const c = await client();
  const [w] = await deliveries("&state=eq.waiting");
  assert.equal(w.events.type, "client.added");
  assert.ok(Date.parse(w.next_at) > Date.now() + 5000, "its person may still be on the way");
  await now();
  const added = await heard("client.added");
  assert.deepEqual([added.body.data.client.id, added.body.data.client.contact_name], [c.id, "Ana Ruiz"]);
  assert.equal(added.body.url, `${APP}/clients/${c.id}`);

  const q = await signed(c);
  await pay(q).then(async ({ data }) => card(data.url, "4242424242424242"));
  assert.equal((await post(`/api/pay/${q.token}`, { check: true })).data.state, "paid");
  const s = await heard("quote.signed");
  assert.deepEqual([s.body.data.quote.number, s.body.data.quote.monthly, s.body.data.quote.one_time, s.body.data.signed_by, s.body.url], [q.number, 1800, 500, "Ana Ruiz", `${APP}/quotes/${q.id}`]);
  const p = await heard("payment.received");
  const numbers = (await get(`invoices?company_id=eq.${c.id}&status=eq.paid&select=number`)).map((i) => i.number).sort();
  assert.deepEqual([p.body.data.payment.amount, p.body.data.payment.method, p.body.data.payment.invoices], [2300, "card", [...new Set(numbers)]]);

  const d = (await api(ana, "POST", "quotes?select=id,token", { workspace_id: ws, company_id: c.id, contact_id: c.who, title: "More", lines: MONTH })).data[0];
  await rpc(ana, "quote_send", { p_id: d.id });
  for (let i = 0; i < 2; i++) await rpc(null, "quote_seen", { p_token: d.token });
  await rpc(null, "quote_decline", { p_token: d.token, p_version: 1, p_reason: "Not now" });
  assert.equal((await heard("quote.declined")).body.data.reason, "Not now");
  await until(async () => !(await deliveries("&state=eq.waiting")).length, "all sent");
  const seen = server.got.filter((g) => !g.body.test);
  assert.equal(new Set(seen.map((g) => g.body.id)).size, seen.length, "nothing twice");
  assert.equal(gotOf("quote.viewed").filter((g) => g.body.data.quote.id === d.id).length, 1);
  const everything = seen.map((g) => g.text).join("\n");
  const secrets = [q.token, d.token, ...(await get(`billing?company_id=eq.${c.id}&select=token`)).map((b) => b.token), ...(await get(`invoices?company_id=eq.${c.id}&select=token`)).map((i) => i.token), "4242"];
  for (const x of secrets) assert.ok(!everything.includes(x), "no token and no card");
});

test("a payment recorded by hand, a refused card and a bank that says no", async () => {
  const c = await client();
  const s = (await api(ana, "POST", "sales?select=id", { workspace_id: ws, company_id: c.id, contact_id: c.who, lines: [line({ name: "Website", price: 120000, every: "once" })] })).data[0];
  assert.ok((await rpc(ana, "sale_send", { p_id: s.id })).ok);
  assert.ok((await rpc(ana, "sale_record", { p_id: s.id, p_what: "check" })).ok);
  assert.deepEqual((await heard("payment.received", (d) => d.client.id === c.id)).body.data.payment.method, "check");

  // The next month is refused on a card that worked the first time.
  const k = await client();
  await paid(k, { lines: MONTH });
  await api(admin, "PATCH", `billing?company_id=eq.${k.id}`, { next_on: "2032-01-10" });
  await fake({ saved: "insufficient_funds" });
  await fetch(`${APP}/api/jobs/billing`, { method: "POST", headers: { Authorization: `Bearer ${process.env.JOB_SECRET}` }, body: JSON.stringify({ now: "2032-01-10T16:00:00Z" }) });
  await fake({ saved: null });
  const f = await heard("payment.failed", (d) => d.client.id === k.id);
  assert.equal(f.body.data.payment.method, "card");
  assert.ok(f.body.data.reason && f.body.data.payment.invoices.length);
  assert.equal(gotOf("payment.failed").filter((g) => g.body.data.client.id === k.id).length, 1);

  await api(ana, "PATCH", `workspaces?id=eq.${ws}`, { pay_bank: true });
  const b = await client();
  const q = await signed(b, { lines: MONTH });
  const { data } = await pay(q, { way: "bank" });
  await bank(data.url);
  await post(`/api/pay/${q.token}`, { check: true });
  const [y] = await until(async () => { const r = (await api(admin, "GET", `payments?company_id=eq.${b.id}&select=intent,state`)).data; return r.length ? r : null; }, "the bank payment");
  assert.equal(y.state, "processing");
  assert.equal(gotOf("payment.received").filter((g) => g.body.data.client.id === b.id).length, 0, "not before the bank says so");
  await fake({ bank: y.intent, end: "failed" });
  assert.equal((await heard("payment.failed", (d) => d.client.id === b.id)).body.data.payment.method, "bank");
  await until(async () => !(await deliveries("&state=eq.waiting&tries=gt.0")).length, "sent");
  await api(ana, "PATCH", `workspaces?id=eq.${ws}`, { pay_bank: false });
  assert.equal(gotOf("payment.failed").filter((g) => g.body.data.client.id === b.id).length, 1, "the bank's no is one event");
});

test("an agreement that ends within 30 days is told once", async () => {
  const c = await client();
  await paid(c, { lines: MONTH, min_months: 3 });
  const tick = () => rpc(admin, "events_tick", { p_now: new Date().toISOString() });
  assert.ok((await tick()).ok);
  assert.equal((await api(admin, "GET", `events?company_id=eq.${c.id}&type=eq.agreement.ending&select=id`)).data.length, 0);
  const day = new Date(Date.now() + 20 * 86_400_000).toISOString().slice(0, 10);
  await api(admin, "PATCH", `billing?company_id=eq.${c.id}`, { min_until: day });
  await tick();
  await tick();
  const e = await heard("agreement.ending");
  assert.deepEqual([e.body.data.client.id, e.body.data.agreement], [c.id, { ends_on: day, final_payment: false, monthly: 1800, currency: "USD" }]);
  assert.equal((await api(admin, "GET", `events?company_id=eq.${c.id}&type=eq.agreement.ending&select=id`)).data.length, 1);
});

test("a no is tried again later, and one that comes back is left alone", async () => {
  const other = (await ok("save", { url: "https://hooks.test/again", types: ["client.added"] })).id;
  server.answers["/again"] = [500, { status: 503, headers: { "retry-after": "900" } }, { status: 302, headers: { location: "https://hooks.test/b" } }, "hang up"];
  const c = await client();
  const mine = async () => (await deliveries(`&hook_id=eq.${other}`))[0];
  for (const [n, answer, note, wait] of [[1, 500, "The address answered 500", 4], [2, 503, "The address answered 503", 890], [3, 302, "The address redirects to another one", 1500], [4, null, "The connection was closed", 6000]]) {
    await now();
    const d = await until(async () => { const x = await mine(); return x.tries === n && !x.leased_until ? x : null; }, `try ${n}`);
    assert.deepEqual([d.state, d.answer, d.note], ["waiting", answer, note]);
    if (n > 1) assert.ok(Date.parse(d.next_at) - Date.now() > wait * 1000, `${n}: ${d.next_at}`);
  }
  assert.equal(server.got.filter((g) => g.path === "/b").length, 0, "a redirect isn't followed");
  await now();
  const d = await until(async () => { const x = await mine(); return x.state === "sent" ? x : null; }, "delivered");
  assert.deepEqual([d.tries, d.answer, d.note], [5, 200, null]);
  const same = gotOf("client.added", "/again").filter((g) => g.body.data.client.id === c.id);
  assert.equal(same.length, 5);
  assert.equal(new Set(same.map((g) => g.text)).size, 1, "the same body every time");
  assert.equal((await ok("retry", { ids: [d.id] })).count, 0, "what's delivered isn't sent again");
  await ok("remove", { id: other });
});

test("an address that doesn't answer holds up nobody else", async () => {
  const slow = (await ok("save", { url: "https://hooks.test/slow", types: ["client.added"] })).id;
  server.answers["/slow always"] = "hang";
  await client();
  await now(`&hook_id=eq.${slow}`);
  await until(() => gotOf("client.added", "/slow").length, "the slow one is asked");
  // While that one waits for its 15 seconds, the others hear what happens.
  const at = Date.now(), c = await client();
  await now(`&hook_id=eq.${main}`);
  await until(() => gotOf("client.added").some((g) => g.body.data.client.id === c.id), "the other address");
  assert.ok(Date.now() - at < 9000, `${Date.now() - at} ms`);
  assert.equal(gotOf("client.added", "/slow").length, 1, "nothing more is sent to it meanwhile");
  delete server.answers["/slow always"];
  await ok("remove", { id: slow });
});

test("an address that is gone, or silent for days, is turned off and shows on Home", async () => {
  const quiet = (await ok("save", { url: "https://hooks.test/quiet", types: ["client.added"] })).id;
  server.answers["/quiet always"] = 500;
  await ok("switch", { id: main, active: false });
  const c = await client();
  await api(admin, "PATCH", `deliveries?hook_id=eq.${quiet}`, { tries: 9, next_at: "2020-01-01T00:00:00Z" });
  await until(async () => (await get(`hooks?id=eq.${quiet}&select=active,problem`))[0].problem, "turned off");
  assert.deepEqual((await get(`hooks?id=eq.${quiet}&select=active,problem`))[0], { active: false, problem: "failing" });
  const needs = async () => (await rpc(ana, "home", { p_ws: ws })).data.needs.filter((n) => n.kind === "hook");
  assert.deepEqual((await needs()).map((n) => [n.name, n.note, n.title]), [["hooks.test", "failing", "web"]]);
  // Turned on again, what failed can go.
  delete server.answers["/quiet always"];
  await ok("switch", { id: quiet, active: true });
  assert.deepEqual(await needs(), []);
  const [d] = (await deliveries(`&hook_id=eq.${quiet}`));
  assert.equal(d.state, "failed");
  assert.equal((await ok("retry", { ids: [d.id] })).count, 1);
  await until(() => gotOf("client.added", "/quiet").at(-1)?.body.data.client.id === c.id && server.got.length, "again");
  server.answers["/quiet"] = [410];
  await client();
  await now(`&hook_id=eq.${quiet}`);
  await until(async () => (await get(`hooks?id=eq.${quiet}&select=active,problem`))[0].problem === "gone", "gone");
  assert.equal((await deliveries("&events.type=eq.client.added")).filter((x) => x.hook_id === main && x.events?.data.client.name === "Client 9").length, 0);
  // Corrected, it's on again at once, and what waited goes to the new address.
  await ok("save", { id: quiet, url: "https://hooks.test/louder", types: ["client.added"] });
  assert.deepEqual((await get(`hooks?id=eq.${quiet}&select=active,problem`))[0], { active: true, problem: null });
  const k = await client();
  await now(`&hook_id=eq.${quiet}`);
  await until(() => gotOf("client.added", "/louder").some((g) => g.body.data.client.id === k.id), "the new address");
  // One that someone turned off stays off.
  await ok("switch", { id: quiet, active: false });
  await ok("save", { id: quiet, url: "https://hooks.test/quiet", types: ["client.added"] });
  assert.equal((await get(`hooks?id=eq.${quiet}&select=active`))[0].active, false);
  await ok("remove", { id: quiet });
  assert.deepEqual(await deliveries(`&hook_id=eq.${quiet}`), []);
});

test("nobody listens, nothing is written down", async () => {
  await ok("switch", { id: main, active: false });
  const was = (await api(admin, "GET", `events?workspace_id=eq.${ws}&select=id`)).data.length;
  await client();
  assert.equal((await api(admin, "GET", `events?workspace_id=eq.${ws}&select=id`)).data.length, was);
  await ok("remove", { id: main });
});

async function signIn(how = "ok") {
  const { data } = await step("slack_connect");
  assert.ok(data.url, JSON.stringify(data));
  const back = new URL((await fetch(data.url, { method: "POST", redirect: "manual", body: new URLSearchParams({ how }) })).headers.get("location"));
  assert.equal(back.origin + back.pathname, `${APP}/settings/integrations`);
  return back.searchParams.get("slack");
}
const slack = async () => (await api(admin, "GET", `hooks?workspace_id=eq.${ws}&kind=eq.slack`)).data[0] ?? null;

test("Slack connects, and one channel gets what happens", async () => {
  assert.equal((await step("slack_finish", { attempt: await signIn("no") })).data.error, "Slack wasn't connected");
  assert.equal(await slack(), null);
  const attempt = await signIn();
  assert.match((await post("/api/accounting", { ws, step: "finish", attempt }, ana)).data.error, /expired/, "not a sign-in to the books");
  await ok("slack_finish", { attempt });
  assert.match((await step("slack_finish", { attempt })).data.error, /expired/);
  let h = await slack();
  assert.deepEqual([h.team, h.channel_id, h.active, h.types.includes("quote.viewed")], ["Bright Search", null, true, false]);
  assert.match((await step("test", { id: h.id })).data.error, /Channel required/);
  assert.deepEqual((await ok("slack_channels")).channels.map((c) => [c.name, c.private]), [["general", false], ["owners", true], ["sales", false], ["wins", false]]);
  assert.match((await step("slack_save", { channel: "C0NOTTHEIRS", types: all })).data.error, /not available/);
  // What happened before the channel was picked goes there once it is.
  const c = await client();
  await ok("slack_save", { channel: "C02SALES", types: ["client.added", "quote.signed"] });
  h = await slack();
  const posts = async () => (await composio({ slack: h.account })).posts;
  assert.deepEqual((await composio({ slack: h.account })).joined, ["C02SALES"]);
  await now();
  const [first] = await until(async () => { const p = await posts(); return p.length ? p : null; }, "a message");
  assert.equal(first.channel, "C02SALES");
  assert.match(first.blocks[0].text.text, new RegExp(`^New client: \\*Client \\d+\\*\\n<${APP}/clients/${c.id}\\|Open client>$`));
  assert.equal((await ok("test", { id: h.id })).state, "sent");
  assert.match((await posts()).at(-1).blocks[0].text.text, /^Test: \*Example Client\* signed quote 104/);

  // Many at once are one message.
  await Promise.all(Array.from({ length: 8 }, () => client()));
  await now();
  await until(async () => !(await deliveries("&state=eq.waiting")).length, "sent");
  assert.match((await posts()).at(-1).blocks[0].text.text, /^8 clients added: /);
});

test("a project posts to a channel of its own, and one that closes only stops that project", async () => {
  const h = await slack();
  await ok("slack_save", { channel: "C02SALES", types: ["client.added"] });
  const project = async (name) => (await rpc(ana, "project_create", { p_ws: ws, p_name: name })).data;
  const site = await project("Website"), shop = await project("Shop");
  assert.match((await step("slack_project", { project: site, channel: "C0NOTTHEIRS", types: ["task.created"] })).data.error, /not available/);
  assert.match((await step("slack_project", { project: site, channel: "C03WINS", types: ["client.added"] })).data.error, /At least one event/);
  assert.match((await step("slack_project", { project: ws, channel: "C03WINS", types: ["task.created"] })).data.error, /not found/);
  await ok("slack_project", { project: site, channel: "C03WINS", types: ["task.created", "task.commented"] });
  await ok("slack_project", { project: shop, channel: "C02SALES", types: ["task.created"] });
  const own = async (id) => (await api(admin, "GET", `project_slack?project_id=eq.${id}`)).data[0] ?? null;
  assert.deepEqual([(await own(site)).channel_name, (await own(site)).types], ["wins", ["task.created", "task.commented"]]);
  const posts = async () => (await composio({ slack: h.account })).posts;
  const add = async (project_id, title) => (await api(ana, "POST", "tasks?select=id", { workspace_id: ws, project_id, title })).data[0].id;
  const before = (await posts()).length;
  await add(site, "Home page");
  await client();
  await now();
  await until(async () => !(await deliveries("&state=eq.waiting")).length, "sent");
  const said = (await posts()).slice(before).map((x) => [x.channel, x.blocks[0].text.text.split("\n")[0].replace(/\d+/g, "N")]).sort();
  assert.deepEqual(said, [["C02SALES", "New client: *Client N*"], ["C03WINS", "Someone added *WEB-N Home page*"]].map(([c, t]) => [c, t.replace("Someone", said.find((x) => x[0] === c)[1].split(" added")[0])]));
  // Its channel closes: the project says so, the agency's channel and the other project go on.
  await composio({ slack: h.account, set: { closed: ["C03WINS"] } });
  await add(site, "About page");
  await add(shop, "Cart");
  await now();
  await until(async () => (await own(site)).problem === "channel", "the project's channel closed");
  await until(async () => /Cart/.test((await posts()).at(-1).blocks[0].text.text), "the other project");
  assert.deepEqual([(await slack()).problem, (await own(shop)).problem], [null, null]);
  await composio({ slack: h.account, set: { closed: [] } });
  await ok("slack_project", { project: site, channel: "C01GENERAL", types: ["task.created"] });
  for (const id of [site, shop]) await ok("slack_project", { project: id });
  assert.equal(await own(site), null);
  await now();
  await until(async () => !(await deliveries("&state=eq.waiting")).length, "nothing waits");
});

test("a channel that closed and a sign-in that ended wait for the agency, and then go on", async () => {
  let h = await slack();
  await composio({ slack: h.account, set: { closed: ["C02SALES"] } });
  await client();
  await now();
  await until(async () => (await slack()).problem === "channel", "channel closed");
  assert.equal((await deliveries("&state=eq.waiting")).length, 1);
  assert.equal((await rpc(ana, "home", { p_ws: ws })).data.needs.find((n) => n.kind === "hook").name, "Slack");
  await ok("slack_save", { channel: "C03WINS", types: ["client.added"] });
  await now();
  const posts = async () => (await composio({ slack: h.account })).posts;
  await until(async () => (await posts()).at(-1).channel === "C03WINS", "the other channel");

  await composio({ slack: h.account, set: { no: "token_revoked" } });
  await client();
  await now();
  await until(async () => (await slack()).problem === "signed_out", "signed out");
  assert.match((await step("slack_channels")).data.error, /expired/);
  const old = h.account;
  await ok("slack_finish", { attempt: await signIn() });
  h = await slack();
  assert.deepEqual([h.problem, h.channel_id, h.account === old], [null, "C03WINS", false], "the same workspace keeps its channel");
  assert.ok(!(await composio()).accounts.some((a) => a.id === old), "the old sign-in is gone");
  await now();
  await until(async () => (await posts()).length === 1, "what waited");
  await ok("remove", { id: h.id });
  assert.equal(await slack(), null);
  assert.ok(!(await composio()).accounts.some((a) => a.user === ws && a.toolkit === "slack"));
});
