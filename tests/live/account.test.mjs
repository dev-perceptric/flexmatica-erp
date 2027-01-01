// The emails for a password and a new address: only through the sign-in service, never to flood someone, and off while the app
// can't send. Needs the app and npm run mail. Run with: npm run test:mail
import assert from "node:assert/strict";
import { test } from "node:test";
import { admin, ana, api, APP, mails, person, rpc } from "./kit.mjs";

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
