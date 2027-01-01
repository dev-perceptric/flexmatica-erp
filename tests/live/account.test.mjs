// The emails for a password and a new address: only through the sign-in service, never to flood someone, and off while the app
// can't send. Needs the app and npm run mail. Run with: npm run test:mail
import assert from "node:assert/strict";
import { test } from "node:test";
import { admin, ana, api, APP, mails, person, rpc, ws } from "./kit.mjs";

const { AUTH_URL, SUPABASE_PUBLISHABLE_KEY: KEY } = process.env;
const recover = async (email, body = {}) => {
  const res = await fetch(`${AUTH_URL}/recover`, { method: "POST", headers: { "Content-Type": "application/json", apikey: KEY }, body: JSON.stringify({ email, ...body }) });
  return { status: res.status, data: await res.json() };
};
const event = (email, token, type = "recovery") => ({ user: { email }, email_data: { token_hash: token, email_action_type: type, redirect_to: "" } });

test("a reset is one email with its own link, and the link is erased once it's sent", async () => {
  const p = await person("reset");
  assert.equal((await recover(p.email)).status, 200);
  const [m] = await mails(p.email, 1);
  assert.match(m.text, new RegExp(`${APP}/password\\?token=\\w+`));
  assert.equal(m.reply_to, undefined);
  const [row] = (await api(admin, "GET", `emails?to_email=eq.${p.email}`)).data;
  assert.deepEqual([row.workspace_id, row.kind, row.data.token], [null, "account_password", undefined]);
});

test("only the sign-in service can ask for one, and no one can read them", async () => {
  for (const who of [null, ana]) assert.ok([401, 403, 404].includes((await rpc(who, "account_mail", { event: event("x@example.test", "t") })).status));
  assert.deepEqual((await api(ana, "GET", "emails?workspace_id=is.null&select=id")).data, []);
  assert.ok([401, 403, 404].includes((await rpc(ana, "server_state", {})).status));
});

test("an address hears from us five times an hour at most", async () => {
  const p = await person("flood");
  await api(admin, "POST", "emails", Array.from({ length: 5 }, (_, i) => ({ kind: "account_password", once: `account:${p.email}:${i}`, to_email: p.email, state: "sent" })));
  const r = await recover(p.email);
  assert.deepEqual([r.status, r.data.msg], [429, "Too many emails. Please try again in an hour"]);
});

test("the version page answers without anything private", async () => {
  const v = await (await fetch(`${APP}/api/version`)).json();
  assert.deepEqual(Object.keys(v).sort(), ["app", "backup", "backup_away", "commit", "database", "held", "migrations", "troubles"]);
  assert.equal(v.database, true);
  assert.deepEqual([v.held, typeof v.troubles], [null, "number"]);
});

test("a flood of made-up sign-ups never keeps anyone from a new password, or the invited from joining", async () => {
  const p = await person("real");
  const flood = Array.from({ length: 500 }, (_, i) => ({ kind: "account_confirm", once: `flood:${p.email}:${i}`, to_email: `flood-${i}@example.test`, state: "sent" }));
  const r = await api(admin, "POST", "emails", flood);
  assert.ok(r.ok, JSON.stringify(r.data));
  try {
    // Made by the sign-in service itself, with nothing confirmed yet.
    const made = async (name) => { const email = `${name}-${Date.now()}@example.test`; const res = await fetch(`${AUTH_URL}/admin/users`, { method: "POST", headers: { "Content-Type": "application/json", apikey: KEY, Authorization: `Bearer ${admin.token}` }, body: JSON.stringify({ email, password: "correct horse battery", email_confirm: false }) }); assert.ok(res.ok, await res.clone().text()); return email; };
    const resend = async (email) => (await fetch(`${AUTH_URL}/resend`, { method: "POST", headers: { "Content-Type": "application/json", apikey: KEY }, body: JSON.stringify({ type: "signup", email }) })).status;
    const stranger = await made("stranger"), guest = await made("guest");
    assert.equal((await recover(stranger)).status, 429, "an address nobody confirmed");
    assert.equal(await resend(stranger), 429);
    assert.equal((await recover(p.email)).status, 200);
    await mails(p.email, 1);
    assert.ok((await rpc(ana, "invite_create", { p_ws: ws, p_email: guest, p_role: "member" })).ok);
    assert.equal(await resend(guest), 200);
    assert.deepEqual((await api(admin, "GET", `emails?to_email=eq.${guest}&kind=eq.account_confirm&select=to_email`)).data, [{ to_email: guest }]);
  } finally {
    await api(admin, "DELETE", "emails?to_email=like.flood-*");
  }
});

test("one place on the internet gets 30 sign-ups an hour", async () => {
  const ip = `2001:db8::${Date.now().toString(16).slice(-4)}`;
  await api(admin, "POST", "form_ips", Array.from({ length: 29 }, () => ({ ip, what: "signup" })));
  const go = async (path, from) => { const r = await fetch(`${APP}/auth/v1/${path}`, { method: "POST", headers: { "Content-Type": "application/json", apikey: KEY, "X-Forwarded-For": from }, body: "{}" }); return [r.status, (await r.json().catch(() => ({}))).error_code]; };
  assert.notEqual((await go("signup", ip))[0], 429);
  for (const path of ["signup", "resend", "%73ignup"]) assert.deepEqual(await go(path, ip), [429, "over_request_rate_limit"], path);
  assert.notEqual((await go("signup", `${ip}1`))[0], 429, "another place");
  assert.notEqual((await go("recover", ip))[0], 429, "a new password");
});
