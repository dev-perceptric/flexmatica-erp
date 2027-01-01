// A signed document stays as it was signed, and a signature never goes without a trace (db/057_contract_care.sql), on the real
// database API. Needs npm run db:reset first, and .env.local. Run with: npm run test:live
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { before, test } from "node:test";
import { admin, ana, api, ben, client, get, MONTH, rpc, ws } from "./kit.mjs";

const PNG = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";
const MARK = `data:image/png;base64,${PNG}`;
const ok = async (promise) => { const r = await promise; assert.ok(r.ok, JSON.stringify(r.data)); return r.data; };
const says = async (promise, words) => { const r = await promise; assert.equal(r.ok, false, `expected "${words}"`); assert.match(r.data.message, words); };
const add = async (table, row) => (await ok(api(ana, "POST", `${table}?select=*`, { workspace_id: ws, ...row })))[0];
const past = (path, body) => ok(api(admin, "PATCH", path, body));
const sha = (b) => createHash("sha256").update(b).digest("hex");
let n = 0;
const someone = async (c, name) => {
  const email = `${name.split(" ")[0].toLowerCase()}${++n}-${Date.now()}@example.test`;
  return { id: (await ok(rpc(ana, "record_new", { p_ws: ws, p_type: "person", p_values: { name, email, company_id: c.id } }))).id, email };
};
const remove = (type, id) => rpc(ana, "delete_records", { p_type: type, p_ids: [id] });
const mailed = async (path, kind) => ok(api(admin, "GET", `emails?${path}&kind=eq.${kind}&select=to_email,state,data,due_at&order=created_at`));
before(async () => {
  await ok(api(admin, "POST", "stripe_accounts", { workspace_id: ws, account_id: `acct_c${Date.now()}`, charges_enabled: true }));
  await ok(api(admin, "POST", "controls?on_conflict=workspace_id", { workspace_id: ws, log: true }));
});

// The same things hold for a quote and for a contract of its own.
const kinds = {
  quote: {
    table: "quotes", made: (c, more) => add("quotes", { company_id: c.id, contact_id: c.who, title: "SEO", lines: MONTH, ...more }),
    sign: async (d, second = false, more = {}) => {
      const p_token = second ? d.token2 : d.token;
      const p = (await rpc(null, "contract_preview", { p_token, p_picked: [] })).data;
      return rpc(null, "quote_sign", { p_token, p_version: d.version, p_name: second ? "Bo Chen" : "Ana Ruiz", p_picked: [], p_key: p?.key, p_mark: MARK, p_initials: MARK, ...more });
    },
    one: (r) => r.half?.signature ?? r.signature, two: (r) => r.signature2,
  },
  agreement: {
    table: "agreements", made: (c, more) => add("agreements", { company_id: c.id, contact_id: c.who, name: "Confidentiality", body: "{{client}} and {{agency}} agree. {{signatory}}.", ...more }),
    sign: async (d, second = false, more = {}) => {
      const p_token = second ? d.token2 : d.token;
      const key = (await rpc(null, "agreement_open", { p_token })).data?.key;
      return rpc(null, "agreement_sign", { p_token, p_version: d.version, p_name: second ? "Bo Chen" : "Ana Ruiz", p_key: key, p_mark: MARK, ...more });
    },
    one: (r) => r.sign1, two: (r) => r.sign2,
  },
};
for (const [kind, k] of Object.entries(kinds)) {
  const see = async (t) => (await rpc(null, `${kind}_open`, { p_token: t })).data;
  const send = (d) => ok(rpc(ana, `${kind}_send`, { p_id: d.id }));
  const row = async (d) => (await ok(api(admin, "GET", `${k.table}?id=eq.${d.id}&select=*`)))[0];

  test(`${kind}: nobody who still has to sign is deleted, and two are asked means two sign`, async () => {
    const c = await client();
    const bo = await someone(c, "Bo Chen");
    const d = await k.made(c, { second_id: bo.id });
    await send(d);
    await says(remove("person", bo.id), /^Bo Chen is asked to sign .*, so they can't be deleted\. Please change the signatory first\.$/);
    await says(remove("person", c.who), /^Ana Ruiz is asked to sign/);
    // However the second one's record went away, one signature isn't enough.
    await past(`${k.table}?id=eq.${d.id}`, { second_id: null });
    await ok(k.sign(d));
    assert.deepEqual([(await row(d)).status === "signed", (await see(d.token)).turn], [false, "second"]);
    await ok(k.sign(d, true));
    const done = await row(d);
    assert.deepEqual([done.status, k.two(done).email], ["signed", bo.email]);
    await ok(remove("person", bo.id));
    assert.equal((await see(d.token)).second.person, "Bo Chen");
  });

  test(`${kind}: one that expired doesn't hold anyone back, and the whole client still goes`, async () => {
    const c = await client();
    const d = await k.made(c);
    await send(d);
    await past(`${k.table}?id=eq.${d.id}`, { expires_on: "2020-01-01" });
    await ok(remove("person", c.who));
    assert.equal((await row(d)).asked.first.name, "Ana Ruiz");
    const whole = await client();
    await send(await k.made(whole));
    await ok(remove("company", whole.id));
  });

  test(`${kind}: the signature and the copies name the address that was asked`, async () => {
    const c = await client();
    const d = await k.made(c);
    await send(d);
    const [{ to_email: asked }] = await mailed(`${kind}_id=eq.${d.id}`, kind);
    await ok(api(ana, "PATCH", `contacts?id=eq.${c.who}`, { email: `other-${Date.now()}@example.test`, name: "Somebody Else" }));
    const page = await see(d.token);
    assert.equal(page.person, "Ana Ruiz");
    if (kind === "agreement") assert.match(page.terms, /Ana Ruiz\.$/);
    await ok(k.sign(d));
    const done = await row(d);
    assert.equal(k.one(done).email, asked);
    const [copy] = await mailed(`${kind}_id=eq.${d.id}`, kind === "quote" ? "quote_signed" : "agreement_copy");
    assert.equal(copy.to_email, asked);
  });

  test(`${kind}: a reminder to a corrected address makes that the one who was asked`, async () => {
    const c = await client();
    const d = await k.made(c);
    await send(d);
    const email = `right-${Date.now()}@example.test`;
    await ok(api(ana, "PATCH", `contacts?id=eq.${c.who}`, { email }));
    await past(`emails?${kind}_id=eq.${d.id}`, { created_at: new Date(Date.now() - 2 * 3600e3).toISOString() });
    assert.equal(await ok(rpc(ana, `${kind}_remind`, { p_id: d.id })), email);
    await ok(k.sign(d));
    assert.equal(k.one(await row(d)).email, email);
  });

  test(`${kind}: once signed, names and looks stay, and each signature says what it was for`, async () => {
    const c = await client();
    const d = await k.made(c, kind === "quote" ? { contract_id: (await add("contracts", { name: "MSA", body: "{{client}} hires {{agency}}." })).id } : {});
    await send(d);
    await ok(k.sign(d));
    const before_ = await see(d.token);
    const was = (await get(`workspaces?id=eq.${ws}&select=name,logo`))[0];
    await ok(api(ana, "PATCH", `workspaces?id=eq.${ws}`, { name: "Renamed agency" }));
    await ok(api(ana, "PATCH", `companies?id=eq.${c.id}`, { name: "Renamed client" }));
    const after = await see(d.token);
    assert.deepEqual([after.agency, after.client, after.logo, after.terms], [before_.agency, before_.client, before_.logo, before_.terms]);
    const s = k.one(await row(d));
    assert.equal(s.words, sha(after.terms));
    assert.match(s.key, /^[0-9a-f]{32,64}$/);
    await ok(api(ana, "PATCH", `workspaces?id=eq.${ws}`, { name: was.name }));
  });

  test(`${kind}: a signature taken back leaves a trace, and the new version says so`, async () => {
    const c = await client();
    const bo = await someone(c, "Bo Chen");
    const d = await k.made(c, { second_id: bo.id });
    await send(d);
    await ok(k.sign(d));
    await ok(rpc(null, `${kind}_seen`, { p_token: d.token2 }));
    assert.ok((await row(d)).viewed2_at, "the second one opened it");
    await says(api(ana, "DELETE", `${k.table}?id=eq.${d.id}`).then((r) => (r.ok && !r.data.length ? { ok: false, data: { message: "can't be deleted" } } : r)), /can't be deleted/);
    await ok(rpc(ana, `${kind}_reopen`, { p_id: d.id }));
    let now = await row(d);
    assert.equal(now.viewed2_at, null);
    assert.deepEqual(now.withdrawn.map((w) => [w.version, w.name, w.why, w.by, Boolean(w.at && w.off)]), [[1, "Ana Ruiz", "edited", ana.email, true]]);
    await send(d);
    assert.equal((await see(d.token)).replaced.name, "Ana Ruiz");
    d.version = 2;
    await ok(k.sign(d));
    await ok(rpc(null, `${kind}_decline`, { p_token: d.token2, p_version: 2, p_reason: "No" }));
    now = await row(d);
    assert.deepEqual(now.withdrawn.map((w) => w.why), ["edited", "declined"]);
    const log = await ok(api(admin, "GET", `changes?workspace_id=eq.${ws}&what=eq.${kind === "quote" ? "quote" : "contract"}&did=eq.changed&select=was,now&order=id.desc&limit=2`));
    assert.deepEqual(log.map((x) => x.now.status), ["declined", "draft"], "in the change log");
  });

  test(`${kind}: the second signatory changes while the first signature stays`, async () => {
    const c = await client();
    const [bo, cy] = [await someone(c, "Bo Chen"), await someone(c, "Cy Park")];
    const d = await k.made(c, { second_id: bo.id });
    await send(d);
    await ok(k.sign(d));
    const change = (who, to) => rpc(who, "second_change", { p_kind: kind, p_id: d.id, p_contact: to });
    await says(change(ben, cy.id), /Document not found/);
    await says(change(ana, c.who), /another person/);
    assert.equal(await ok(change(ana, cy.id)), "Cy Park");
    const now = await row(d);
    assert.notEqual(now.token2, d.token2);
    assert.notEqual((await see(d.token2))?.state, "open");
    assert.equal(k.one(now).name, "Ana Ruiz");
    const asks = (await mailed(`${kind}_id=eq.${d.id}`, kind)).filter((m) => m.data.second);
    assert.deepEqual(asks.map((m) => [m.to_email, m.state]).at(-1), [cy.email, "waiting"]);
    assert.notEqual(asks[0].state, "waiting", "the one on its way to the old person stopped");
    await ok(remove("person", bo.id));
    await ok(k.sign({ ...d, token2: now.token2 }, true));
    const done = await row(d);
    assert.deepEqual([done.status, k.two(done).email], ["signed", cy.email]);
    await says(change(ana, cy.id), /open document/);
  });

  test(`${kind}: a signature picture that can't be drawn is refused`, async () => {
    const d = await k.made(await client());
    await send(d);
    await says(k.sign(d, false, { p_mark: "data:image/png;base64,iVBORw0KGgoAAAAA" }), /ignature/);
    await ok(k.sign(d));
  });

  test(`${kind}: the signed copy is kept once, for the server only`, async () => {
    const d = await k.made(await client());
    await send(d);
    const args = { p_kind: kind, p_token: d.token, p_data: Buffer.from("%PDF-1").toString("base64") };
    assert.equal(await ok(rpc(admin, "signed_keep", args)), null, "not before it's signed");
    await ok(k.sign(d));
    for (const who of [ana, null]) for (const [fn, body] of [["signed_keep", args], ["signed_file", { p_kind: kind, p_token: d.token }]]) assert.equal((await rpc(who, fn, body)).ok, false);
    assert.equal((await ok(rpc(admin, "signed_keep", args))).sha, sha("%PDF-1"));
    const again = await ok(rpc(admin, "signed_keep", { ...args, p_data: Buffer.from("%PDF-2").toString("base64") }));
    assert.equal(again.sha, sha("%PDF-1"), "the first one stays");
    assert.equal((await api(ana, "GET", "signed_files?select=id")).ok, false);
  });
}

test("a deleted template stops its drafts until another one, or none, is picked", async () => {
  const c = await client();
  const k = await add("contracts", { name: "MSA 2024", body: "Words" });
  const [q, none] = [await kinds.quote.made(c, { contract_id: k.id }), await kinds.quote.made(c, { contract_id: k.id })];
  await ok(api(ana, "DELETE", `contracts?id=eq.${k.id}`));
  await says(rpc(ana, "quote_send", { p_id: q.id }), /^The contract template “MSA 2024” was deleted\. Please choose a contract, or None\.$/);
  const other = await add("contracts", { name: "MSA 2026", body: "Words" });
  await ok(api(ana, "PATCH", `quotes?id=eq.${q.id}`, { contract_id: other.id }));
  assert.equal((await get(`quotes?id=eq.${q.id}&select=lost_contract`))[0].lost_contract, null);
  await ok(rpc(ana, "quote_send", { p_id: q.id }));
  await ok(api(ana, "PATCH", `quotes?id=eq.${none.id}`, { contract_id: null, lost_contract: null }));
  await ok(rpc(ana, "quote_send", { p_id: none.id }));
});

test("signed and not paid: the signer's copy and the teammate's note wait half an hour", async () => {
  const d = await kinds.quote.made(await client());
  await ok(rpc(ana, "quote_send", { p_id: d.id }));
  await ok(kinds.quote.sign(d));
  for (const kind of ["quote_signed", "team_signed"]) {
    const list = await mailed(`quote_id=eq.${d.id}`, kind);
    assert.equal(list.length, 1, kind);
    const wait = (Date.parse(list[0].due_at) - Date.now()) / 60e3;
    assert.ok(wait > 25 && wait <= 31, `${kind}: ${wait} minutes`);
  }
});

test("how full the storage is, for the agency itself", async () => {
  const percent = await ok(rpc(ana, "files_full", { p_ws: ws }));
  assert.ok(percent >= 0 && percent < 5);
  assert.equal(await ok(rpc(ben, "files_full", { p_ws: ws })), null);
});
