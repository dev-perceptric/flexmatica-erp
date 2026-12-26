// Composio holds each agency's sign-in to QuickBooks, Xero or Slack and runs our requests with it (docs/logic.md, sections 27 and 33).
// No imports, so tests load it directly. Only server code uses it: it reads the server's key.

/** The accounting apps. */
export type Provider = "quickbooks" | "xero";
export type App = Provider | "slack";
export const PROVIDERS: readonly Provider[] = ["quickbooks", "xero"];
export const NAMES: Record<Provider, string> = { quickbooks: "QuickBooks Online", xero: "Xero" };
export type Company = { id: string | null; name: string };
type Env = Record<string, string | undefined>;
export type Net = { env?: Env; fetcher?: typeof fetch; sleep?: (ms: number) => Promise<void> };

/** Composio has an app of its own at QuickBooks and Slack. At Xero it has none, so that one needs ours. */
const TOOLS = {
  quickbooks: { managed: true, version: "20261214_00", company: "QUICKBOOKS_GET_COMPANY_INFO" },
  xero: { managed: false, version: "20261214_00", company: "XERO_GET_CONNECTIONS" },
  slack: { managed: true, version: "20261211_01", company: "SLACK_TEST_AUTH" },
} as const;

/** `gone`: the sign-in itself doesn't work any more. Otherwise it may work on another try. */
export class ComposioError extends Error {
  gone: boolean;
  status: number;
  constructor(message: string, status = 0, gone = false) {
    super(message);
    this.status = status;
    this.gone = gone;
  }
}

const set = (o: Net, name: string) => (o.env ?? process.env)[name]?.trim() || null;
const ownApp = (p: App, o: Net) => set(o, `COMPOSIO_AUTH_CONFIG_${p.toUpperCase()}`);

/** Whether agencies can connect Slack on this server. */
export const slackReady = (o: Net = {}): boolean => Boolean(set(o, "COMPOSIO_API_KEY"));
/** The accounting apps an agency can connect on this server. */
export const available = (o: Net = {}): Provider[] => (set(o, "COMPOSIO_API_KEY") ? PROVIDERS.filter((p) => TOOLS[p].managed || ownApp(p, o)) : []);

async function call<T>(o: Net, method: string, path: string, body?: unknown): Promise<T> {
  const key = set(o, "COMPOSIO_API_KEY");
  if (!key) throw new ComposioError("COMPOSIO_API_KEY is missing");
  const base = (set(o, "COMPOSIO_API") ?? "https://backend.composio.dev").replace(/\/+$/, "");
  const res = await (o.fetcher ?? fetch)(`${base}/api/v3.1/${path}`, {
    method,
    cache: "no-store",
    headers: { "x-api-key": key, "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(20_000),
  });
  const text = await res.text();
  let data: unknown = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    // An error page. The status says enough.
  }
  if (res.ok) return data as T;
  const said = (data as { error?: { message?: unknown } } | null)?.error?.message;
  throw new ComposioError(`Composio ${path.split("?")[0]}: ${typeof said === "string" ? said.slice(0, 200) : res.status}`, res.status);
}

const made = new Map<App, string>();

/** The app people sign in through: ours, else Composio's own, which is set up on first use. */
async function appFor(p: App, o: Net): Promise<string> {
  const known = ownApp(p, o) ?? made.get(p);
  if (known) return known;
  if (!TOOLS[p].managed) throw new ComposioError(`COMPOSIO_AUTH_CONFIG_${p.toUpperCase()} is missing`);
  type Config = { id: string; status?: string; is_composio_managed?: boolean };
  const { items } = await call<{ items?: Config[] }>(o, "GET", `auth_configs?${new URLSearchParams({ toolkit_slug: p, limit: "50" })}`);
  const id = items?.find((c) => c.is_composio_managed && c.status !== "DISABLED")?.id ?? (await call<{ auth_config?: { id?: string } }>(o, "POST", "auth_configs", { toolkit: { slug: p }, auth_config: { type: "use_composio_managed_auth" } })).auth_config?.id;
  if (!id) throw new ComposioError("Composio made no auth config");
  made.set(p, id);
  return id;
}

/** Opens a sign-in for one agency. The person goes to `url` and comes back to `back`. */
export async function startSignIn(p: App, ws: string, back: string, o: Net = {}): Promise<{ url: string; account: string }> {
  // Intuit's practice companies live at an address of their own.
  const practice = p === "quickbooks" && set(o, "QUICKBOOKS_SANDBOX") === "1" ? { connection_data: { base_url: "https://sandbox-quickbooks.api.intuit.com" } } : {};
  const app = await appFor(p, o);
  try {
    const d = await call<{ redirect_url?: string; connected_account_id?: string }>(o, "POST", "connected_accounts/link", { auth_config_id: app, user_id: ws, callback_url: back, ...practice });
    if (!d?.redirect_url || !d.connected_account_id) throw new ComposioError("Composio opened no sign-in page");
    return { url: d.redirect_url, account: d.connected_account_id };
  } catch (e) {
    // Removed at Composio since we looked: the next try looks again.
    made.delete(p);
    throw e;
  }
}

/** Whether a sign-in is this agency's, for this app, and works. `waiting`: they haven't finished it. */
export async function signInState(p: App, ws: string, account: string, o: Net = {}): Promise<"active" | "waiting" | "gone"> {
  type Account = { id: string; status?: string; is_disabled?: boolean };
  const { items } = await call<{ items?: Account[] }>(o, "GET", `connected_accounts?${new URLSearchParams({ connected_account_ids: account, user_ids: ws, toolkit_slugs: p, limit: "10" })}`);
  if (!Array.isArray(items)) throw new ComposioError("Composio listed no sign-ins");
  const a = items.find((x) => x.id === account);
  if (!a || a.is_disabled) return "gone";
  return a.status === "ACTIVE" ? "active" : a.status === "INITIALIZING" || a.status === "INITIATED" ? "waiting" : "gone";
}

/** Right after someone comes back, their sign-in can take a moment to finish. */
export async function settledState(p: App, ws: string, account: string, o: Net = {}) {
  const sleep = o.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  for (let i = 0; ; i++) {
    const state = await signInState(p, ws, account, o);
    if (state !== "waiting" || i === 5) return state;
    await sleep(1000);
  }
}

const GONE = /expired|revoked|unauthori[sz]ed|forbidden|re-?auth|reconnect|invalid[ _-]?(token|grant)|authori[sz]ation ?fail|invalid_auth|not_authed|account_inactive|\b40[13]\b/i;

/** Runs one of Composio's tools with an agency's sign-in, and gives back what the app answered. */
export async function run(p: App, ws: string, account: string, tool: string, args: object, o: Net): Promise<unknown> {
  const d = await call<{ data?: unknown; error?: unknown; successful?: boolean }>(o, "POST", `tools/execute/${tool}`, { connected_account_id: account, user_id: ws, version: TOOLS[p].version, arguments: args });
  if (d?.successful) return d.data;
  const why = (typeof d?.error === "string" ? d.error : JSON.stringify(d?.error ?? "no answer")).slice(0, 300);
  throw new ComposioError(`${tool}: ${why}`, 200, GONE.test(why));
}

/** Every object inside an answer. Composio wraps the app's own answer in layers that differ by tool, some of them as text. */
export function* inside(x: unknown, depth = 0): Generator<Record<string, unknown>> {
  if (depth > 8) return;
  if (typeof x === "string" && /^\s*[[{]/.test(x)) {
    try {
      yield* inside(JSON.parse(x), depth + 1);
    } catch {
      // Text that only looks like data.
    }
  } else if (Array.isArray(x)) for (const y of x) yield* inside(y, depth + 1);
  else if (x && typeof x === "object") {
    yield x as Record<string, unknown>;
    for (const y of Object.values(x)) yield* inside(y, depth + 1);
  }
}
const words = (x: unknown) => (typeof x === "string" && x.trim() ? x.trim().slice(0, 200) : null);

/** The companies a sign-in opens. Reading them is also the proof that it works. QuickBooks: always one. Xero: one or more. */
export async function companiesOf(p: Provider, ws: string, account: string, o: Net = {}): Promise<Company[]> {
  const data = await run(p, ws, account, TOOLS[p].company, {}, o);
  const found = new Map<string, Company>();
  for (const x of inside(data)) {
    if (p === "quickbooks") {
      const name = words(x.CompanyName) ?? words(x.LegalName);
      // Its Id is the number of the record, not of the company, so it says nothing.
      if (name) return [{ id: null, name }];
    } else {
      const id = words(x.tenantId), name = words(x.tenantName);
      // An accountant's practice is a tenant as well, and has no books.
      if (id && name && (x.tenantType ?? "ORGANISATION") === "ORGANISATION") found.set(id, { id, name });
    }
  }
  return [...found.values()];
}

/** Forgets a sign-in. One that is already gone is fine. */
export async function endSignIn(account: string, o: Net = {}): Promise<void> {
  try {
    // Not "revoke at the app as well": at Xero that ends every agency the same person connected.
    await call(o, "DELETE", `connected_accounts/${encodeURIComponent(account)}`);
  } catch (e) {
    if (!(e instanceof ComposioError && (e.status === 404 || e.status === 410))) throw e;
  }
}
