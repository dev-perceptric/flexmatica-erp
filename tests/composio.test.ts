import assert from "node:assert/strict";
import { test } from "node:test";
import { available, companiesOf, ComposioError, endSignIn, settledState, signInState, startSignIn } from "../src/lib/composio.ts";

const env = { COMPOSIO_API_KEY: "k", COMPOSIO_AUTH_CONFIG_XERO: "ac_x", COMPOSIO_AUTH_CONFIG_QUICKBOOKS: "ac_q" };
type Asked = { method: string; path: string; body: Record<string, unknown> | null };
/** A net that answers in turn and writes down what was asked. */
function net(...answers: [number, unknown][]) {
  const asked: Asked[] = [];
  const fetcher = (async (url: string, init: RequestInit) => {
    asked.push({ method: init.method!, path: url.replace("https://backend.composio.dev/api/v3.1/", ""), body: init.body ? JSON.parse(init.body as string) : null });
    const [status, body] = answers.shift()!;
    return new Response(typeof body === "string" ? body : JSON.stringify(body), { status });
  }) as unknown as typeof fetch;
  return { asked, o: { env, fetcher, sleep: async () => {} } };
}
const done = (data: unknown): [number, unknown] => [200, { data, successful: true, error: null }];

test("only what this server is set up for is offered", () => {
  assert.deepEqual(available({ env: {} }), []);
  assert.deepEqual(available({ env: { COMPOSIO_AUTH_CONFIG_XERO: "ac_x" } }), []);
  assert.deepEqual(available({ env: { COMPOSIO_API_KEY: "k" } }), ["quickbooks"]);
  assert.deepEqual(available({ env: { COMPOSIO_API_KEY: "k", COMPOSIO_AUTH_CONFIG_XERO: " " } }), ["quickbooks"]);
  assert.deepEqual(available({ env }), ["quickbooks", "xero"]);
});

test("a sign-in opens for one agency, with our own app when there is one", async () => {
  const { asked, o } = net([201, { redirect_url: "https://c.test/l", connected_account_id: "ca_1" }], [201, {}]);
  assert.deepEqual(await startSignIn("xero", "ws1", "https://a.test/back", o), { url: "https://c.test/l", account: "ca_1" });
  assert.deepEqual(asked[0], { method: "POST", path: "connected_accounts/link", body: { auth_config_id: "ac_x", user_id: "ws1", callback_url: "https://a.test/back" } });
  await assert.rejects(startSignIn("xero", "ws1", "https://a.test/back", o), /no sign-in page/);
  const practice = net([201, { redirect_url: "https://c.test/l", connected_account_id: "ca_1" }]);
  await startSignIn("quickbooks", "ws1", "https://a.test/back", { ...practice.o, env: { ...env, QUICKBOOKS_SANDBOX: "1" } });
  assert.deepEqual(practice.asked[0]!.body!.connection_data, { base_url: "https://sandbox-quickbooks.api.intuit.com" });
});

test("without an app of ours QuickBooks uses Composio's, made once and looked up again after a failure", async () => {
  const link: [number, unknown] = [201, { redirect_url: "https://c.test/l", connected_account_id: "ca_1" }];
  const { asked, o } = net([200, { items: [{ id: "ac_off", is_composio_managed: true, status: "DISABLED" }] }], [201, { auth_config: { id: "ac_new" } }], link, [404, { error: { message: "gone" } }], [200, { items: [{ id: "ac_new", is_composio_managed: true }] }], link);
  const own = { ...o, env: { COMPOSIO_API_KEY: "k" } };
  await startSignIn("quickbooks", "ws1", "b", own);
  await assert.rejects(startSignIn("quickbooks", "ws1", "b", own));
  await startSignIn("quickbooks", "ws1", "b", own);
  assert.deepEqual(asked.map((a) => a.method + a.path.split("?")[0]), ["GETauth_configs", "POSTauth_configs", "POSTconnected_accounts/link", "POSTconnected_accounts/link", "GETauth_configs", "POSTconnected_accounts/link"]);
});

test("a sign-in counts only when Composio lists it for this agency and app", async () => {
  const is = async (...items: object[]) => signInState("xero", "ws1", "ca_1", net([200, { items }]).o);
  const { asked, o } = net([200, { items: [{ id: "ca_1", status: "ACTIVE" }] }]);
  assert.equal(await signInState("xero", "ws1", "ca_1", o), "active");
  assert.equal(asked[0]!.path, "connected_accounts?connected_account_ids=ca_1&user_ids=ws1&toolkit_slugs=xero&limit=10");
  assert.equal(await is(), "gone");
  assert.equal(await is({ id: "ca_2", status: "ACTIVE" }), "gone");
  assert.equal(await is({ id: "ca_1", status: "ACTIVE", is_disabled: true }), "gone");
  for (const status of ["EXPIRED", "FAILED", "REVOKED", "INACTIVE"]) assert.equal(await is({ id: "ca_1", status }), "gone", status);
  await assert.rejects(signInState("xero", "ws1", "ca_1", net([200, {}]).o), "an odd answer proves nothing");
  await assert.rejects(signInState("xero", "ws1", "ca_1", net([502, "<html>"]).o), (e: ComposioError) => !e.gone);
});

test("one that is still finishing is asked again", async () => {
  const at = (status: string): [number, unknown] => [200, { items: [{ id: "ca_1", status }] }];
  assert.equal(await settledState("xero", "ws1", "ca_1", net(at("INITIATED"), at("INITIALIZING"), at("ACTIVE")).o), "active");
  assert.equal(await settledState("xero", "ws1", "ca_1", net(...Array.from({ length: 6 }, () => at("INITIATED"))).o), "waiting");
});

test("the company is found however deep the answer wraps it", async () => {
  const info = { CompanyInfo: { Id: "1", CompanyName: " Bright Search LLC ", LegalName: "Other" } };
  for (const data of [info, { response_data: info }, { data: { data: info } }, JSON.stringify({ response_data: info }), { response_data: JSON.stringify(info) }, { QueryResponse: { CompanyInfo: [info.CompanyInfo] } }]) {
    const { asked, o } = net(done(data));
    assert.deepEqual(await companiesOf("quickbooks", "ws1", "ca_1", o), [{ id: null, name: "Bright Search LLC" }], JSON.stringify(data));
    assert.deepEqual([asked[0]!.path, asked[0]!.body!.user_id, asked[0]!.body!.connected_account_id], ["tools/execute/QUICKBOOKS_GET_COMPANY_INFO", "ws1", "ca_1"]);
  }
  assert.deepEqual(await companiesOf("quickbooks", "ws1", "ca_1", net(done({ CompanyInfo: { CompanyName: "" } })).o), []);
});

test("Xero's organizations come once each, without an accountant's practice", async () => {
  const t = (id: string, tenantType?: string) => ({ tenantId: id, tenantName: `Org ${id}`, tenantType });
  assert.deepEqual(await companiesOf("xero", "ws1", "ca_1", net(done({ response_data: [t("a", "ORGANISATION"), t("p", "PRACTICE"), t("b"), t("a", "ORGANISATION")] })).o), [{ id: "a", name: "Org a" }, { id: "b", name: "Org b" }]);
});

test("a sign-in that ended is told apart from a bad moment", async () => {
  const fails = async (error: unknown) => companiesOf("xero", "ws1", "ca_1", net([200, { data: {}, successful: false, error }]).o).then(() => assert.fail(), (e: ComposioError) => e.gone);
  for (const e of ["401 Unauthorized", "The token was revoked", "invalid_grant", "ApplicationAuthorizationFailed; 3100", { status: 403 }]) assert.equal(await fails(e), true, JSON.stringify(e));
  for (const e of ["Request timed out", "429 Too many requests", "500 Internal error", "id 4012 not found", null]) assert.equal(await fails(e), false, String(e));
  await assert.rejects(companiesOf("xero", "ws1", "ca_1", net([401, { error: { message: "Invalid API key" } }]).o), (e: ComposioError) => !e.gone, "our own key is not their sign-in");
  await assert.rejects(companiesOf("xero", "ws1", "ca_1", net([404, { error: { message: "Tool not found" } }]).o), (e: ComposioError) => !e.gone);
});

test("ending one that is already gone is fine", async () => {
  await endSignIn("ca_1", net([200, { success: true }]).o);
  await endSignIn("ca_1", net([404, {}]).o);
  await assert.rejects(endSignIn("ca_1", net([503, {}]).o));
});
