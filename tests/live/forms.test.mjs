// Forms against the real database and server: what a submission becomes, spam, limits, files, a client's private form, the
// one that goes out after a first payment, and what strangers and other agencies can't see. Needs the app running.
// Run with: npm run test:forms
import assert from "node:assert/strict";
import { test } from "node:test";
import { LEAD, QUESTIONNAIRE } from "../../src/lib/forms/templates.ts";
import { admin, ana, api, APP, ben, client, connect, get, mails, paid, pay, rpc, signed, ws } from "./kit.mjs";

const net = `2001:db8:${Math.floor(Math.random() * 65536).toString(16)}:${Math.floor(Math.random() * 65536).toString(16)}::`;
let hop = 0;
const nextIp = () => `${net}${(++hop).toString(16)}`;
const run = Date.now().toString(36);
const ask = async (door, what, body, ip = nextIp()) => {
  const r = await fetch(`${APP}/api/forms/${door}/${what}`, { method: "POST", headers: { "Content-Type": "application/json", "X-Forwarded-For": ip }, body: JSON.stringify(body) });
  return { ok: r.ok, status: r.status, data: await r.json() };
};
const upload = async (door, name, bytes, ip = nextIp()) => {
  const body = new FormData();
  body.append("file", new File([bytes], name));
  const r = await fetch(`${APP}/api/forms/${door}/file`, { method: "POST", headers: { "X-Forwarded-For": ip }, body });
  return { ok: r.ok, data: await r.json() };
};
const one = async (path) => (await api(admin, "GET", path)).data;
const set = async (id, part) => { const r = await api(ana, "PATCH", `forms?id=eq.${id}&select=id`, part); assert.ok(r.ok && r.data.length, JSON.stringify(r.data)); };

const [lead, questions] = [LEAD.form(), QUESTIONNAIRE.form()];
const setup = [{ key: `agency-a-lead-${run}`, name: "Lead form", kind: "lead", draft: lead }, { key: `agency-a-q-${run}`, name: "Client questionnaire", kind: "client", draft: questions }];
assert.equal((await rpc(ana, "forms_setup", { p_ws: ws, p_forms: setup })).data, true);
const [L, Q] = await get("forms?select=*&order=kind.desc");
const id = (form, label) => form.steps.flatMap((s) => s.fields).find((f) => f.label === label).id;
const opt = (form, label, o) => form.steps.flatMap((s) => s.fields).find((f) => f.label === label).options.find((x) => x.label === o).id;
const fill = (n, more = {}) => ({
  [id(lead, "Full name")]: `Maya ${n}`, [id(lead, "Work email")]: `maya@${n}-${run}.test`, [id(lead, "Company")]: `Harbor ${n}`, [id(lead, "Website")]: `https://www.${n}-${run}.test/home`,
  [id(lead, "Services of interest")]: [opt(lead, "Services of interest", "SEO")], [id(lead, "Monthly budget")]: opt(lead, "Monthly budget", "Over $10,000"), ...more,
});
const submit = (door, answers, more = {}, ip) => ask(door, "submit", { once: crypto.randomUUID(), answers, version: 1, took: 9000, trap: "", source: {}, ...more }, ip);
const from = async (n) => (await one(`form_submissions?email=eq.maya@${n}-${run}.test&select=*`));

test("the starters are made once, live, and only for a member", async () => {
  assert.deepEqual([L.kind, L.version, L.changed, Q.auto_send, L.auto_send], ["lead", 1, false, true, false]);
  assert.equal((await rpc(ana, "forms_setup", { p_ws: ws, p_forms: setup })).data, false);
  assert.equal((await get("forms?select=id")).length, 2);
  assert.equal((await rpc(ben, "forms_setup", { p_ws: ws, p_forms: setup })).ok, false);
});

test("a lead becomes a client, a person and a deal, with where they came from", async () => {
  const r = await submit(L.key, fill("one"), { source: { page: "https://bright.test/contact?email=secret", referrer: "https://www.google.com/", utm_source: "ads", way: "website" } });
  assert.deepEqual(r.data, { done: true });
  const [s] = await from("one");
  const [c] = await one(`companies?id=eq.${s.company_id}&select=*,contacts(name,email),deals(name,stage,fields,owner_id)`);
  assert.deepEqual([c.name, c.domain, c.status, c.owner_id], ["Harbor one", `one-${run}.test`, "lead", ana.id]);
  assert.deepEqual(c.contacts, [{ name: "Maya one", email: `maya@one-${run}.test` }]);
  assert.equal(c.deals.length, 1);
  assert.equal(c.deals[0].fields.source, "Website");
  assert.equal(s.deal_id !== null, true);
  assert.deepEqual(s.source, { page: "https://bright.test/contact", referrer: "https://www.google.com/", way: "website", utm_source: "ads" });
  assert.deepEqual(s.answers.map((a) => a.label), ["Full name", "Work email", "Company", "Website", "Services of interest", "Monthly budget"]);
});

test("the same person again is the same client, keeps their name, and gets no second open deal", async () => {
  await submit(L.key, fill("two"));
  await submit(L.key, fill("two", { [id(lead, "Full name")]: "Someone Else", [id(lead, "Phone number")]: "+1 555 010 0200" }));
  const s = await from("two");
  assert.equal(s.length, 2);
  assert.equal(new Set(s.map((x) => x.company_id)).size, 1);
  const [c] = await one(`companies?id=eq.${s[0].company_id}&select=contacts(name,phone),deals(id)`);
  assert.deepEqual(c, { contacts: [{ name: "Maya two", phone: "+1 555 010 0200" }], deals: [c.deals[0]] });
});

test("a lead whose website is only facebook.com isn't the last one who said so", async () => {
  await submit(L.key, fill("fb1", { [id(lead, "Website")]: "https://www.facebook.com/fb1" }));
  await submit(L.key, fill("fb2", { [id(lead, "Website")]: "https://www.facebook.com/fb2" }));
  const [[a], [b]] = [await from("fb1"), await from("fb2")];
  assert.ok(a.company_id && b.company_id && a.company_id !== b.company_id);
});

test("sent twice after a lost answer is one submission, and ten at once make one client", async () => {
  const once = crypto.randomUUID();
  const same = await Promise.all([1, 2, 3].map(() => submit(L.key, fill("three"), { once })));
  assert.ok(same.every((r) => r.ok), JSON.stringify(same));
  assert.equal((await from("three")).length, 1);
  await Promise.all(Array.from({ length: 10 }, () => submit(L.key, fill("four"))));
  assert.equal(new Set((await from("four")).map((s) => s.company_id)).size, 1);
});

test("answers are checked on the server, in the form's own words", async () => {
  const r = await submit(L.key, fill("five", { [id(lead, "Work email")]: "nope", [id(lead, "Monthly budget")]: "made-up" }));
  assert.deepEqual(r.data.errors, { [id(lead, "Work email")]: "Valid email address required", [id(lead, "Monthly budget")]: "Selection required" });
  assert.equal((await submit(L.key, {}, { version: 0 })).data.error, "This form was updated. Please reload the page");
  assert.equal((await submit("nobody-has-this", {})).data.error, "Form not found");
  assert.equal((await submit(Q.key, {})).data.error, "Form not found", "a client's form has no public address");
});

test("spam is kept apart and makes nothing, until someone says it isn't", async () => {
  assert.deepEqual((await submit(L.key, fill("six"), { trap: "555" })).data, { done: true }, "a program isn't told");
  assert.deepEqual((await submit(L.key, fill("seven"), { took: 300 })).data, { done: true });
  const [six] = await from("six");
  assert.deepEqual([six.spam, six.company_id], ["hidden", null]);
  assert.equal((await from("seven"))[0].spam, "fast");
  assert.equal((await one(`contacts?email=eq.maya@six-${run}.test&select=id`)).length, 0);
  assert.equal((await rpc(ben, "form_unspam", { p_id: six.id })).ok, false);
  assert.ok((await rpc(ana, "form_unspam", { p_id: six.id })).ok);
  const [now] = await from("six");
  assert.ok(!now.spam && now.company_id && now.deal_id);
});

test("closed, paused, not open yet and full forms take nothing", async () => {
  const shut = async (part, back) => { await set(L.id, part); const r = await submit(L.key, fill("eight")); await set(L.id, back); assert.equal(r.data.error, "This form is closed", JSON.stringify(part)); };
  await shut({ paused: true }, { paused: false });
  await shut({ closes_on: "2020-01-01" }, { closes_on: null });
  await shut({ opens_on: "2099-01-01" }, { opens_on: null });
  await shut({ most: 1 }, { most: null });
  assert.equal((await from("eight")).length, 0);
  assert.equal((await submit(L.key, fill("eight"))).ok, true);
});

test("one address can send 20 a day", async () => {
  const ip = nextIp();
  for (let i = 0; i < 20; i++) assert.ok((await submit(L.key, fill("nine"), {}, ip)).ok);
  assert.equal((await submit(L.key, fill("nine"), {}, ip)).data.error, "Daily limit reached. Please try again tomorrow");
});

test("visitors see what's published, not what's being edited", async () => {
  const draft = structuredClone(lead);
  draft.title = "Not yet";
  await set(L.id, { draft });
  assert.equal((await get(`forms?id=eq.${L.id}&select=changed`))[0].changed, true);
  const page = await (await fetch(`${APP}/f/${L.key}`)).text();
  assert.ok(page.includes("Project inquiry") && !page.includes("Not yet"));
  assert.equal((await rpc(ben, "form_publish", { p_id: L.id })).ok, false);
  await set(L.id, { draft: lead });
  assert.equal((await api(ana, "PATCH", `forms?id=eq.${L.id}`, { live: draft })).ok, false, "only publishing changes what's live");
});

test("only a lead form's page can sit in another website", async () => {
  const [form, home, mine] = await Promise.all([fetch(`${APP}/f/${L.key}`), fetch(`${APP}/login`), fetch(`${APP}/r/${"a".repeat(64)}`)]);
  assert.equal(form.headers.get("x-frame-options"), null);
  assert.equal(home.headers.get("x-frame-options"), "DENY");
  assert.equal(mine.headers.get("x-frame-options"), "DENY");
  assert.match((await fetch(`${APP}/forms.js`)).headers.get("content-type"), /javascript/);
});

test("nobody outside reads forms, submissions, files or links", async () => {
  for (const who of [null, ben])
    for (const t of ["forms", "form_submissions", "form_requests", "form_files", "form_counts", "form_ips"]) {
      const r = await api(who, "GET", `${t}?select=*`);
      assert.ok(!r.ok || r.data.length === 0, `${t} for ${who ? "another agency" : "a stranger"}`);
    }
  for (const [fn, body] of [["form_open", { p_key: L.key }], ["form_submit", { p_form: L.id, p_token: null, p: {}, p_ip: null }], ["form_keep", { p_token: "x", p_answers: {} }], ["form_mail", { p_request: null, p_submission: null }], ["form_give", { p_form: Q.id, p_company: L.id, p_contact: null, p_by: null }], ["form_record", { p_id: L.id }], ["form_tell", { p_id: L.id }], ["form_tick", {}]])
    for (const who of [null, ana]) assert.equal((await rpc(who, fn, body)).ok, false, fn);
  assert.equal((await api(ana, "POST", "form_submissions", { workspace_id: ws, form_name: "x", kind: "lead", answers: [], once: "x" })).ok, false);
});

test("a client's private form: progress is kept, files come along, and it's answered once", async () => {
  const c = await client();
  assert.equal((await rpc(ben, "form_send", { p_form: Q.id, p_company: c.id })).ok, false);
  const sent = (await rpc(ana, "form_send", { p_form: Q.id, p_company: c.id })).data;
  assert.match(sent.token, /^[0-9a-f]{64}$/);
  assert.equal((await rpc(ana, "form_send", { p_form: Q.id, p_company: c.id })).data.token, sent.token, "the same link again");
  const page = await (await fetch(`${APP}/r/${sent.token}`)).text();
  assert.ok(page.includes("Client questionnaire"));
  assert.equal((await one(`form_requests?token=eq.${sent.token}`))[0].opened_at, null, "a mail program opening it doesn't count");
  await ask(sent.token, "seen", { step: "view" });
  await ask(sent.token, "keep", { answers: { [id(questions, "Priority products or services")]: "Boat rental", stranger: "x" } });
  const [r] = await one(`form_requests?token=eq.${sent.token}`);
  assert.ok(r.opened_at);
  assert.deepEqual(r.answers, { [id(questions, "Priority products or services")]: "Boat rental" });

  const pdf = await upload(sent.token, "report.pdf", Buffer.from("%PDF-1.4 test"));
  assert.ok(pdf.ok, JSON.stringify(pdf.data));
  assert.equal((await upload(sent.token, "run.exe", Buffer.from("MZ"))).data.error, "This file type is not supported");
  assert.equal((await upload(sent.token, "big.pdf", Buffer.alloc(10_000_001))).data.error, "Files can be up to 10 MB");
  const theirs = (await upload(L.key, "a.pdf", Buffer.from("x"))).data.error;
  assert.equal(theirs, "This form takes no files");

  const q = (label, v) => [id(questions, label), v];
  const answers = Object.fromEntries([
    q("Goals for the next six months", [opt(questions, "Goals for the next six months", "More leads"), "other:Hiring"]), q("Priority products or services", "Boat rental"), q("Service area", opt(questions, "Service area", "National")),
    q("Target locations", "left over from Local"), q("Main competitors", "rival.test"), q("Website", "boats.test"), q("Previous SEO work", opt(questions, "Previous SEO work", "Agency")), q("Past SEO reports", [pdf.data.id]),
  ]);
  const wrong = await submit(sent.token, { ...answers, [id(questions, "Past SEO reports")]: [crypto.randomUUID()] });
  assert.equal(wrong.data.errors[id(questions, "Past SEO reports")], "File expired. Please upload it again");
  assert.deepEqual((await submit(sent.token, answers)).data, { done: true });
  const [s] = await one(`form_submissions?request_id=eq.${r.id}&select=*,form_files(id,name)`);
  assert.deepEqual([s.company_id, s.contact_id, s.kind], [c.id, c.who, "client"]);
  assert.ok(!s.answers.some((a) => a.label === "Target locations"), "a hidden question's answer isn't kept");
  assert.deepEqual(s.answers.find((a) => a.type === "file").value, [`${pdf.data.id}:report.pdf`]);
  assert.deepEqual(s.form_files, [{ id: pdf.data.id, name: "report.pdf" }]);
  assert.equal((await submit(sent.token, answers)).data.error, "This form was already submitted");
  assert.equal((await one(`deals?company_id=eq.${c.id}`)).length, 0, "a client's answers make no deal");
});

test("a first payment sends the questionnaire once, with reminders until it's answered", async () => {
  await connect();
  const c = await client();
  const to = (await one(`contacts?id=eq.${c.who}`))[0].email;
  await paid(c);
  const [r] = await one(`form_requests?company_id=eq.${c.id}`);
  assert.equal(r.emailed, true);
  const about = async (now) => (await mails(to, null, now)).map((m) => m.subject).filter((s) => /questionnaire/i.test(s));
  assert.deepEqual(await about(), ["Client questionnaire from Agency A"]);
  assert.equal((await pay(await signed(c, { title: "More" }))).data.state, "paid", "with the card on file");
  assert.equal((await one(`form_requests?company_id=eq.${c.id}`)).length, 1);
  const noon = (days) => { const d = new Date(Date.parse(r.sent_at) + days * 86_400_000); d.setUTCHours(17, 0, 0, 0); return d.toISOString(); };
  assert.equal((await about(noon(2))).length, 1);
  assert.equal((await about(noon(4))).length, 2);
  assert.equal((await about(noon(4))).length, 2, "running it again sends nothing more");
  assert.equal((await about(noon(8))).at(-1) , "Reminder: Client questionnaire from Agency A");
  assert.equal((await about(noon(8))).length, 3);
  assert.equal((await about(noon(30))).length, 3);
});

test("the owner hears about every lead, and the sender only when it's on", async () => {
  const mine = async (n) => (await mails(ana.email, null)).filter((m) => m.subject.includes(`Harbor ${n}`));
  await submit(L.key, fill("ten"));
  const [m] = await mine("ten");
  assert.equal(m.subject, "Lead form: Harbor ten");
  assert.equal((await mails(`maya@ten-${run}.test`, null)).length, 0);
  await set(L.id, { thanks: true });
  await submit(L.key, fill("eleven"));
  await submit(L.key, fill("eleven"));
  assert.deepEqual((await mails(`maya@eleven-${run}.test`, null)).map((x) => x.subject), ["Lead form: answers received"], "one a day to an address");
  await set(L.id, { thanks: false });
});

test("a first stage's required fields never lose a lead's deal: its next step says what to fill", async () => {
  const [stage] = await one(`pipeline_stages?select=id,required,pipelines!inner(workspace_id,object,is_default)&pipelines.workspace_id=eq.${ws}&key=eq.lead`);
  const need = async (required) => { const r = await api(admin, "PATCH", `pipeline_stages?id=eq.${stage.id}&select=id`, { required }); assert.ok(r.ok, JSON.stringify(r.data)); };
  await need(["amount"]);
  await submit(L.key, fill("needy"));
  const [s] = await from("needy");
  const [d] = await one(`deals?id=eq.${s.deal_id}&select=stage,next_step`);
  const c = await client();
  const [q] = (await api(ana, "POST", "quotes?select=id", { workspace_id: ws, company_id: c.id, contact_id: c.who, title: "SEO", lines: [{ id: "a", name: "SEO", description: "", qty: 1, price: 100000, every: "month", optional: false, picked: false }] })).data;
  const sent = await rpc(ana, "quote_send", { p_id: q.id });
  const byHand = await rpc(ana, "record_new", { p_ws: ws, p_type: "deal", p_values: { name: "By hand", stage: "lead" } });
  await need(stage.required ?? []);
  assert.equal(d.stage, "lead");
  assert.match(d.next_step, /^Fill /);
  assert.ok(sent.ok, JSON.stringify(sent.data));
  assert.equal(byHand.ok, false, "a person is still asked");
});

test("deleting a stage or a pipeline moves its deals, whatever the stage they go to requires", async () => {
  const [stage] = await one(`pipeline_stages?select=id,required,pipeline_id,pipelines!inner(workspace_id,object,is_default)&pipelines.workspace_id=eq.${ws}&key=eq.lead`);
  const ok = (r) => (assert.ok(r.ok, JSON.stringify(r.data)), r.data);
  const [own] = ok(await api(admin, "POST", "pipelines?select=id", { workspace_id: ws, object: "deal", name: "Short one" }));
  ok(await api(admin, "POST", "pipeline_stages", [["first", 0], ["next", 1]].map(([key, position]) => ({ pipeline_id: own.id, key, name: key, position }))));
  const [d] = ok(await api(admin, "POST", "deals?select=id", { workspace_id: ws, name: "Moved along", pipeline_id: own.id, stage: "first" }));
  const now = async () => (await one(`deals?id=eq.${d.id}&select=pipeline_id,stage,next_step`))[0];
  ok(await api(admin, "PATCH", `pipeline_stages?pipeline_id=eq.${own.id}&key=eq.next`, { required: ["amount"] }));
  assert.equal((await api(ana, "PATCH", `deals?id=eq.${d.id}`, { stage: "next" })).ok, false, "a person who drags it is still asked");
  ok(await rpc(ana, "pipeline_stage_remove", { p_pipeline: own.id, p_key: "first", p_to: "next" }));
  const moved = await now();
  assert.equal(moved.stage, "next");
  assert.match(moved.next_step, /^Fill /);
  ok(await api(admin, "PATCH", `pipeline_stages?id=eq.${stage.id}`, { required: ["amount"] }));
  const gone = await rpc(ana, "pipeline_remove", { p_pipeline: own.id });
  ok(await api(admin, "PATCH", `pipeline_stages?id=eq.${stage.id}`, { required: stage.required }));
  ok(gone);
  assert.equal((await now()).pipeline_id, stage.pipeline_id);
});

test("deleting a form keeps what came in", async () => {
  const made = (await api(ana, "POST", "forms?select=id,key", { workspace_id: ws, key: `gone-${run}`, name: "Gone", kind: "lead", draft: lead })).data[0];
  assert.equal((await submit(made.key, fill("twelve"))).data.error, "Form not found", "a draft isn't open");
  await rpc(ana, "form_publish", { p_id: made.id });
  assert.ok((await submit(made.key, fill("twelve"))).ok);
  await api(ana, "DELETE", `forms?id=eq.${made.id}`);
  const [s] = await from("twelve");
  assert.deepEqual([s.form_id, s.form_name], [null, "Gone"]);
  assert.equal((await api(ben, "POST", "forms", { workspace_id: ws, key: `ben-${run}`, name: "x", kind: "lead", draft: lead })).ok, false);
});
