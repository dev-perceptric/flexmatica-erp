// What the onboarding workflows are told, against the real database and server, with a stand-in for Claritia: who gets told
// about, once, when, and what happens when telling fails. Needs the app, npm run stripe and npm run mail. Run with: npm run test:mail
import assert from "node:assert/strict";
import { test } from "node:test";
import { admin, ana, api, connect, client, mailJob, paid, person, rpc } from "./kit.mjs";

const { CLARITIA_API } = process.env;
const DAY = 86_400_000;
const claritia = (body) => fetch(`${CLARITIA_API}/_test`, { method: "POST", body: JSON.stringify(body) });
const heard = async (who) => (await fetch(`${CLARITIA_API}/_events?email=${encodeURIComponent(who.email)}`)).json();
const names = async (who) => (await heard(who)).map((e) => e.event);
const due = async (who, days = 0) => (await rpc(admin, "told_due", { p_now: new Date(Date.now() + days * DAY).toISOString() })).data.find((d) => d.email === who.email);
/** Tells what's due now, or as if it were some days on. */
const tell = (days = 0) => mailJob(new Date(Date.now() + days * DAY).toISOString());
const tips = { tips: "yes" };

test("a new agency is told about once, with its name and where its setup stands", async () => {
  const eve = await person("eve", tips);
  assert.equal(await due(eve), undefined, "nothing to say before the agency");
  const ws = (await rpc(eve, "create_workspace", { p_name: "Bright Search" })).data;
  // As the setup guide does right after.
  await api(eve, "PATCH", `workspaces?id=eq.${ws}`, { setup: { step: "agency", services: [] } });
  await Promise.all([tell(), tell(), tell()]);
  await tell();
  const [e, ...rest] = await heard(eve);
  assert.deepEqual(rest, []);
  assert.deepEqual([e.event, e.properties, e.add_contact, e.consent], ["account_created", { agency: "Bright Search" }, true, "soft_opt_in"]);
  assert.deepEqual(e.fields, { agency: "Bright Search", account_role: "owner", setup_finished: "no", stripe_connected: "no", quote_sent: "no", client_paid: "no", availability_set: "no", recently_active: "yes", clients_added: 0, monthly_clients: 0 });

  await api(eve, "PATCH", `workspaces?id=eq.${ws}`, { setup: null });
  await rpc(eve, "record_new", { p_ws: ws, p_type: "company", p_values: { name: "Client" } });
  await tell();
  const [, news, ...more] = await heard(eve);
  assert.deepEqual(more, []);
  assert.deepEqual([news.event, news.fields.setup_finished, news.fields.clients_added], ["account_updated", "yes", 1]);
});

test("nobody is told about without their yes, and nobody from before the question", async () => {
  const [no, old] = [await person("no", { tips: "no" }), await person("old")];
  for (const p of [no, old]) await rpc(p, "create_workspace", { p_name: "Quiet Agency" });
  await tell();
  assert.deepEqual([await names(no), await names(old)], [[], []]);
});

test("a sign-up without an agency is told about after a day, and not after four", async () => {
  const p = await person("half", tips);
  assert.equal(await due(p, 0.9), undefined);
  assert.equal(await due(p, 5), undefined);
  assert.deepEqual([(await due(p, 1.1)).event, (await due(p, 1.1)).facts], ["signup_unfinished", null]);
  await tell(1.1);
  assert.deepEqual(await names(p), ["signup_unfinished"]);
  assert.equal(await due(p, 2), undefined);
  await rpc(p, "create_workspace", { p_name: "Late Agency" });
  await tell();
  assert.deepEqual(await names(p), ["signup_unfinished", "account_created"]);
});

test("a teammate is told about as one", async () => {
  const boss = await person("boss", tips), mate = await person("mate", tips);
  const ws = (await rpc(boss, "create_workspace", { p_name: "Two People" })).data;
  const token = (await rpc(boss, "invite_create", { p_ws: ws, p_email: mate.email, p_role: "member" })).data;
  const r = await rpc(mate, "invite_accept", { p_token: token });
  assert.ok(r.ok, JSON.stringify(r.data));
  await tell();
  const [e] = await heard(mate);
  assert.deepEqual([e.event, e.properties.agency, e.fields.account_role], ["teammate_joined", "Two People", "member"]);
  assert.equal(await due(mate, 40).then((d) => d?.event), "account_updated", "a teammate who stays away only has a new fact");
});

test("the first payment is told about once, and an agency that stays away once each time", async () => {
  await connect();
  const res = await fetch(`${process.env.AUTH_URL}/user`, { method: "PUT", headers: { "Content-Type": "application/json", apikey: process.env.SUPABASE_PUBLISHABLE_KEY, Authorization: `Bearer ${ana.token}` }, body: JSON.stringify({ data: tips }) });
  assert.ok(res.ok);
  await tell();
  assert.deepEqual(await names(ana), ["account_created"]);
  assert.equal((await due(ana, 22)).event, "account_quiet");
  await tell(22);
  assert.notEqual((await due(ana, 30))?.event, "account_quiet", "once while they're away");
  await paid(await client());
  await tell();
  await tell();
  const all = await names(ana);
  assert.equal(all.filter((e) => e === "first_payment").length, 1);
  assert.equal((await heard(ana)).find((e) => e.event === "first_payment").fields.client_paid, "yes");
  assert.notEqual((await due(ana, 60))?.event, "account_quiet", "clients charged every month: not quiet");
});

test("a lost answer isn't told twice, and one nobody can take doesn't hold up the rest", async () => {
  const [lost, bad] = [await person("lost", tips), await person("bad", tips)];
  await claritia({ to: lost.email, next: ["lose"] });
  await claritia({ to: bad.email, next: ["invalid"] });
  await rpc(lost, "create_workspace", { p_name: "Lost" });
  await rpc(bad, "create_workspace", { p_name: "Bad" });
  await tell();
  await tell();
  await tell();
  assert.deepEqual([await names(lost), await names(bad)], [["account_created"], []]);
  assert.equal(await due(bad), undefined);
});

test("only the server can read or change it", async () => {
  for (const who of [null, ana]) {
    assert.ok(!(await rpc(who, "told_due", { p_now: new Date().toISOString() })).ok);
    assert.ok(!(await rpc(who, "told_done", { p_user: ana.id, p_event: "x", p_facts: {} })).ok);
    assert.ok(!(await rpc(who, "told_facts", { p_user: ana.id, p_now: new Date().toISOString() })).ok);
    const rows = await api(who, "GET", "told");
    assert.ok(!rows.ok || rows.data.length === 0);
  }
});
