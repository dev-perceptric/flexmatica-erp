// An assistant connecting to an agency, with the official client for such connections, and everything it can ask.
import assert from "node:assert/strict";
import { createHash, randomBytes } from "node:crypto";
import { test } from "node:test";
import { auth } from "@modelcontextprotocol/sdk/client/auth.js";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { ana, api, APP, ben, client, connect, get, MONTH, paid, person, post, rpc, signed, today, ws } from "./kit.mjs";

await connect();
const GPT = "https://chatgpt.com/oauth/client.json", GPT_BACK = "https://chatgpt.com/connector_platform_oauth_redirect", ID = GPT, BACK = GPT_BACK;
const mcp = `${APP}/mcp`;
const b64 = (b) => b.toString("base64url");
const sha = (t) => b64(createHash("sha256").update(t).digest());
const ask4 = (challenge) => ({ client_id: ID, redirect_uri: BACK, response_type: "code", code_challenge: challenge, code_challenge_method: "S256", state: "st", resource: mcp, scope: "agency:read" });
const token = async (body) => { const r = await fetch(`${APP}/api/token`, { method: "POST", body: new URLSearchParams(body) }); return { status: r.status, cache: r.headers.get("cache-control"), ...(await r.json()) }; };
const say = async (key, method, params = {}) => fetch(mcp, { method: "POST", headers: { "Content-Type": "application/json", Accept: "application/json, text/event-stream", ...(key ? { Authorization: `Bearer ${key}` } : {}) }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }) });
/** Allowed by hand, for the cases the official client never gets into. */
async function code(who, agency = ws) {
  const verifier = b64(randomBytes(32));
  const r = await post("/api/connect", { ws: agency, request: ask4(sha(verifier)) }, who);
  return { r, verifier, code: r.data.url && new URL(r.data.url).searchParams.get("code") };
}
const trade = (c, more = {}) => token({ grant_type: "authorization_code", client_id: ID, redirect_uri: BACK, code: c.code, code_verifier: c.verifier, resource: mcp, ...more });
const renew = (refresh_token, more = {}) => token({ grant_type: "refresh_token", client_id: ID, refresh_token, resource: mcp, ...more });
const works = async (key) => (await say(key, "tools/list")).status === 200;
const links = async (who = ana) => (await api(who, "GET", "connections?select=id,used_at,client&used_at=not.is.null")).data;

/** Signs in the way ChatGPT and Claude do: finds everything from the address alone. */
async function official(who, ID = GPT, BACK = GPT_BACK) {
  let verifier, keys, sent;
  const provider = {
    clientMetadataUrl: ID, redirectUrl: BACK, clientMetadata: { client_name: "ChatGPT", redirect_uris: [BACK], token_endpoint_auth_method: "none" }, state: () => "st",
    clientInformation: () => ({ client_id: ID }), saveClientInformation() {}, tokens: () => keys, saveTokens(k) { keys = k; }, redirectToAuthorization(u) { sent = u; }, saveCodeVerifier(v) { verifier = v; }, codeVerifier: () => verifier,
  };
  assert.equal(await auth(provider, { serverUrl: mcp }), "REDIRECT");
  assert.equal(sent.origin + sent.pathname, `${APP}/connect`);
  const { data } = await post("/api/connect", { ws, request: Object.fromEntries(sent.searchParams) }, who);
  const back = new URL(data.url);
  assert.deepEqual([back.origin + back.pathname, back.searchParams.get("state"), back.searchParams.get("iss")], [BACK, "st", APP]);
  assert.equal(await auth(provider, { serverUrl: mcp, authorizationCode: back.searchParams.get("code") }), "AUTHORIZED");
  const it = new Client({ name: "test", version: "1" });
  await it.connect(new StreamableHTTPClientTransport(new URL(mcp), { authProvider: provider }));
  return { it, provider, keys: () => keys, ask: async (name, args = {}) => { const r = await it.callTool({ name, arguments: args }); return r.isError ? { failed: r.content[0].text } : r.structuredContent; } };
}

test("Claude signs in at its own address and reads the same records", async () => {
  const c = await official(ana, "https://claude.ai/oauth/mcp-oauth-client-metadata", "https://claude.ai/api/mcp/auth_callback");
  assert.ok((await c.it.listTools()).tools.length > 0);
  const [mine] = (await links()).filter((l) => l.client === "claude");
  assert.ok(mine.used_at);
  await api(ana, "DELETE", `connections?id=eq.${mine.id}`);
  assert.equal(await works(c.keys().access_token), false);
});

test("without a key nobody gets in, and the refusal says where to sign in", async () => {
  for (const key of [null, "nonsense", `flex_access_${"a".repeat(43)}`, ana.token]) {
    const r = await say(key, "tools/list");
    assert.equal(r.status, 401);
    assert.match(r.headers.get("www-authenticate"), new RegExp(`resource_metadata="${APP}/.well-known/oauth-protected-resource/mcp"`));
  }
  const info = await (await fetch(`${APP}/.well-known/oauth-protected-resource`)).json();
  assert.deepEqual([info.resource, info.authorization_servers], [mcp, [APP]]);
  const how = await (await fetch(`${APP}/.well-known/oauth-authorization-server`)).json();
  assert.deepEqual([how.issuer, how.code_challenge_methods_supported, how.token_endpoint_auth_methods_supported, how.client_id_metadata_document_supported], [APP, ["S256"], ["none"], true]);
  assert.equal((await fetch(`${APP}/.well-known/oauth-protected-resource/other`)).status, 404);
  assert.equal((await fetch(mcp)).status, 405);
});

test("connected, it answers from the agency's own records and can't change any", async () => {
  // One client who pays monthly, one whose card stopped working, one who signed and didn't pay, and one still deciding.
  const [good, late, slow, maybe] = [await client(), await client(), await client(), await client()];
  await Promise.all([[good, "Northwind Dental"], [late, "Lakeside Orthodontics"], [slow, "Peak Physio"], [maybe, "Harbor Law"]].map(([c, name]) => api(ana, "PATCH", `companies?id=eq.${c.id}`, { name })));
  await paid(good, { lines: MONTH });
  await signed(slow);
  await api(ana, "POST", "notes", { workspace_id: ws, company_id: good.id, body: "Prefers calls on Tuesdays" });
  const q = (await api(ana, "POST", "quotes?select=id,number,token", { workspace_id: ws, company_id: maybe.id, contact_id: maybe.who, title: "Local SEO", lines: MONTH })).data[0];
  await rpc(ana, "quote_send", { p_id: q.id });

  const { it, ask } = await official(ana);
  const { tools } = await it.listTools();
  assert.equal(tools.length, 9);
  for (const t of tools) assert.ok(t.annotations.readOnlyHint && !t.annotations.destructiveHint && t.description && t._meta.securitySchemes[0].type === "oauth2", t.name);
  assert.match(it.getInstructions(), new RegExp(today()));

  const me = await ask("get_profile");
  assert.deepEqual([me.name, me.email], ["Agency A", ana.email]);
  assert.match(me.id, /^prf_[0-9a-f]{32}$/);

  const quotes = await ask("list_quotes", { client: "harbor" });
  assert.equal(quotes.found, 1);
  assert.deepEqual([quotes.quotes[0].monthly, quotes.quotes[0].status, quotes.quotes[0].services[0].name, quotes.quotes[0].link], [1800, "sent", "SEO retainer", `${APP}/quotes/${q.id}`]);
  assert.equal((await ask("list_quotes", { status: "paid" })).quotes[0].client, "Northwind Dental");

  const unpaid = await ask("list_unpaid_invoices");
  assert.deepEqual(unpaid.signed_without_payment.map((x) => [x.client, x.monthly, x.one_time]), [["Peak Physio", 1800, 500]]);

  const month = await ask("get_month_revenue");
  assert.deepEqual([month.month, month.received, month.received_by_client.map((c) => [c.client, c.amount]), month.monthly_retainers_now], [today().slice(0, 7), [{ currency: "USD", amount: 1800, clients: 1 }], [["Northwind Dental", 1800]], [{ currency: "USD", amount: 1800, clients: 1 }]]);
  assert.deepEqual((await ask("get_month_revenue", { month: "2020-01" })).received, []);

  const next = await ask("list_upcoming_charges", { days: 40 });
  assert.deepEqual(next.charges.map((c) => [c.client, c.amount]), [["Northwind Dental", 1800]]);
  const found = await ask("list_clients", { client: "NORTH" });
  assert.deepEqual(found.clients.map((c) => [c.name, c.status, c.monthly]), [["Northwind Dental", "active", 1800]]);
  assert.equal((await ask("list_clients", { client: "%" })).found, 0, "a sign isn't a wildcard");
  const one = await ask("get_client", { client_id: good.id });
  assert.deepEqual([one.people[0].name, one.billing.monthly, one.recent_invoices[0].status, one.recent_notes[0].note], ["Ana Ruiz", 1800, "paid", "Prefers calls on Tuesdays"]);
  assert.deepEqual((await ask("list_meetings")).meetings, []);
  const attention = await ask("list_attention");
  assert.ok(attention.items.some((x) => x.client === "Lakeside Orthodontics" && x.what === "New lead"));

  // No answer carries a link that opens something for a client.
  const all = JSON.stringify(await Promise.all([ask("list_quotes"), ask("list_unpaid_invoices"), ask("list_attention"), ask("get_client", { client_id: maybe.id })]));
  for (const secret of [q.token, "token", (await get(`billing?company_id=eq.${good.id}&select=token`))[0].token]) assert.ok(!all.includes(secret), secret);

  // Questions that don't make sense are refused in words.
  assert.match((await ask("list_meetings", { from: "2026-03-10", to: "2026-03-01" })).failed, /before/);
  for (const [name, args] of [["list_meetings", { from: "2026-02-31" }], ["list_quotes", { status: "made-up" }], ["get_client", { client_id: "x" }], ["list_clients", { p_ws: ws }], ["delete_everything", {}]]) assert.ok((await ask(name, args)).failed, name);

  // Another agency's record can't be opened, even by its id.
  const wsB = (await api(ben, "GET", "workspaces?select=id")).data[0].id;
  const theirs = (await rpc(ben, "record_new", { p_ws: wsB, p_type: "company", p_values: { name: "Secret Client" } })).data.id;
  assert.match((await ask("get_client", { client_id: theirs })).failed, /No client/);
  assert.equal((await ask("list_clients", { client: "Secret" })).found, 0);
});

test("the days a card has been failing come with the reason", async () => {
  const c = await client();
  await api(ana, "PATCH", `companies?id=eq.${c.id}`, { name: "Overdue Bikes" });
  await paid(c, { lines: MONTH });
  const before = new Date(Date.parse(today()) - 3 * 86_400_000).toISOString().slice(0, 10);
  const { SUPABASE_SECRET_KEY } = process.env;
  await api({ token: SUPABASE_SECRET_KEY }, "PATCH", `billing?company_id=eq.${c.id}`, { failed_on: before, failure: "Insufficient funds", retry_on: today() });
  await api({ token: SUPABASE_SECRET_KEY }, "PATCH", `invoices?company_id=eq.${c.id}`, { status: "open", due_on: before, paid_at: null, method: null, payment_id: null });
  const { ask } = await official(ana);
  const { invoices, totals } = await ask("list_unpaid_invoices", { client: "bikes" });
  assert.deepEqual([invoices[0].client, invoices[0].days_late, invoices[0].state, invoices[0].reason, invoices[0].next_attempt_on, totals[0].amount], ["Overdue Bikes", 3, "overdue", "Insufficient funds", today(), 1800]);
});

test("a code works once, for whoever asked, and only for a minute", async () => {
  const wrong = [{ code_verifier: "x".repeat(43) }, { redirect_uri: "https://chatgpt.com/connector/oauth/abc" }, { client_id: "https://chatgpt.com/oauth/abc/client.json" }, { resource: "https://other.test/mcp" }, { client_id: "https://evil.test/oauth/client.json" }, { grant_type: "password" }, { code: "nope" }];
  const out = await Promise.all(wrong.map(async (more) => trade(await code(ana), more)));
  assert.ok(out.every((r) => r.status === 400 && !r.access_token), JSON.stringify(out));
  const c = await code(ana);
  const keys = await trade(c);
  assert.equal(keys.status, 200);
  assert.deepEqual([keys.token_type, keys.expires_in, keys.cache], ["Bearer", 3600, "no-store"]);
  assert.ok(await works(keys.access_token));
  assert.equal((await trade(c)).error, "invalid_grant");
  assert.equal(await works(keys.access_token), false, "a code seen twice ends the connection");
});

test("keys are renewed, and an old one seen again ends the connection", async () => {
  const first = await trade(await code(ana));
  const second = await renew(first.refresh_token);
  assert.equal(second.status, 200);
  assert.ok((await works(second.access_token)) && (await works(first.access_token)));
  assert.equal((await renew(first.refresh_token)).status, 200, "an answer lost on the way");
  assert.equal((await renew(second.refresh_token, { client_id: "https://chatgpt.com/oauth/abc/client.json" })).status, 400);
  assert.equal((await renew(second.access_token)).status, 400, "the wrong kind of key");
  const admin = { token: process.env.SUPABASE_SECRET_KEY };
  const hash = createHash("sha256").update(first.refresh_token).digest("hex");
  assert.equal((await api(admin, "GET", `connection_keys?hash=eq.${hash}&select=kind`)).data[0].kind, "refresh");
  await api(admin, "PATCH", `connection_keys?hash=eq.${hash}`, { spent_at: new Date(Date.now() - 120_000).toISOString() });
  assert.equal((await renew(first.refresh_token)).status, 400);
  assert.equal(await works(second.access_token), false);
});

test("each person connects their own agency, can end it, and loses it with their place on the team", async () => {
  assert.equal((await code(ben)).r.ok, false, "someone else's agency");
  assert.equal((await code(undefined)).r.ok, false);
  const [cy, dee] = [await person("cy"), await person("dee")];
  for (const p of [cy, dee]) await rpc(p, "invite_accept", { p_token: (await rpc(ana, "invite_create", { p_ws: ws, p_email: p.email, p_role: "member" })).data });
  const [a, b] = [await trade(await code(cy)), await trade(await code(dee))];
  assert.ok((await works(a.access_token)) && (await works(b.access_token)));
  const [mine] = await links(cy);
  assert.equal((await links(cy)).length, 1, "a member sees only their own");
  assert.ok((await links(ana)).some((x) => x.id === mine.id), "an admin sees all");
  assert.deepEqual((await api(dee, "DELETE", `connections?id=eq.${mine.id}`)).data, []);
  assert.deepEqual(await links(ben), []);
  await api(cy, "DELETE", `connections?id=eq.${mine.id}`);
  assert.equal(await works(a.access_token), false);
  assert.equal((await renew(a.refresh_token)).status, 400);
  assert.ok((await rpc(ana, "member_remove", { p_ws: ws, p_user: dee.id })).ok);
  assert.equal(await works(b.access_token), false);
  // Nothing about keys or answers is open to a browser.
  assert.equal((await api(ana, "GET", "connection_keys?select=hash")).ok && (await api(ana, "GET", "connection_keys?select=hash")).data.length > 0, false);
  assert.equal((await api(ana, "POST", "connections", { workspace_id: ws, user_id: ana.id, client: "chatgpt" })).ok, false);
  for (const who of [null, ana]) for (const [fn, body] of [["ask_unpaid", { p_ws: ws, p_client: null }], ["ask_client", { p_ws: ws, p_id: ws }], ["ask_attention", { p_ws: ws }], ["connect_who", { p_access: "x" }], ["connect_trade", { p_code: "x", p_verifier: "x", p_client_id: "x", p_redirect: "x", p_access: "x", p_refresh: "x" }], ["connect_keys", { p_connection: ws, p_client_id: "x", p_access: "x", p_refresh: "x" }]]) assert.equal((await rpc(who, fn, body)).ok, false, fn);
  assert.equal((await fetch(mcp, { method: "POST", headers: { Authorization: `Bearer ${(await trade(await code(ana))).access_token}`, "Content-Type": "application/json" }, body: "x".repeat(200_000) })).status, 413);
});

test("a client's open tasks are also the ones in their projects, and what's private stays out", async () => {
  const c = await client();
  const project = async (name, more = {}) => { const id = (await rpc(ana, "project_create", { p_ws: ws, p_name: name, p_company: c.id })).data; if (more.private) await api(ana, "PATCH", `projects?id=eq.${id}`, more); return id; };
  const [site, secret] = [await project("New site"), await project("Quiet plans", { private: true })];
  for (const [title, more] of [["Draft the home page", { project_id: site, due_at: "2031-02-01" }], ["Call them", { company_id: c.id }], ["Raise the price", { project_id: secret }], ["Done long ago", { project_id: site, done_at: new Date().toISOString() }]]) { const r = await api(ana, "POST", "tasks?select=id", { workspace_id: ws, title, ...more }); assert.ok(r.ok, JSON.stringify(r.data)); }
  const { ask } = await official(ana);
  const one = await ask("get_client", { client_id: c.id });
  assert.deepEqual([one.open_tasks_found, one.open_tasks.map((t) => [t.task, t.project ?? null, t.due_on ?? null])], [2, [["Draft the home page", "New site", "2031-02-01"], ["Call them", null, null]]], JSON.stringify(one.open_tasks));
});

test("what needs attention is what Home shows the person who asks", async () => {
  const { SUPABASE_SECRET_KEY } = process.env, server = { token: SUPABASE_SECRET_KEY };
  const [h] = (await api(server, "POST", "hooks?select=id", { id: crypto.randomUUID(), workspace_id: ws, kind: "web", types: ["client.added"], url: "https://gone.test/x", secret: "whsec_x", active: false, problem: "gone" })).data;
  const { ask } = await official(ana);
  const mine = (await ask("list_attention")), home = (await rpc(ana, "home", { p_ws: ws })).data.needs;
  assert.equal(mine.found, home.length);
  const row = mine.items.find((x) => x.integration);
  assert.deepEqual([row.integration, row.link], ["gone.test", `${APP}/settings/integrations`], JSON.stringify(mine.items));
  // The rest of a long list.
  assert.deepEqual((await ask("list_attention", { after: 1 })).items, mine.items.slice(1));
  await api(server, "DELETE", `hooks?id=eq.${h.id}`);
});

test("a list longer than one answer says how many there are, and goes on", async () => {
  const { SUPABASE_SECRET_KEY } = process.env, server = { token: SUPABASE_SECRET_KEY };
  const c = await client();
  await api(ana, "PATCH", `companies?id=eq.${c.id}`, { name: "Plenty Ltd" });
  const made = await api(server, "POST", "companies?select=id", Array.from({ length: 60 }, (_, i) => ({ workspace_id: ws, name: `Plenty ${String(i).padStart(2, "0")}` })));
  assert.ok(made.ok, JSON.stringify(made.data));
  const { ask } = await official(ana);
  const a = await ask("list_clients", { client: "plenty" }), b = await ask("list_clients", { client: "plenty", after: 50 });
  assert.deepEqual([a.found, a.clients.length, b.clients.length, new Set([...a.clients, ...b.clients].map((x) => x.name)).size], [61, 50, 11, 61]);
  for (const [name, count] of [["list_meetings", "found"], ["list_unpaid_invoices", "invoices_found"], ["list_upcoming_charges", "found"], ["get_month_revenue", "received_by_client_found"], ["list_quotes", "found"]]) assert.equal(typeof (await ask(name))[count], "number", name);
});
