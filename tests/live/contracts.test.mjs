// Proposals and contracts on the real database API: who can change one, what goes into it, and that a client signs
// exactly what they saw. Needs npm run db:reset first, and .env.local. Run with: npm run test:live
import assert from "node:assert/strict";
import { before, test } from "node:test";
import { admin, ana, api, ben, client, get, MONTH, line, person, rpc, ws } from "./kit.mjs";

const PNG = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";
const MARK = `data:image/png;base64,${PNG}`;
const PDF = Buffer.from("%PDF-1.4\n% a contract\n").toString("base64");
const field = (x) => ({ id: "s", page: 1, x: 10, y: 10, w: 100, h: 30, kind: "signature", who: "client", required: true, label: "", ...x });
const slide = (x) => ({ id: "one", layout: "text", heading: "Overview", text: "Words", image: "", items: [], ...x });
const says = async (promise, words) => {
  const r = await promise;
  assert.equal(r.ok, false, `expected "${words}"`);
  assert.match(r.data.message, words);
};
const add = async (table, row) => {
  const r = await api(ana, "POST", `${table}?select=id`, { workspace_id: ws, ...row });
  assert.ok(r.ok, JSON.stringify(r.data));
  return r.data[0].id;
};
let c;
const quote = async (more = {}) => {
  const r = await api(ana, "POST", "quotes?select=id,token,number", { workspace_id: ws, company_id: c.id, contact_id: c.who, title: "SEO", lines: MONTH, ...more });
  assert.ok(r.ok, JSON.stringify(r.data));
  return r.data[0];
};
const send = (q) => rpc(ana, "quote_send", { p_id: q.id });
const preview = async (q, picked = []) => (await rpc(null, "contract_preview", { p_token: q.token, p_picked: picked })).data;
const sign = async (q, more = {}) => rpc(null, "quote_sign", { p_token: q.token, p_version: 1, p_name: "Ana Ruiz", p_picked: [], p_key: (await preview(q, more.p_picked))?.key, p_mark: MARK, p_initials: MARK, ...more });
before(async () => {
  assert.ok((await api(admin, "POST", "stripe_accounts", { workspace_id: ws, account_id: `acct_k${Date.now()}`, charges_enabled: true })).ok);
  c = await client();
});

test("a written contract is filled from its quote, with the extras they pick", async () => {
  const id = await add("contracts", { name: "Retainer", body: "{{client}} pays {{agency}} {{ monthly }} from {{start}}. Quote {{number}}. {{term}}. Signed by {{signatory}}." });
  const lines = [...MONTH, line({ id: "x", name: "Links", price: 20000, optional: true })];
  const q = await quote({ contract_id: id, lines, min_months: 6 });
  assert.ok((await send(q)).ok);
  const plain = await preview(q);
  assert.match(plain.terms, /^Client \d+ pays Agency A \$1,800\.00 from \w+ \d+, \d{4}\. Quote \d+\. 6 months\. Signed by Ana Ruiz\.$/);
  const more = await preview(q, ["x"]);
  assert.match(more.terms, /\$2,000\.00/);
  assert.notEqual(more.key, plain.key);
  // The key of the smaller contract doesn't sign the bigger one.
  await says(sign(q, { p_picked: ["x"], p_key: plain.key }), /contract has changed/);
  await says(sign(q, { p_key: undefined }), /contract has changed/);
  assert.ok((await sign(q, { p_picked: ["x"] })).ok);
  const seen = (await rpc(null, "quote_open", { p_token: q.token })).data;
  assert.equal(seen.terms, more.terms);
  assert.deepEqual([seen.contract.name, seen.mark], ["Retainer", MARK]);
  assert.equal(await preview(q), null);
});

test("a contract that isn't ready stops the quote from going out", async () => {
  const bad = async (row, words) => says(send(await quote({ contract_id: await add("contracts", { name: "Bad", ...row }) })), words);
  await bad({ body: " " }, /Contract text required/);
  await bad({ body: "Pays {{price}}" }, /Unknown field/);
  const file_id = await add("files", { kind: "pdf", name: "a.pdf", data: PDF });
  const pages = [{ width: 612, height: 792 }];
  await bad({ file_id, pages }, /Client signature field required/);
  await bad({ file_id, pages, fields: [field(), field({ id: "a", who: "agency" })] }, /Agency signature required/);
});

test("a PDF contract: required fields, the file only with its own link, and the record", async () => {
  const file_id = await add("files", { kind: "pdf", name: "a.pdf", data: PDF });
  const fields = [field(), field({ id: "t", kind: "title" }), field({ id: "k", kind: "checkbox", required: false }), field({ id: "a", who: "agency" }), field({ id: "m", who: "quote", kind: "monthly" })];
  const id = await add("contracts", { name: "MSA", file_id, pages: [{ width: 612, height: 792 }], fields });
  assert.ok((await api(ana, "PATCH", `workspaces?id=eq.${ws}`, { signer: { name: "Sam Lee", title: "Owner", mark: MARK } })).data.length);
  const [q, other] = [await quote({ contract_id: id }), await quote()];
  assert.equal((await rpc(null, "contract_file", { p_token: q.token })).data, null, "a draft's contract isn't out yet");
  assert.ok((await send(q)).ok);
  assert.ok((await send(other)).ok);
  // Changing or deleting the template later doesn't touch what was sent.
  await api(ana, "PATCH", `contracts?id=eq.${id}`, { fields: [] });
  assert.ok((await api(ana, "DELETE", `contracts?id=eq.${id}`)).ok);
  const page = (await rpc(null, "quote_open", { p_token: q.token })).data;
  assert.equal(page.contract.fields.length, 5);
  assert.deepEqual([page.contract.signer.name, page.contract.signer.mark], ["Sam Lee", MARK]);
  assert.equal((await rpc(null, "contract_file", { p_token: q.token })).data, PDF);
  assert.equal((await rpc(null, "contract_file", { p_token: other.token })).data, null);
  await says(sign(q, { p_mark: null, p_fields: { t: "CEO" } }), /Signature required/);
  await says(sign(q, { p_mark: "data:image/svg+xml;base64,AAAA" }), /could not be read/);
  await says(sign(q), /Required contract field missing/);
  assert.ok((await sign(q, { p_fields: { t: " CEO ", k: "yes", m: "$1", nope: "x" } })).ok);
  const r = (await get(`quotes?id=eq.${q.id}&select=signature,contract_id`))[0];
  assert.deepEqual([r.signature.fields, r.contract_id], [{ t: "CEO" }, null], "only the client's own fields are kept");
  assert.equal(r.signature.sha, page.contract.sha);
  assert.match(r.signature.sha, /^[0-9a-f]{64}$/);
  assert.equal((await rpc(null, "quote_record", { p_token: q.token })).ok, false);
  assert.equal((await rpc(ana, "quote_record", { p_token: q.token })).ok, false);
  assert.equal((await rpc(admin, "quote_record", { p_token: q.token })).data.signature.name, "Ana Ruiz");
});

test("a proposal goes with its quote, and only good slides are kept", async () => {
  const q = await quote({ proposal: [slide(), slide({ id: "two", layout: "numbers", items: [{ title: "More calls", text: "", value: "3x", image: "" }] })] });
  assert.ok((await send(q)).ok);
  const seen = (await rpc(null, "quote_open", { p_token: q.token })).data;
  assert.deepEqual(seen.proposal.map((s) => s.layout), ["text", "numbers"]);
  assert.match(seen.sent_on, /^\d{4}-\d\d-\d\d$/);
  const no = async (proposal) => assert.equal((await api(ana, "POST", "quotes", { workspace_id: ws, company_id: c.id, proposal })).ok, false, JSON.stringify(proposal).slice(0, 90));
  for (const bad of [[slide(), slide()], [slide({ layout: "video" })], [slide({ heading: "x".repeat(201) })], [slide({ image: "https://example.test/a.png" })], [slide({ items: [{ title: 4 }] })], [slide({ items: "x" })], [{}], ["x"], {}, Array.from({ length: 31 }, (_, i) => slide({ id: `s${i}` }))]) await no(bad);
});

test("templates: one default each, admins only, and never another agency's", async () => {
  const [one, two] = [await add("proposals", { name: "One", slides: [slide()], is_default: true }), await add("proposals", { name: "Two", is_default: true })];
  assert.deepEqual((await get("proposals?select=id&is_default=eq.true")).map((p) => p.id), [two]);
  await api(ana, "PATCH", `proposals?id=eq.${one}`, { is_default: true });
  assert.deepEqual((await get("proposals?select=id&is_default=eq.true")).map((p) => p.id), [one]);
  const contract = await add("contracts", { name: "Ours", body: "x" });
  const image = await add("files", { kind: "image", name: "a.png", data: PNG });
  for (const t of ["proposals", "contracts", "files"]) {
    assert.deepEqual((await api(ben, "GET", `${t}?select=id`)).data, [], t);
    assert.notDeepEqual((await api(null, "GET", `${t}?select=id`)).data?.length, 1, t);
    assert.equal((await api(ben, "POST", t, { workspace_id: ws, name: "x", kind: "image", data: PNG })).ok, false, t);
  }
  const theirs = (await api(ben, "GET", "workspaces?select=id")).data[0].id;
  assert.equal((await api(ben, "POST", "contracts", { workspace_id: theirs, name: "x", file_id: image })).ok, false, "another agency's file");
  const cy = await person("cyk");
  await rpc(cy, "invite_accept", { p_token: (await rpc(ana, "invite_create", { p_ws: ws, p_email: cy.email, p_role: "member" })).data });
  assert.equal((await api(cy, "POST", "files", { workspace_id: ws, kind: "image", name: "a.png", data: PNG })).ok, true);
  assert.equal((await api(cy, "POST", "files", { workspace_id: ws, kind: "pdf", name: "a.pdf", data: PDF })).ok, false);
  assert.deepEqual((await api(cy, "PATCH", `contracts?id=eq.${contract}`, { body: "y" })).data, []);
  assert.deepEqual((await api(cy, "DELETE", `proposals?id=eq.${one}`)).data, []);
});

test("a file is what it says it is, and never changes", async () => {
  const no = async (row) => assert.equal((await api(ana, "POST", "files", { workspace_id: ws, name: "a", ...row })).ok, false);
  await no({ kind: "image", data: Buffer.from("<svg onload=alert(1)>").toString("base64") });
  await no({ kind: "pdf", data: PNG });
  await no({ kind: "image", data: `${PNG}!` });
  await no({ kind: "html", data: PNG });
  const id = await add("files", { kind: "image", name: "a.png", data: PNG });
  assert.equal((await api(ana, "PATCH", `files?id=eq.${id}`, { data: PNG })).ok, false);
  assert.equal((await api(ana, "DELETE", `files?id=eq.${id}`)).ok, false);
  assert.equal((await rpc(null, "image_open", { p_id: id })).ok, false, "pictures come through the app");
});
