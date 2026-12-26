// A second person signing at the client, contracts without a quote, and the business details on invoices, on the real
// database API. Needs npm run db:reset first, and .env.local. Run with: npm run test:live
import assert from "node:assert/strict";
import { before, test } from "node:test";
import { admin, ana, api, ben, client, get, MONTH, line, rpc, ws } from "./kit.mjs";

const PNG = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";
const MARK = `data:image/png;base64,${PNG}`;
const PDF = Buffer.from("%PDF-1.4\n% an agreement\n").toString("base64");
const field = (x) => ({ id: "s", page: 1, x: 10, y: 10, w: 100, h: 30, kind: "signature", who: "client", required: true, label: "", ...x });
const ok = async (promise) => { const r = await promise; assert.ok(r.ok, JSON.stringify(r.data)); return r.data; };
const says = async (promise, words) => { const r = await promise; assert.equal(r.ok, false, `expected "${words}"`); assert.match(r.data.message, words); };
const add = async (table, row, select = "*") => (await ok(api(ana, "POST", `${table}?select=${select}`, { workspace_id: ws, ...row })))[0];
const set = (path, body) => ok(api(ana, "PATCH", path, body));
const past = (path, body) => ok(api(admin, "PATCH", path, body));
let c, bo;
before(async () => {
  await ok(api(admin, "POST", "stripe_accounts", { workspace_id: ws, account_id: `acct_s${Date.now()}`, charges_enabled: true }));
  c = await client();
  bo = (await ok(rpc(ana, "record_new", { p_ws: ws, p_type: "person", p_values: { name: "Bo Chen", email: `bo-${Date.now()}@example.test`, company_id: c.id } }))).id;
});

// Quotes ------------------------------------------------------------------------------------------------------------------
const quote = (more = {}) => add("quotes", { company_id: c.id, contact_id: c.who, second_id: bo, title: "SEO", lines: MONTH, ...more });
const see = async (t) => (await rpc(null, "quote_open", { p_token: t })).data;
const sign = async (q, second = false, more = {}) => {
  const token = second ? q.token2 : q.token;
  const p = (await rpc(null, "contract_preview", { p_token: token, p_picked: more.p_picked ?? [] })).data;
  return rpc(null, "quote_sign", { p_token: token, p_version: q.version, p_name: second ? "Bo Chen" : "Ana Ruiz", p_picked: [], p_key: p?.key, p_mark: MARK, p_initials: MARK, ...more });
};

test("two people sign a quote one after the other, and it's signed once both have", async () => {
  const q = await quote({ lines: [...MONTH, line({ id: "x", name: "Links", price: 20000, optional: true })] });
  await ok(rpc(ana, "quote_send", { p_id: q.id }));
  assert.equal((await see(q.token2)).state, "waiting");
  await says(sign(q, true), /has changed/);
  await ok(sign(q, false, { p_picked: ["x"] }));
  let [one, two] = [await see(q.token), await see(q.token2)];
  assert.deepEqual([one.state, one.as, one.turn, one.signed_by, one.pay, one.second.person, one.second.name], ["open", "first", "second", "Ana Ruiz", null, "Bo Chen", null]);
  assert.deepEqual([two.state, two.as, two.turn, two.pay, two.lines.find((l) => l.id === "x").picked], ["open", "second", "second", null, true]);
  assert.equal(two.mark, MARK);
  await says(sign(q), /already signed/);
  assert.equal((await rpc(null, "pay_preview", { p_token: q.token2, p_picked: [] })).data, null, "how it's paid is for the first one only");
  const row = (await get(`quotes?id=eq.${q.id}&select=status,signature,half`))[0];
  assert.deepEqual([row.status, row.signature, row.half.signature.name], ["viewed", null, "Ana Ruiz"]);
  await ok(sign(q, true));
  [one, two] = [await see(q.token), await see(q.token2)];
  assert.deepEqual([one.state, one.turn, one.second.name, one.pay.month > 0, two.state, two.pay, two.receipt], ["signed", null, "Bo Chen", true, "signed", null, null]);
  const done = (await get(`quotes?id=eq.${q.id}&select=status,signature,signature2,half,marks2`))[0];
  assert.deepEqual([done.status, done.signature.name, done.signature2.name, done.half, done.marks2.mark], ["signed", "Ana Ruiz", "Bo Chen", null, MARK]);
  assert.equal((await rpc(admin, "quote_record", { p_token: q.token2 })).data?.signature2?.name ?? (await rpc(admin, "quote_record", { p_token: q.token })).data.signature2.name, "Bo Chen");
});

test("the second person is somebody else with an address, and needs a place on a PDF", async () => {
  await says(rpc(ana, "quote_send", { p_id: (await quote({ second_id: c.who })).id }), /another person/);
  const other = await client();
  await says(rpc(ana, "quote_send", { p_id: (await quote({ second_id: other.who })).id }), /Second signatory with an email/);
  const file = await add("files", { kind: "pdf", name: "a.pdf", data: PDF });
  const pages = [{ width: 612, height: 792 }];
  const k = async (fields) => (await add("contracts", { name: "MSA", file_id: file.id, pages, fields })).id;
  await says(rpc(ana, "quote_send", { p_id: (await quote({ contract_id: await k([field()]) })).id }), /Second signature field required/);
  const both = await k([field(), field({ id: "t", kind: "title" }), field({ id: "s2", who: "second" }), field({ id: "t2", kind: "title", who: "second" })]);
  await says(rpc(ana, "quote_send", { p_id: (await quote({ second_id: null, contract_id: both })).id }), /Second signatory required/);
  const q = await quote({ contract_id: both });
  await ok(rpc(ana, "quote_send", { p_id: q.id }));
  assert.equal((await rpc(null, "contract_file", { p_token: q.token })).data, PDF);
  await ok(sign(q, false, { p_fields: { t: "CEO", t2: "not theirs" } }));
  await says(sign(q, true), /Required contract field missing/);
  assert.equal((await rpc(null, "contract_file", { p_token: q.token2 })).data, PDF);
  await ok(sign(q, true, { p_fields: { t2: "CFO", t: "not theirs" } }));
  assert.deepEqual((await see(q.token)).contract.filled, { t: "CEO", t2: "CFO" });
});

test("editing or declining after the first signature takes it back", async () => {
  const q = await quote();
  await ok(rpc(ana, "quote_send", { p_id: q.id }));
  await ok(sign(q));
  await ok(rpc(ana, "quote_reopen", { p_id: q.id }));
  assert.equal((await see(q.token2)).state, "updating");
  await ok(rpc(ana, "quote_send", { p_id: q.id }));
  assert.deepEqual([(await see(q.token)).turn, (await see(q.token2)).state], ["first", "waiting"]);
  q.version = 2;
  await ok(sign(q));
  await ok(rpc(null, "quote_decline", { p_token: q.token2, p_version: 2, p_reason: "Too much" }));
  const row = (await get(`quotes?id=eq.${q.id}&select=status,half,signature,decline_reason`))[0];
  assert.deepEqual(row, { status: "declined", half: null, signature: null, decline_reason: "Too much" });
  assert.equal((await see(q.token)).state, "declined");
});

test("two signatures at once become one", async () => {
  const q = await quote();
  await ok(rpc(ana, "quote_send", { p_id: q.id }));
  assert.equal((await Promise.all(Array.from({ length: 5 }, () => sign(q)))).filter((r) => r.ok).length, 1);
  assert.equal((await Promise.all(Array.from({ length: 5 }, () => sign(q, true)))).filter((r) => r.ok).length, 1);
});

// Contracts without a quote ---------------------------------------------------------------------------------------------------
const doc = (more = {}) => add("agreements", { company_id: c.id, contact_id: c.who, name: "Confidentiality", body: "{{client}} and {{agency}} agree on {{date}}. {{signatory}}.", ...more });
const look = async (t) => (await rpc(null, "agreement_open", { p_token: t })).data;
const agree = async (a, second = false, more = {}) => {
  const token = second ? a.token2 : a.token;
  return rpc(null, "agreement_sign", { p_token: token, p_version: a.version, p_name: second ? "Bo Chen" : "Ana Ruiz", p_key: (await look(token))?.key, p_mark: MARK, ...more });
};

test("a contract without a quote is written, sent, viewed and signed", async () => {
  const a = await doc();
  assert.equal((await look(a.token)).state, "updating");
  await ok(rpc(ana, "agreement_send", { p_id: a.id }));
  const page = await look(a.token);
  assert.match(page.terms, /^Client \d+ and Agency A agree on \w+ \d+, \d{4}\. Ana Ruiz\.$/);
  assert.deepEqual([page.state, page.as, page.turn, page.second], ["open", "first", "first", null]);
  assert.equal(await look(a.token2), null, "there is no second link without a second person");
  await ok(rpc(ana, "agreement_seen", { p_token: a.token }));
  assert.equal((await get(`agreements?id=eq.${a.id}&select=status`))[0].status, "sent", "a teammate looking isn't the client");
  await ok(rpc(null, "agreement_seen", { p_token: a.token }));
  assert.equal((await get(`agreements?id=eq.${a.id}&select=status`))[0].status, "viewed");
  await says(agree(a, false, { p_key: "x" }), /contract has changed/);
  await says(agree(a, false, { p_mark: null }), /Signature required/);
  await says(rpc(ana, "agreement_sign", { p_token: a.token, p_version: 1, p_name: "Ana Ruiz", p_key: page.key, p_mark: MARK }), /Only the client/);
  await ok(agree(a));
  await says(agree(a), /already signed/);
  const done = await look(a.token);
  assert.deepEqual([done.state, done.signed_by, done.terms], ["signed", "Ana Ruiz", page.terms]);
  // Renaming the client later doesn't change what was signed.
  await set(`companies?id=eq.${c.id}`, { name: "New name" });
  assert.equal((await look(a.token)).terms, page.terms);
  const r = (await rpc(admin, "agreement_record", { p_token: a.token })).data;
  assert.equal(r.signature.name, "Ana Ruiz");
  assert.ok(!("mark" in r.signature));
});

test("what's in it has to fit a contract without a quote", async () => {
  const send = async (more, words) => says(rpc(ana, "agreement_send", { p_id: (await doc(more)).id }), words);
  await send({ body: " " }, /Contract text required/);
  await send({ body: "Costs {{monthly}}" }, /Quote field/);
  await send({ contact_id: null }, /Signatory with an email/);
  await send({ expires_on: "2020-01-01" }, /Expiry date in the past/);
  const file = await add("files", { kind: "pdf", name: "nda.pdf", data: PDF });
  const pdf = { body: "", file_id: file.id, pages: [{ width: 612, height: 792 }] };
  await send(pdf, /Client signature field required/);
  await send({ ...pdf, fields: [field(), field({ id: "m", who: "quote", kind: "monthly" })] }, /Quote field/);
  const a = await doc({ ...pdf, fields: [field(), field({ id: "n", kind: "title" })] });
  assert.equal((await rpc(null, "agreement_file", { p_token: a.token })).data, null);
  await ok(rpc(ana, "agreement_send", { p_id: a.id }));
  assert.equal((await rpc(null, "agreement_file", { p_token: a.token })).data, PDF);
  await says(agree(a), /Required contract field missing/);
  await ok(agree(a, false, { p_fields: { n: "CEO", other: "x" } }));
  assert.deepEqual((await look(a.token)).contract.filled, { n: "CEO" });
  await says(api(ana, "DELETE", `files?id=eq.${file.id}`), /./);
});

test("two people sign it, and the second can also say no", async () => {
  const a = await doc({ second_id: bo });
  await ok(rpc(ana, "agreement_send", { p_id: a.id }));
  assert.equal((await look(a.token2)).state, "waiting");
  await ok(agree(a));
  assert.deepEqual([(await look(a.token)).turn, (await look(a.token2)).as, (await look(a.token2)).signed_by], ["second", "second", "Ana Ruiz"]);
  await ok(agree(a, true));
  assert.deepEqual([(await look(a.token)).second.name, (await look(a.token2)).state], ["Bo Chen", "signed"]);
  const b = await doc({ second_id: bo });
  await ok(rpc(ana, "agreement_send", { p_id: b.id }));
  await ok(agree(b));
  await ok(rpc(null, "agreement_decline", { p_token: b.token2, p_version: 1, p_reason: "No" }));
  const row = (await get(`agreements?id=eq.${b.id}&select=status,sign1,decline_reason`))[0];
  assert.deepEqual(row, { status: "declined", sign1: null, decline_reason: "No" });
  await ok(rpc(ana, "agreement_reopen", { p_id: b.id }));
  await ok(rpc(ana, "agreement_send", { p_id: b.id }));
  assert.equal((await look(b.token)).version, 2);
});

test("an expired one is closed until it's extended", async () => {
  const a = await doc();
  await ok(rpc(ana, "agreement_send", { p_id: a.id }));
  const key = (await look(a.token)).key;
  await past(`agreements?id=eq.${a.id}`, { expires_on: "2020-01-01" });
  assert.equal((await look(a.token)).state, "expired");
  await says(agree(a, false, { p_key: key }), /expired/);
  await ok(rpc(ana, "agreement_extend", { p_id: a.id }));
  await ok(agree(a));
});

test("nobody outside the agency reads or changes them, and a signed one stays", async () => {
  const a = await doc();
  assert.deepEqual((await api(ben, "GET", "agreements?select=id")).data, []);
  assert.ok(!(await api(null, "GET", "agreements?select=id")).data?.length);
  for (const f of ["agreement_send", "agreement_reopen", "agreement_extend", "agreement_remind"]) {
    await says(rpc(ben, f, { p_id: a.id }), /not found/);
    assert.equal((await rpc(null, f, { p_id: a.id })).ok, false);
  }
  for (const [f, body] of [["agreement_record", { p_token: a.token }], ["agreement_tick", {}], ["agreement_by", { p_token: a.token }], ["agreement_to_answer", { p_token: a.token, p_version: 1 }]]) for (const who of [null, ana]) assert.equal((await rpc(who, f, body)).ok, false, f);
  assert.equal((await api(ana, "PATCH", `agreements?id=eq.${a.id}`, { status: "signed" })).ok, false);
  assert.equal((await api(ben, "POST", "agreements", { workspace_id: ws, company_id: c.id, name: "x" })).ok, false);
  await ok(rpc(ana, "agreement_send", { p_id: a.id }));
  assert.deepEqual((await api(ana, "PATCH", `agreements?id=eq.${a.id}`, { body: "Other words" })).data, [], "a sent one isn't edited");
  await ok(agree(a));
  assert.deepEqual((await api(ana, "DELETE", `agreements?id=eq.${a.id}`)).data, []);
  await says(api(ana, "DELETE", `companies?id=eq.${c.id}`), /signed (quote|contract) can't be deleted/);
  await says(rpc(ana, "agreement_reopen", { p_id: a.id }), /can't be changed/);
});

test("Home lists the ones that need someone", async () => {
  const [no, old, wait] = await Promise.all([doc({ name: "No" }), doc({ name: "Old" }), doc({ name: "Wait" })]);
  for (const a of [no, old, wait]) await ok(rpc(ana, "agreement_send", { p_id: a.id }));
  await ok(rpc(null, "agreement_decline", { p_token: no.token, p_version: 1, p_reason: "Not now" }));
  const day = (n) => new Date(Date.now() - n * 864e5).toISOString();
  await past(`agreements?id=eq.${old.id}`, { expires_on: day(5).slice(0, 10) });
  await past(`agreements?id=eq.${wait.id}`, { sent_at: day(4) });
  const needs = (await ok(rpc(ana, "home", { p_ws: ws }))).needs.filter((n) => n.agreement);
  const kind = (a) => needs.find((n) => n.agreement === a.id)?.kind;
  assert.deepEqual([kind(no), kind(old), kind(wait)], ["declined", "expired", "waiting"]);
  assert.equal(needs.find((n) => n.agreement === no.id).note, "Not now");
});

// Invoice details -------------------------------------------------------------------------------------------------------------
test("an invoice names both businesses as they were that day", async () => {
  const k = await client();
  const sale = async () => {
    const s = await add("sales", { company_id: k.id, contact_id: k.who, lines: [line({ every: "once" })] }, "id,token");
    await ok(rpc(ana, "sale_send", { p_id: s.id }));
    return s;
  };
  const read = async (s) => (await rpc(null, "sale_open", { p_token: s.token })).data.details;
  const early = await sale();
  assert.deepEqual([(await read(early)).from, (await read(early)).to], [{}, {}]);
  await set(`workspaces?id=eq.${ws}`, { bill_name: "Agency A LLC", bill_address: "1 Main St\nNew York", bill_tax: "12-3456789" });
  await ok(rpc(ana, "set_cell", { p_type: "company", p_id: k.id, p_key: "bill_name", p_value: "Client Inc." }));
  const from = { name: "Agency A LLC", address: "1 Main St\nNew York", tax_id: "12-3456789" };
  assert.deepEqual([(await read(early)).from, (await read(early)).to], [from, { name: "Client Inc." }], "one made too early can still be put right");
  const s = await sale();
  await set(`workspaces?id=eq.${ws}`, { bill_name: "Moved LLC", bill_address: null });
  assert.deepEqual((await read(s)).from, from, "one that had them keeps them");
  assert.deepEqual((await api(ben, "PATCH", `workspaces?id=eq.${ws}`, { bill_name: "x" })).data, []);
});
