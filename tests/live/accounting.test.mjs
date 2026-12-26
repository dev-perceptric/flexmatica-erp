// Connecting an agency to QuickBooks and Xero, against the stand-in for Composio (npm run accounting).
import assert from "node:assert/strict";
import { test } from "node:test";
import { ana, api, APP, ben, person, post, rpc, ws, admin } from "./kit.mjs";

const { COMPOSIO_API } = process.env;
const composio = async (body = {}) => (await fetch(`${COMPOSIO_API}/_test`, { method: "POST", body: JSON.stringify(body) })).json();
const step = (name, more = {}, who = ana) => post("/api/accounting", { ws, step: name, ...more }, who);
const row = async () => (await api(admin, "GET", `accounting_connections?workspace_id=eq.${ws}`)).data[0] ?? null;
const mine = async () => (await composio()).accounts.filter((a) => a.user === ws);
/** Signs in on the stand-in's page and gives back the attempt in the address it returns to. */
async function signIn(provider, how = "ok", who = ana) {
  const { data } = await step("connect", { provider }, who);
  assert.ok(data.url, JSON.stringify(data));
  const back = new URL((await fetch(data.url, { method: "POST", redirect: "manual", body: new URLSearchParams({ how }) })).headers.get("location"));
  assert.equal(back.origin + back.pathname, `${APP}/settings/accounting`);
  return { attempt: back.searchParams.get("accounting"), url: data.url };
}
const old = () => api(admin, "PATCH", `accounting_connections?workspace_id=eq.${ws}`, { checked_at: "2020-01-01T00:00:00Z" });

test("only an owner can connect", async () => {
  const kim = await person("kim");
  const token = (await rpc(ana, "invite_create", { p_ws: ws, p_email: kim.email, p_role: "admin" })).data;
  assert.ok((await rpc(kim, "invite_accept", { p_token: token })).ok);
  for (const who of [ben, kim]) for (const s of ["connect", "finish", "choose", "check", "disconnect"]) assert.match((await step(s, { provider: "quickbooks" }, who)).data.error, /Only the owner/, s);
  assert.equal((await post("/api/accounting", { ws, step: "connect", provider: "quickbooks" })).ok, false);
  assert.equal((await step("connect", { provider: "sage" })).data.error, "This app is not available yet");
  assert.equal(await row(), null);
});

test("QuickBooks connects, and the way back works once, for the person who started", async () => {
  const { attempt, url } = await signIn("quickbooks");
  assert.ok(!url.includes(attempt), "whoever has the link can't finish it");
  assert.equal((await step("finish", { attempt: crypto.randomUUID() })).data.error, "This sign-in has expired. Connect again.");
  const wsB = (await api(ben, "GET", "workspaces?select=id")).data[0].id;
  assert.match((await post("/api/accounting", { ws: wsB, step: "finish", attempt }, ben)).data.error, /expired/, "someone else, in their own agency");
  assert.deepEqual((await step("finish", { attempt })).data, { ok: true });
  const r = await row();
  assert.deepEqual([r.provider, r.status, r.company_id, r.company_name, r.connected_by], ["quickbooks", "connected", null, "Bright Search LLC", ana.id]);
  assert.match((await step("finish", { attempt })).data.error, /expired/, "used");
});

test("a sign-in that was cancelled, or opened no company, changes nothing and leaves nothing", async () => {
  const was = await row();
  assert.equal((await step("finish", await signIn("xero", "no"))).data.error, "Xero wasn't connected");
  assert.equal((await step("finish", await signIn("xero", "none"))).data.error, "Xero gave no access to a company");
  assert.deepEqual(await row(), was);
  assert.deepEqual((await mine()).map((a) => a.id), [was.account]);
});

test("a bad moment can be tried again with the same way back", async () => {
  const { attempt } = await signIn("xero");
  await composio({ next: "down" });
  assert.equal((await step("finish", { attempt })).status, 502);
  assert.deepEqual((await step("finish", { attempt })).data, { ok: true });
  const r = await row();
  assert.deepEqual([r.provider, r.status, r.company_name], ["xero", "connected", "Bright Search"]);
  assert.deepEqual((await mine()).map((a) => a.id), [r.account], "the QuickBooks sign-in it replaced is gone");
});

test("two organizations: the owner picks, only one of theirs, and signing in again keeps it", async () => {
  assert.ok((await step("disconnect")).ok);
  assert.ok((await step("finish", await signIn("xero", "two"))).ok);
  const r = await row();
  assert.deepEqual([r.status, r.company_name, r.choices.map((c) => c.name)], ["choose", null, ["Bright Search", "Bright Search Ireland"]]);
  assert.match((await step("choose", { company: "someone-elses" })).data.error, /not available any more/);
  assert.match((await step("choose", {})).data.error, /not available any more/);
  assert.ok((await step("choose", { company: r.choices[1].id })).ok);
  assert.match((await step("choose", { company: r.choices[0].id })).data.error, /no organization to choose/);
  assert.ok((await step("finish", await signIn("xero", "two"))).ok);
  const again = await row();
  assert.deepEqual([again.status, again.company_name, again.account === r.account], ["connected", "Bright Search Ireland", false]);
});

test("a sign-in that ended shows, a bad moment doesn't, and one organization can close", async () => {
  const { account, company_id } = await row();
  await composio({ account, status: "EXPIRED" });
  assert.deepEqual((await step("check")).data, { changed: false }, "asked a moment ago");
  await composio({ account, status: "ACTIVE" });
  await old();
  await composio({ next: "down" });
  assert.equal((await step("check")).status, 502);
  assert.equal((await row()).status, "connected");
  assert.deepEqual((await step("check")).data, { changed: false });
  await old();
  await composio({ account, companies: [] });
  assert.deepEqual((await step("check")).data, { changed: true });
  assert.deepEqual([(await row()).status, (await row()).company_id], ["lapsed", company_id]);
  assert.ok((await step("finish", await signIn("xero", "two"))).ok);
  await composio({ account: (await row()).account, status: "REVOKED" });
  await old();
  assert.deepEqual((await step("check")).data, { changed: true });
  assert.equal((await row()).status, "lapsed");
});

test("an hour later the way back is closed, and the next connect clears it away", async () => {
  const { attempt } = await signIn("quickbooks");
  await api(admin, "PATCH", `accounting_attempts?id=eq.${attempt}`, { created_at: new Date(Date.now() - 3_700_000).toISOString() });
  assert.match((await step("finish", { attempt })).data.error, /expired/);
  const later = await signIn("quickbooks");
  await api(admin, "PATCH", `accounting_attempts?id=eq.${later.attempt}`, { created_at: new Date(Date.now() - 3_700_000).toISOString() });
  await step("connect", { provider: "quickbooks" });
  assert.deepEqual((await api(admin, "GET", `accounting_attempts?id=eq.${later.attempt}`)).data, []);
});

test("disconnecting ends it at Composio first", async () => {
  const { account } = await row();
  await composio({ next: "down" });
  assert.equal((await step("disconnect")).ok, false);
  assert.ok(await row(), "still there to try again");
  assert.ok((await step("disconnect")).ok);
  assert.equal(await row(), null);
  assert.ok(!(await mine()).some((a) => a.id === account));
  assert.ok((await step("disconnect")).ok, "twice is fine");
});
