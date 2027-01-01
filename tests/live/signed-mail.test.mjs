// The emails and PDFs of a second signer and of contracts without a quote, against the real server and the stand-in for
// Claritia. Needs the app, npm run stripe and npm run mail. Run with: npm run test:mail
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { test } from "node:test";
import { admin, ana, api, APP, client, connect, mailJob, mails, MONTH, person, rpc, today, ws } from "./kit.mjs";

await connect();
const MARK = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";
const ok = async (promise) => { const r = await promise; assert.ok(r.ok, JSON.stringify(r.data)); return r.data; };
const noon = (days) => `${new Date(Date.parse(`${today()}T00:00:00Z`) + days * 864e5).toISOString().slice(0, 10)}T17:00:00.000Z`;
let n = 0;
/** A client with two people who can sign. */
async function pair() {
  const c = await client();
  const mail = `bo${++n}-${Date.now()}@example.test`;
  const bo = (await ok(rpc(ana, "record_new", { p_ws: ws, p_type: "person", p_values: { name: "Bo Chen", email: mail, company_id: c.id } }))).id;
  const first = (await api(admin, "GET", `contacts?id=eq.${c.who}&select=email`)).data[0].email;
  return { c, bo, first, second: mail };
}
const team = async (subject) => (await mails(ana.email, null)).filter((m) => m.subject.includes(subject));
const pdf = (m, name) => { const a = m.attachments?.find((x) => x.filename === name); assert.ok(a, `${m.subject}: no ${name}`); assert.match(Buffer.from(a.content, "base64").subarray(0, 5).toString(), /%PDF-/); };
const doc = async (p, more = {}) => {
  const a = (await ok(api(ana, "POST", "agreements?select=*", { workspace_id: ws, company_id: p.c.id, contact_id: p.c.who, name: "Confidentiality", body: "## Purpose\n{{client}} and {{agency}} agree.", ...more })))[0];
  await ok(rpc(ana, "agreement_send", { p_id: a.id }));
  return a;
};
const agree = async (a, second = false) => {
  const token = second ? a.token2 : a.token;
  const key = (await rpc(null, "agreement_open", { p_token: token })).data.key;
  await ok(rpc(null, "agreement_sign", { p_token: token, p_version: 1, p_name: second ? "Bo Chen" : "Ana Ruiz", p_key: key, p_mark: MARK }));
};

test("a quote's second signer is asked after the first, and both hear when it's done", async () => {
  const p = await pair();
  const q = (await ok(api(ana, "POST", "quotes?select=id,token,token2", { workspace_id: ws, company_id: p.c.id, contact_id: p.c.who, second_id: p.bo, title: "SEO retainer", lines: MONTH })))[0];
  await ok(rpc(ana, "quote_send", { p_id: q.id }));
  await mails(p.first, 1);
  await mails(p.second, 0);
  await ok(rpc(null, "quote_sign", { p_token: q.token, p_version: 1, p_name: "Ana Ruiz", p_picked: [] }));
  const [ask] = await mails(p.second, 1);
  assert.equal(ask.subject, "Second signature required: SEO retainer");
  assert.ok(ask.text.includes(`${APP}/q/${q.token2}`) && !ask.text.includes(q.token) && ask.text.includes("Ana Ruiz signed the quote"));
  // Three days later the reminder goes to them, not to the one who signed.
  await mailJob(noon(4));
  assert.match((await mails(p.second, 2))[1].subject, /^Reminder: second signature/);
  await mails(p.first, 1);
  const { key } = (await rpc(null, "contract_preview", { p_token: q.token2, p_picked: [] })).data;
  await ok(rpc(null, "quote_sign", { p_token: q.token2, p_version: 1, p_name: "Bo Chen", p_picked: [], p_key: key }));
  const copy = (await mails(p.second, 3))[2];
  assert.equal(copy.subject, "Signed copy: SEO retainer");
  pdf(copy, `signed-quote-${(await rpc(null, "quote_open", { p_token: q.token })).data.number}.pdf`);
  const ready = (await mails(p.first, 2))[1];
  assert.equal(ready.subject, "Signatures complete: SEO retainer");
  assert.ok(ready.text.includes(`Complete payment: ${APP}/q/${q.token}`) && ready.text.includes("Second signature: Bo Chen"));
});

test("a contract without a quote: asked, reminded, and a signed copy for everyone", async () => {
  const p = await pair();
  const a = await doc(p, { second_id: p.bo });
  const [ask] = await mails(p.first, 1);
  assert.equal(ask.subject, "Contract from Agency A: Confidentiality");
  assert.ok(ask.text.includes(`${APP}/s/${a.token}`));
  assert.equal(ask.reply_to, ana.email);
  await mailJob(noon(4));
  assert.equal((await mails(p.first, 2))[1].subject, "Reminder: contract from Agency A");
  await mailJob(noon(4));
  await mails(p.first, 2);
  await agree(a);
  assert.match((await mails(p.second, 1))[0].text, new RegExp(`/s/${a.token2}`));
  await agree(a, true);
  for (const [to, count] of [[p.first, 3], [p.second, 2]]) {
    const last = (await mails(to, count)).at(-1);
    assert.equal(last.subject, "Signed copy: Confidentiality");
    pdf(last, "signed-contract.pdf");
  }
  const [mine] = await team("Contract signed by");
  assert.ok(mine.text.includes(`${APP}/contracts/sign/${a.id}`));
  pdf(mine, "signed-contract.pdf");
});

test("a declined one tells the team who said no and why", async () => {
  const p = await pair();
  const a = await doc(p);
  await ok(rpc(null, "agreement_decline", { p_token: a.token, p_version: 1, p_reason: "Wrong company" }));
  const name = (await api(admin, "GET", `companies?id=eq.${p.c.id}&select=name`)).data[0].name;
  const [m] = await team(`Contract declined by ${name}`);
  assert.match(m.text, /Declined by: Ana Ruiz\nDecline reason: Wrong company/);
  // Too late to be asked.
  await mails(p.first, 0);
});

test("reminders by hand go to whoever hasn't signed, once an hour", async () => {
  const p = await pair();
  const a = await doc(p, { second_id: p.bo });
  assert.match((await rpc(ana, "agreement_remind", { p_id: a.id })).data.message, /within the last hour/);
  await agree(a);
  await ok(api(admin, "PATCH", `emails?agreement_id=eq.${a.id}`, { created_at: new Date(Date.now() - 2 * 3600e3).toISOString() }));
  assert.equal((await ok(rpc(ana, "agreement_remind", { p_id: a.id }))), p.second);
});

test("the PDF opens with either link, and only while there's something to read", async () => {
  const p = await pair();
  const stranger = await person("eve");
  const a = await doc(p, { second_id: p.bo });
  const file = (t) => fetch(`${APP}/s/${t}/pdf`);
  assert.equal((await file(a.token)).status, 200);
  assert.equal((await file(a.token2)).status, 404);
  await agree(a);
  assert.equal((await file(a.token2)).status, 200);
  await agree(a, true);
  const res = await file(a.token2);
  assert.equal(res.headers.get("content-type"), "application/pdf");
  const { PDFDocument } = await import("pdf-lib");
  assert.ok((await PDFDocument.load(await res.arrayBuffer())).getPageCount() >= 2, "the contract and its signing record");
  assert.equal((await file("nope")).status, 404);
  assert.deepEqual((await api(stranger, "GET", "agreements?select=id")).data, []);
});

const textOf = async (bytes) => { const { extractText, getDocumentProxy } = await import("unpdf"); return (await extractText(await getDocumentProxy(new Uint8Array(bytes)), { mergePages: true })).text.replace(/\s+/g, " "); };
const sha = (b) => createHash("sha256").update(b).digest("hex");

test("the signed copy is one file, the same in the email and at every download, whatever is renamed later", async () => {
  const p = await pair();
  await ok(api(ana, "PATCH", `workspaces?id=eq.${ws}`, { signer: { name: "Olga Owner", title: "CEO", mark: MARK } }));
  const a = await doc(p);
  await mails(p.first, 1);
  await agree(a);
  const copy = (await mails(p.first, 2)).at(-1);
  const sent = Buffer.from(copy.attachments[0].content, "base64");
  assert.ok(copy.text.includes(`Fingerprint of the signed copy (SHA-256): ${sha(sent)}`));
  await ok(api(ana, "PATCH", `workspaces?id=eq.${ws}`, { name: "Totally New Name", signer: null }));
  await ok(api(ana, "PATCH", `companies?id=eq.${p.c.id}`, { name: "Renamed" }));
  const now = Buffer.from(await (await fetch(`${APP}/s/${a.token}/pdf`)).arrayBuffer());
  await ok(api(ana, "PATCH", `workspaces?id=eq.${ws}`, { name: "Agency A" }));
  assert.equal(sha(now), sha(sent));
  const text = await textOf(now);
  assert.doesNotMatch(text, /Totally New Name|Renamed/);
  // The record has both sides, where the link went, and what was signed.
  for (const words of ["Agency signature", "Olga Owner", `Link emailed to ${p.first}`, "Contract text fingerprint (SHA-256)", "Fingerprint of what was shown (SHA-256)"]) assert.ok(text.includes(words), words);
});

test("signed and not paid after half an hour: the signer's copy and a note for the teammate", async () => {
  const p = await pair();
  const q = (await ok(api(ana, "POST", "quotes?select=id,token,number", { workspace_id: ws, company_id: p.c.id, contact_id: p.c.who, title: "SEO retainer", lines: MONTH })))[0];
  await ok(rpc(ana, "quote_send", { p_id: q.id }));
  await mails(p.first, 1);
  await ok(rpc(null, "quote_sign", { p_token: q.token, p_version: 1, p_name: "Ana Ruiz", p_picked: [] }));
  await mails(p.first, 1);
  await ok(api(admin, "PATCH", `emails?quote_id=eq.${q.id}&state=eq.waiting`, { due_at: new Date(Date.now() - 1000).toISOString() }));
  const copy = (await mails(p.first, 2))[1];
  assert.equal(copy.subject, "Signed copy: SEO retainer");
  pdf(copy, `signed-quote-${q.number}.pdf`);
  assert.equal((await team(`Quote ${q.number} signed by`)).length, 1);
});
