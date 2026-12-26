import "server-only";
import { randomUUID } from "node:crypto";
import { available, companiesOf, ComposioError, endSignIn, NAMES, PROVIDERS, settledState, signInState, startSignIn, type Company, type Provider } from "@/lib/composio";
import { Refused, rpc, table } from "./db";

// Connecting an agency to QuickBooks or Xero (docs/logic.md, section 27). The route has already checked that an owner asks.

const UUID = /^[0-9a-f-]{36}$/;
const EXPIRED = "This sign-in has expired. Connect again.";
type Attempt = { id: string; provider: Provider; account: string; created_at: string };
type Row = { provider: Provider; account: string; status: "choose" | "connected" | "lapsed"; company_id: string | null; checked_at: string };

const rowOf = async (ws: string) => (await table<Row[]>(`accounting_connections?workspace_id=eq.${ws}&select=provider,account,status,company_id,checked_at`))[0] ?? null;
const update = (ws: string, account: string, body: object) => table(`accounting_connections?workspace_id=eq.${ws}&account=eq.${encodeURIComponent(account)}`, { method: "PATCH", body });
/** A sign-in nobody uses any more. Left behind it does no harm, so a failure is only noted. */
const forget = (account: string) => endSignIn(account).catch((e: Error) => console.error("Accounting", e.message));
const drop = async (a: Attempt) => {
  await table(`accounting_attempts?id=eq.${a.id}`, { method: "DELETE" });
  await forget(a.account);
};

/** The page where they sign in. It comes back to `back` with the attempt's id. */
export async function connect(ws: string, user: string, provider: unknown, back: string): Promise<string> {
  const p = PROVIDERS.find((x) => x === provider);
  if (!p || !available().includes(p)) throw new Refused(`${p ? NAMES[p] : "This app"} is not available yet`);
  // Older ones nobody came back from.
  const old = await table<Attempt[]>(`accounting_attempts?workspace_id=eq.${ws}&provider=neq.slack&created_at=lt.${new Date(Date.now() - 3_600_000).toISOString()}&select=id,provider,account,created_at`);
  await Promise.all(old.map(drop));
  const id = randomUUID();
  const { url, account } = await startSignIn(p, ws, `${back}?accounting=${id}`);
  await table("accounting_attempts", { method: "POST", body: { id, workspace_id: ws, user_id: user, provider: p, account } });
  return url;
}

/** Back from signing in. Nothing in the address is believed: Composio says whether it worked and for which company. */
export async function finish(ws: string, user: string, id: unknown): Promise<void> {
  if (typeof id !== "string" || !UUID.test(id)) throw new Refused(EXPIRED);
  const [a] = await table<Attempt[]>(`accounting_attempts?id=eq.${id}&workspace_id=eq.${ws}&user_id=eq.${user}&provider=neq.slack&select=id,provider,account,created_at`);
  if (!a) throw new Refused(EXPIRED);
  if (Date.now() - Date.parse(a.created_at) > 3_600_000) {
    await drop(a);
    throw new Refused(EXPIRED);
  }
  const name = NAMES[a.provider];
  if ((await settledState(a.provider, ws, a.account)) !== "active") {
    await drop(a);
    throw new Refused(`${name} wasn't connected`);
  }
  let companies: Company[];
  try {
    companies = await companiesOf(a.provider, ws, a.account);
  } catch (e) {
    if (!(e instanceof ComposioError && e.gone)) throw e;
    console.error("Accounting", e.message);
    companies = [];
  }
  if (!companies.length) {
    await drop(a);
    throw new Refused(`${name} gave no access to a company`);
  }
  // Signing in again keeps the organization they had picked.
  const was = await rowOf(ws);
  const one = companies.length === 1 ? companies[0] : was?.provider === a.provider && was.company_id ? companies.find((c) => c.id === was.company_id) : undefined;
  const replaced = await rpc<string | null>("accounting_save", { p_attempt: a.id, p_company_id: one?.id ?? null, p_company_name: one?.name ?? null, p_choices: one ? [] : companies });
  if (replaced) await forget(replaced);
}

/** Picks one of several organizations, if the sign-in still opens it. */
export async function choose(ws: string, company: unknown): Promise<void> {
  const row = await rowOf(ws);
  if (row?.status !== "choose") throw new Refused("There is no organization to choose");
  const picked = (await companiesOf(row.provider, ws, row.account)).find((c) => c.id !== null && c.id === company);
  if (!picked) throw new Refused("This organization is not available any more");
  await update(ws, row.account, { status: "connected", company_id: picked.id, company_name: picked.name, choices: [] });
}

/** Asks whether the sign-in still works, at most every ten minutes. Only a clear no changes anything. */
export async function check(ws: string): Promise<{ changed: boolean }> {
  const row = await rowOf(ws);
  if (!row || row.status === "lapsed" || Date.now() - Date.parse(row.checked_at) < 600_000) return { changed: false };
  let works = (await signInState(row.provider, ws, row.account)) === "active";
  if (works) {
    try {
      const companies = await companiesOf(row.provider, ws, row.account);
      works = companies.length > 0 && (!row.company_id || companies.some((c) => c.id === row.company_id));
    } catch (e) {
      if (!(e instanceof ComposioError && e.gone)) throw e;
      works = false;
    }
  }
  await update(ws, row.account, { checked_at: new Date().toISOString(), ...(works ? {} : { status: "lapsed", choices: [] }) });
  return { changed: !works };
}

/** Ends it at Composio first, so a failure leaves something to try again. */
export async function disconnect(ws: string): Promise<void> {
  const row = await rowOf(ws);
  if (!row) return;
  await endSignIn(row.account);
  await table(`accounting_connections?workspace_id=eq.${ws}&account=eq.${encodeURIComponent(row.account)}`, { method: "DELETE" });
}
