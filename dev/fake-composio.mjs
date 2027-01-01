// A stand-in for Composio on one computer, for connecting QuickBooks, Xero and Slack without an account: npm run accounting. Nothing
// leaves the computer. Its sign-in page asks what should happen. The shape of its answers follows Composio's documentation.
import { randomUUID } from "node:crypto";
import { createServer } from "node:http";
import { balanceOf, Lost, newBooks, No, runBook } from "./fake-books.mjs";

const PORT = Number(new URL(process.env.COMPOSIO_API ?? "http://127.0.0.1:12116").port);
const accounts = new Map(); // id: who it belongs to, for which app, its state and its companies
const configs = [];
const books = new Map(); // agency and company: its practice books, which outlive a sign-in
const kinds = new Map(); // agency: the kind of company it has (us, gb, eur, empty)
const bookOf = (a, tenant) => {
  const key = `${a.user} ${a.toolkit} ${tenant ?? a.name ?? ""}`;
  if (!books.has(key)) books.set(key, newBooks(a.toolkit, kinds.get(a.user)));
  return books.get(key);
};
// Slack: one workspace with its channels, and what was posted to each.
const CHANNELS = [["C01GENERAL", "general"], ["C02SALES", "sales"], ["C03WINS", "wins"], ["G04OWNERS", "owners", true]].map(([id, name, is_private = false]) => ({ id, name, is_private, is_archived: false, is_channel: true }));
const slack = new Map(); // account: { posts, joined, closed: channels it can't post to any more, no: what Slack says instead }
const slackOf = (id) => slack.get(id) ?? slack.set(id, { posts: [], joined: [], closed: [], no: null }).get(id);
const asked = [];
let next = null; // what the next request gets instead of an answer: down
const TENANTS = [["Bright Search", "ORGANISATION"], ["Bright Search Ireland", "ORGANISATION"], ["Hart Accounting", "PRACTICE"]].map(([name, type], i) => ({ id: `link-${i}`, tenantId: `0000000${i}-aaaa-4aaa-8aaa-000000000000`, tenantName: name, tenantType: type }));
const page = (id, app) => `<!doctype html><meta name="viewport" content="width=device-width"><title>${app}</title><body style="font:16px system-ui;max-width:360px;margin:60px auto"><h1>${app}</h1><form method="post" action="/link/${id}">${(app === "xero" ? [["ok", "Allow one organization"], ["two", "Allow two organizations"]] : [["ok", "Allow"]]).concat([["none", "Allow without a company"], ["no", "Cancel"]]).map(([v, l]) => `<p><button name="how" value="${v}">${l}</button>`).join("")}</form>`;

createServer(async (req, res) => {
  const chunks = [];
  for await (const c of req) chunks.push(c);
  const text = Buffer.concat(chunks).toString();
  const url = new URL(req.url, `http://127.0.0.1:${PORT}`);
  const json = (status, body) => res.writeHead(status, { "Content-Type": "application/json" }).end(JSON.stringify(body));
  const no = (status, slug, message) => json(status, { error: { message, slug, status, request_id: randomUUID() } });

  // For tests: {next} breaks the next request, {account, status} changes a sign-in, {} only looks.
  if (url.pathname === "/_test") {
    const b = text ? JSON.parse(text) : {};
    if (b.next) next = b.next;
    if (b.account && b.status) accounts.get(b.account).status = b.status;
    // `name` is which practice company it opens, and `called` the name that one shows by now.
    if (b.account && b.name) accounts.get(b.account).name = b.name;
    if (b.account && b.called) accounts.get(b.account).called = b.called;
    if (b.account && b.companies) accounts.get(b.account).companies = b.companies;
    if (b.slack) return json(200, Object.assign(slackOf(b.slack), b.set ?? {}));
    if (b.kind) kinds.set(b.ws, b.kind);
    // For the practice books: what's in them, and set changes how the next requests go.
    const mine = b.ws ? [...books].filter(([k]) => k.startsWith(b.ws)).map(([, x]) => x) : [];
    if (b.set) Object.assign(mine.at(-1), b.set);
    if (b.add) for (const [kind, rows] of Object.entries(b.add)) (mine.at(-1).of[kind] ??= []).push(...rows);
    if (b.ws) return json(200, { books: mine.map((x) => ({ ...x, keys: undefined, balances: Object.fromEntries((x.of.Account ?? []).map((c) => [c.Name, balanceOf(x, c.Id ?? c.AccountID)])) })) });
    return json(200, { accounts: [...accounts].map(([id, a]) => ({ id, ...a })), configs, asked });
  }
  const link = /^\/link\/(\w+)$/.exec(url.pathname)?.[1];
  if (link) {
    const a = accounts.get(link);
    if (!a) return res.writeHead(404).end();
    if (req.method === "GET") return res.writeHead(200, { "Content-Type": "text/html" }).end(page(link, a.toolkit));
    const how = new URLSearchParams(text).get("how");
    a.status = how === "no" ? "FAILED" : "ACTIVE";
    a.companies = how === "two" ? TENANTS : how === "none" ? [] : [TENANTS[0]];
    const back = new URL(a.back);
    back.searchParams.set("status", how === "no" ? "failed" : "success");
    back.searchParams.set("connected_account_id", link);
    return res.writeHead(302, { Location: back.href }).end();
  }

  const path = url.pathname.replace(/^\/api\/v3\.1\//, "");
  if (path === url.pathname) return no(404, "NotFound", "Not found");
  const b = text ? JSON.parse(text) : {};
  asked.push({ method: req.method, path, ...b });
  if (!req.headers["x-api-key"]) return no(401, "Unauthorized", "Invalid API key");
  if (next) return (next = null), no(503, "Unavailable", "Test: down");
  if (path === "auth_configs" && req.method === "GET") return json(200, { items: configs.filter((c) => c.toolkit.slug === url.searchParams.get("toolkit_slug")) });
  if (path === "auth_configs") {
    if (b.toolkit.slug === "xero") return no(400, "NoManagedAuth", "Composio has no managed app for this toolkit");
    const c = { id: `ac_${randomUUID().slice(0, 8)}`, status: "ENABLED", is_composio_managed: true, toolkit: { slug: b.toolkit.slug } };
    configs.push(c);
    return json(201, { toolkit: c.toolkit, auth_config: { id: c.id, auth_scheme: "OAUTH2", is_composio_managed: true } });
  }
  if (path === "connected_accounts/link") {
    const toolkit = configs.find((c) => c.id === b.auth_config_id)?.toolkit.slug ?? (b.auth_config_id === process.env.COMPOSIO_AUTH_CONFIG_XERO ? "xero" : null);
    if (!toolkit) return no(404, "AuthConfigNotFound", "Auth config not found");
    const id = `ca_${randomUUID().replaceAll("-", "").slice(0, 12)}`;
    accounts.set(id, { user: b.user_id, toolkit, status: "INITIATED", back: b.callback_url, companies: [] });
    return json(201, { link_token: `lk_${id}`, redirect_url: `http://127.0.0.1:${PORT}/link/${id}`, expires_at: new Date(Date.now() + 600_000).toISOString(), connected_account_id: id });
  }
  if (path === "connected_accounts") {
    const is = (name, v) => !url.searchParams.has(name) || url.searchParams.getAll(name).includes(v);
    return json(200, { items: [...accounts].filter(([id, a]) => is("connected_account_ids", id) && is("user_ids", a.user) && is("toolkit_slugs", a.toolkit)).map(([id, a]) => ({ id, status: a.status, toolkit: { slug: a.toolkit }, is_disabled: false })) });
  }
  const one = /^connected_accounts\/(\w+)$/.exec(path)?.[1];
  if (one && req.method === "DELETE") return accounts.delete(one) ? json(200, { success: true }) : no(404, "ConnectedAccountNotFound", "Connected account not found");
  const tool = /^tools\/execute\/(\w+)$/.exec(path)?.[1];
  if (tool) {
    const a = accounts.get(b.connected_account_id);
    if (!a || a.user !== b.user_id) return no(404, "ConnectedAccountNotFound", "Connected account not found");
    const fine = (data) => json(200, { data, successful: true, error: null, log_id: randomUUID() });
    if (a.status !== "ACTIVE") return json(200, { data: {}, successful: false, error: "401 Unauthorized: the token was revoked", log_id: randomUUID() });
    if (a.toolkit === "slack") {
      const s = slackOf(b.connected_account_id);
      const no = (error) => json(200, { data: {}, successful: false, error, log_id: randomUUID() });
      if (s.no) return no(s.no);
      if (tool === "SLACK_TEST_AUTH") return fine({ ok: true, url: "https://bright-search.slack.com/", team: a.name ?? "Bright Search", user: "ana", team_id: "T0001", user_id: "U0001" });
      // Two pages, as in a big workspace.
      if (tool === "SLACK_LIST_ALL_CHANNELS") return fine(b.arguments.cursor ? { ok: true, channels: CHANNELS.slice(2), response_metadata: { next_cursor: "" } } : { ok: true, channels: CHANNELS.slice(0, 2), response_metadata: { next_cursor: "two" } });
      if (tool === "SLACK_JOIN_AN_EXISTING_CONVERSATION") return s.joined.push(b.arguments.channel), fine({ ok: true });
      if (tool === "SLACK_SEND_MESSAGE") {
        if (s.closed.includes(b.arguments.channel)) return no("not_in_channel");
        s.posts.push(b.arguments);
        return fine({ ok: true, ts: "1700000000.000100" });
      }
      return no("Unknown tool");
    }
    if (tool === "QUICKBOOKS_GET_COMPANY_INFO") return fine(a.companies.length ? { response_data: { CompanyInfo: { Id: "1", CompanyName: a.called ?? a.name ?? "Bright Search LLC", LegalName: a.called ?? a.name ?? "Bright Search LLC", Country: kinds.get(a.user) === "gb" ? "GB" : "US" } } } : {});
    if (tool === "XERO_GET_CONNECTIONS") return fine({ response_data: a.companies });
    try {
      const tenant = b.arguments.tenant_id ?? b.arguments.tenantId;
      if (a.toolkit === "xero" && !a.companies.some((c) => c.tenantId === tenant)) return no(400, "TenantMissing", "Test: every Xero request names its organization");
      const data = runBook(bookOf(a, tenant), tool, b.arguments);
      if (data) return fine(a.toolkit === "xero" ? { data } : { response_data: data });
    } catch (e) {
      if (e instanceof Lost) return no(504, "Timeout", e.message);
      if (!(e instanceof No)) throw e;
      return json(200, { data: {}, successful: false, error: e.message, log_id: randomUUID() });
    }
    return no(404, "ToolNotFound", "Tool not found");
  }
  return no(404, "NotFound", "Not found");
}).listen(PORT, "127.0.0.1", () => console.log(`Composio's stand-in is on http://127.0.0.1:${PORT}`));
