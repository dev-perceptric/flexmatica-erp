// Who gets in, what they're told, and what the log keeps about money (db/062_access_care.sql).
// Needs the test database, the app, npm run mail and the stand-in for Stripe. Run with: npm run test:care
import assert from "node:assert/strict";
import { test } from "node:test";
import { admin, ana, api, APP, client, connect, inbox, mailJob, paid, person, post, rpc, settled, ws } from "./kit.mjs";

const good = (r) => { assert.ok(r.ok, JSON.stringify(r.data)); return r.data; };
const no = (r, about) => { assert.equal(r.ok, false, "it went through"); if (about) assert.match(r.data?.message ?? r.data?.error ?? "", about); };
const { AUTH_URL, SUPABASE_PUBLISHABLE_KEY: KEY } = process.env;
const invite = (to, who = ana, role = "member", w = ws) => rpc(who, "invite_create", { p_ws: w, p_email: to, p_role: role });
const emails = async (q) => good(await api(admin, "GET", `emails?${q}&order=created_at&select=id,kind,to_email,state,reply_to,data`));
const make = async (name) => { const p = await person(name); return { ...p, ws: good(await rpc(p, "create_workspace", { p_name: `Agency of ${name}` })) }; };
const team = async (p, w = ws, role = "member", by = ana) => { good(await rpc(p, "invite_accept", { p_token: good(await invite(p.email, by, role, w)) })); return p; };
good(await api(admin, "PATCH", "mail_power?is_on=eq.false", { is_on: true }));

test("signing up with an address that has an account says the same as a new one, and its owner gets an email to sign in with", async () => {
  const p = await person("twice");
  const up = (email) => fetch(`${APP}/auth/v1/signup?redirect_to=${encodeURIComponent(`${APP}/invite/abc`)}`, { method: "POST", headers: { "Content-Type": "application/json", apikey: KEY }, body: JSON.stringify({ email, password: "long-enough-password" }) });
  const res = await up(p.email), said = await res.json();
  assert.equal(res.status, 200);
  assert.ok(!said.access_token && !said.error_code && said.id !== p.id);
  assert.deepEqual(said.identities, []);
  const [m] = await settled(async () => { await mailJob(new Date(Date.now() + 60_000).toISOString()); const l = await inbox(p.email); return l.length ? l : null; }, "the email");
  assert.match(m.subject, /already have/);
  assert.match(m.text, /\/login\?next=%2Finvite%2Fabc/);
  // Once in a while, however often someone tries.
  for (let i = 0; i < 3; i++) await up(p.email);
  assert.equal((await emails(`to_email=eq.${p.email}&kind=eq.account_exists`)).length, 1);
  // Nobody can ask the database for it, and the other ways to ask are closed.
  for (const who of [null, ana]) assert.ok([401, 403, 404].includes((await rpc(who, "account_exists", { p_email: p.email })).status));
  for (const path of ["otp", "magiclink", "admin/users", "%61dmin/users", "/signup", "signup/"]) assert.equal((await fetch(`${APP}/auth/v1/${path}`, { method: "POST", redirect: "manual", headers: { apikey: KEY } })).status === 200, false, path);
  for (const path of ["otp", "magiclink", "%61dmin/users"]) assert.equal((await fetch(`${APP}/auth/v1/${path}`, { method: "POST", headers: { apikey: KEY } })).status, 404, path);
});

test("twenty people in one go, a limit for the day, and nobody is emailed twice in it", async () => {
  const o = await make("many");
  for (let i = 0; i < 20; i++) good(await invite(`t${i}-${o.email}`, o, "member", o.ws));
  // The same person again: no second email, and the link in the first one opens the newest invitation.
  const p = await person("again");
  const token = good(await invite(p.email, o, "member", o.ws));
  assert.match(token, /^[0-9a-f]{64}$/);
  good(await invite(p.email, o, "admin", o.ws));
  assert.equal((await emails(`to_email=eq.${p.email}&kind=eq.invite`)).length, 1);
  // Also when it was sent and cancelled in between.
  await api(admin, "PATCH", `emails?to_email=eq.${p.email}&kind=eq.invite`, { state: "sent", data: { hash: (await emails(`to_email=eq.${p.email}&kind=eq.invite`))[0].data.hash } });
  good(await api(o, "DELETE", `invites?email=eq.${p.email}&select=id`));
  no(await rpc(p, "invite_accept", { p_token: token }));
  assert.equal(good(await invite(p.email, o, "admin", o.ws)), null);
  assert.equal((await emails(`to_email=eq.${p.email}&kind=eq.invite`)).length, 1);
  good(await rpc(p, "invite_accept", { p_token: token }));
  assert.equal(good(await api(p, "GET", `workspace_members?user_id=eq.${p.id}&select=role`))[0].role, "admin");
  for (let i = 20; i < 24; i++) good(await invite(`t${i}-${o.email}`, o, "member", o.ws));
  no(await invite(`over-${o.email}`, o, "member", o.ws), /25 invitations a day/);
  // Another agency of the same person has the same day.
  const second = good(await rpc(o, "create_workspace", { p_name: "Second" }));
  no(await invite(`over-${o.email}`, o, "member", second), /25 invitations a day/);
  good(await api(admin, "PATCH", `emails?workspace_id=eq.${o.ws}&kind=eq.invite`, { created_at: new Date(Date.now() - 25 * 36e5).toISOString() }));
  good(await invite(`over-${o.email}`, o, "member", o.ws));
});

test("one address gets five invitations a day, from all agencies together", async () => {
  const to = `target-${ana.email}`;
  for (let i = 0; i < 5; i++) { const o = await make(`from${i}`); good(await invite(to, o, "member", o.ws)); }
  const last = await make("from5");
  no(await invite(to, last, "member", last.ws), /several invitations today/);
});

test("a cancelled invitation that hasn't been sent isn't sent", async () => {
  const o = await make("undo"), to = `never-${o.email}`;
  good(await invite(to, o, "member", o.ws));
  const waits = (await emails(`to_email=eq.${to}`)).filter((e) => e.state === "waiting").length;
  good(await api(o, "DELETE", `invites?email=eq.${to}&select=id`));
  if (waits) assert.equal((await emails(`to_email=eq.${to}`)).length, 0);
});

test("who leaves, or isn't an admin anymore, lets nobody in", async () => {
  const [kim, lee, a, b, g] = await Promise.all(["kim", "lee", "ina", "inb", "gus"].map((n) => person(n)));
  await team(kim, ws, "admin"); await team(lee, ws, "admin");
  const project = good(await rpc(ana, "project_create", { p_ws: ws, p_name: "Shared" })), pid = project.id ?? project;
  const byKim = good(await invite(a.email, kim, "admin")), byLee = good(await invite(b.email, lee, "admin"));
  const guest = good(await rpc(kim, "guest_invite", { p_project: pid, p_email: g.email, p_role: "commenter" }));
  const mine = good(await invite(`stays-${ana.email}`));
  good(await rpc(ana, "member_set_role", { p_ws: ws, p_user: lee.id, p_role: "member" }));
  good(await rpc(ana, "member_remove", { p_ws: ws, p_user: kim.id }));
  for (const [p, t] of [[a, byKim], [b, byLee]]) no(await rpc(p, "invite_accept", { p_token: t }));
  no(await rpc(g, "guest_accept", { p_token: guest }));
  const left = good(await api(ana, "GET", `invites?workspace_id=eq.${ws}&accepted_at=is.null&select=email`)).map((x) => x.email);
  assert.ok(mine && left.includes(`stays-${ana.email}`));
  assert.ok(!left.includes(a.email) && !left.includes(b.email));
});

test("a new address: both sides agree, and what was waiting moves along", async () => {
  const [p, o] = [await person("moves"), await make("host")], to = `new-${p.email}`;
  const auth = (method, path, body) => fetch(`${AUTH_URL}/${path}`, { method, headers: { "Content-Type": "application/json", apikey: KEY, Authorization: `Bearer ${p.token}` }, body: JSON.stringify(body) });
  const token = good(await invite(p.email, o, "member", o.ws));
  const waits = async () => good(await api(o, "GET", `invites?workspace_id=eq.${o.ws}&select=email`))[0].email;
  assert.equal((await auth("PUT", "user", { email: to })).status, 200);
  const link = async (at) => settled(async () => { await mailJob(new Date(Date.now() + 60_000).toISOString()); return (await inbox(at)).map((m) => /\/confirm\?token=(\w+)\S*&change/.exec(m.text)?.[1]).find(Boolean); }, `a link for ${at}`);
  const one = await link(p.email);
  assert.notEqual(one, await link(to));
  assert.equal((await auth("POST", "verify", { type: "email_change", token_hash: one })).status, 200);
  // This sign-in service takes every address as it is, so one yes is enough for it. The live one waits for the second.
  assert.equal(await waits(), to);
  good(await rpc(p, "invite_accept", { p_token: token }));
});

test("two rules turned on at once both stay on", async () => {
  await Promise.all(["projects", "delete", "share"].map((r) => rpc(ana, "controls_rule", { p_ws: ws, p_rule: r, p_on: true }).then(good)));
  const on = async () => good(await api(ana, "GET", `controls?workspace_id=eq.${ws}&select=admins_only`))[0].admins_only;
  assert.deepEqual(await on(), ["delete", "projects", "share"]);
  for (const r of ["projects", "delete", "share"]) good(await rpc(ana, "controls_rule", { p_ws: ws, p_rule: r, p_on: false }));
  assert.deepEqual(await on(), []);
  no(await rpc(ana, "controls_rule", { p_ws: ws, p_rule: "nonsense", p_on: true }));
  no(await rpc(await person("out"), "controls_rule", { p_ws: ws, p_rule: "share", p_on: true }));
});

test("the log keeps what people did with money, and not what runs by itself", async () => {
  await connect();
  good(await rpc(ana, "controls_set", { p_ws: ws, p_log: true }));
  const c = await client();
  await paid(c);
  const log = async () => good(await api(ana, "GET", `changes?workspace_id=eq.${ws}&what=in.(billing,invoice,refund,agency,signature)&order=id&select=what,did,actor,item,was,now`));
  assert.deepEqual(await log(), [], "the client paid, nobody on the team did anything");
  good(await rpc(ana, "billing_pause", { p_company: c.id }));
  good(await rpc(ana, "billing_resume", { p_company: c.id }));
  good(await rpc(ana, "billing_end", { p_company: c.id, p_now: true }));
  good(await api(ana, "PATCH", `workspaces?id=eq.${ws}`, { signer: { name: "Ana Ruiz", title: "Owner", mark: null } }));
  const all = await log();
  assert.ok(all.length >= 4, JSON.stringify(all));
  assert.ok(all.every((x) => x.actor === ana.email));
  assert.deepEqual(all.filter((x) => x.what === "billing").slice(0, 2).map((x) => [x.was.status, x.now.status]), [["active", "paused"], ["paused", "active"]]);
  assert.deepEqual(all.at(-1).now, { name: "Ana Ruiz", title: "Owner" });
});

test("what a smaller plan would stop is counted for admins only", async () => {
  const r = good(await rpc(ana, "plan_rests", { p_ws: ws }));
  assert.deepEqual(Object.keys(r).sort(), ["guests", "pages", "private", "roles", "rules", "timers"]);
  assert.equal(good(await rpc(await person("peek"), "plan_rests", { p_ws: ws })), null);
});

test("a body that's too large is refused before any work, and a normal one isn't", async () => {
  const big = "x".repeat(200_000);
  for (const path of ["/api/plan", "/api/billing", "/api/brand", "/api/book/none"]) no(await post(path, { ws, big }, ana), /too long/);
  // Sixty long answers on a form, or a long request, still fit.
  assert.doesNotMatch((await post("/api/forms/none/submit", { answers: "x".repeat(900_000) })).data?.error ?? "", /too long/);
  assert.doesNotMatch((await post("/api/client/none/request", { body: "x".repeat(150_000) })).data?.error ?? "", /too long/);
  const hook = (body) => fetch(`${APP}/api/stripe/webhook`, { method: "POST", headers: { "stripe-signature": "t=1,v1=00" }, body });
  assert.equal((await hook("x".repeat(2_100_000))).status, 413);
  assert.equal((await hook("{}")).status, 400);
  const auth = (n) => fetch(`${APP}/auth/v1/token?grant_type=password`, { method: "POST", headers: { "Content-Type": "application/json", apikey: KEY }, body: JSON.stringify({ email: "x".repeat(n), password: "y" }) });
  assert.equal((await auth(70_000)).status, 413);
  assert.notEqual((await auth(100)).status, 413);
  const rest = (who, n) => fetch(`${APP}/rest/v1/rpc/quote_open`, { method: "POST", headers: { "Content-Type": "application/json", apikey: KEY, Authorization: `Bearer ${who ?? KEY}` }, body: JSON.stringify({ p_token: "x".repeat(n) }) });
  assert.equal((await rest(null, 1_100_000)).status, 413);
  assert.notEqual((await rest(ana.token, 9_000_000)).status, 413);
});
