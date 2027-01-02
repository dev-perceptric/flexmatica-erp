// Forms against the real database and server: what a submission becomes, spam, limits, files, a client's private form, the
// one that goes out after a first payment, and what strangers and other agencies can't see. Needs the app running.
// Run with: npm run test:forms
import assert from "node:assert/strict";
import { test } from "node:test";
import { LEAD, QUESTIONNAIRE } from "../../src/lib/forms/templates.ts";
import { admin, ana, api, APP, ben, client, connect, get, line, mails, paid, pay, person, rpc, signed, ws } from "./kit.mjs";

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
    q("Target locations", "left over from Local"), q("Main competitors", "rival.test"), q("Website", "boats.test"), q("Previous marketing work", opt(questions, "Previous marketing work", "Agency")), q("Past reports", [pdf.data.id]),
  ]);
  const wrong = await submit(sent.token, { ...answers, [id(questions, "Past reports")]: [crypto.randomUUID()] });
  assert.equal(wrong.data.errors[id(questions, "Past reports")], "File expired. Please upload it again");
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

/** A published lead form of its own, so what a test sets on it stays there. */
const own = async (name, draft = lead, more = {}) => {
  const [f] = (await api(ana, "POST", "forms?select=id,key,rev", { workspace_id: ws, key: `${name}-${run}`, name, kind: "lead", draft, ...more })).data;
  assert.ok((await rpc(ana, "form_publish", { p_id: f.id })).ok);
  return f;
};
const withFile = () => { const f = structuredClone(lead); f.steps[0].fields.push({ id: "brief", type: "file", label: "Brief", required: false }); return f; };

test("two leads with a page on the same site are two clients, each with a deal", async () => {
  const site = (n, website, more = {}) => submit(L.key, fill(n, { [id(lead, "Website")]: website, ...more }));
  await site("rosa", "https://www.facebook.com/rosabakery");
  await site("tom", "facebook.com/tomplumbing");
  await site("una", "https://m.facebook.com/una?ref=1");
  const all = (await Promise.all(["rosa", "tom", "una"].map(from))).map(([s]) => s);
  assert.equal(new Set(all.map((s) => s.company_id)).size, 3);
  assert.ok(all.every((s) => s.deal_id));
  assert.deepEqual((await one(`companies?id=in.(${all.map((s) => s.company_id)})&select=domain,name&order=name`)).map((c) => [c.name, c.domain]), [["Harbor rosa", `rosa-${run}.test`], ["Harbor tom", `tom-${run}.test`], ["Harbor una", `una-${run}.test`]]);
  // Nothing of their own: no website is kept. A shop with its own name in front is theirs.
  await site("ivy", "https://www.instagram.com/ivy", { [id(lead, "Work email")]: `ivy-${run}@cox.net` });
  await site("kit", `https://kit-${run}.etsy.com/shop`, { [id(lead, "Work email")]: `kit-${run}@gmail.com` });
  const domain = async (email) => (await one(`contacts?email=eq.${email}&select=companies(domain)`))[0].companies.domain;
  assert.equal(await domain(`ivy-${run}@cox.net`), null);
  assert.equal(await domain(`kit-${run}@gmail.com`), `kit-${run}.etsy.com`);
});

test("an older copy can't be saved over someone's change, or published", async () => {
  const f = await own("rev");
  const save = (title, rev) => api(ana, "PATCH", `forms?id=eq.${f.id}&rev=eq.${rev}&select=rev`, { draft: { ...lead, title } });
  const [{ rev }] = (await save("Anna's", f.rev)).data;
  assert.equal(rev, f.rev + 1);
  assert.deepEqual((await save("Ben's", f.rev)).data, []);
  const r = await rpc(ana, "form_publish", { p_id: f.id, p_rev: f.rev });
  assert.match(r.data.message, /Someone else changed/);
  assert.ok((await rpc(ana, "form_publish", { p_id: f.id, p_rev: rev })).ok);
  const [now] = await get(`forms?id=eq.${f.id}&select=rev,live`);
  assert.deepEqual([now.rev, now.live.title], [rev, "Anna's"], "publishing and its settings don't count as a change of the draft");
  // The version before saves without a number, and that still counts.
  await set(f.id, { draft: { ...lead, title: "Older app" } });
  assert.equal((await get(`forms?id=eq.${f.id}&select=rev`))[0].rev, rev + 1);
});

test("a first paid invoice sends the questionnaire too, once", async () => {
  await connect();
  const bill = async (c) => {
    const [s] = (await api(ana, "POST", "sales?select=id", { workspace_id: ws, company_id: c.id, contact_id: c.who, lines: [line({ name: "Website", price: 120000, every: "once" })] })).data;
    for (const [fn, more] of [["sale_send", {}], ["sale_record", { p_what: "check" }]]) { const r = await rpc(ana, fn, { p_id: s.id, ...more }); assert.ok(r.ok, JSON.stringify(r.data)); }
  };
  const asked = (c) => one(`form_requests?company_id=eq.${c.id}&form_id=eq.${Q.id}&select=contact_id,emailed`);
  const c = await client();
  await bill(c);
  assert.deepEqual(await asked(c), [{ contact_id: c.who, emailed: true }]);
  await bill(c);
  assert.equal((await asked(c)).length, 1);
  // Not the first payment, or switched off: nothing goes out.
  const [d, e] = [await client(), await client()];
  await set(Q.id, { auto_send: false });
  await bill(d);
  await set(Q.id, { auto_send: true });
  await bill(d);
  assert.deepEqual(await asked(d), []);
  // A client moved in from another tool has been working with them for a while.
  const [q] = (await api(ana, "POST", "quotes?select=id", { workspace_id: ws, company_id: e.id, contact_id: e.who, title: "Moved" })).data;
  assert.ok((await api(admin, "POST", "moves", { quote_id: q.id, workspace_id: ws, company_id: e.id, batch: crypto.randomUUID() })).ok);
  await bill(e);
  assert.deepEqual(await asked(e), []);
});

test("files nobody sent have their own room, and leave the team's alone", async () => {
  const f = await own("room", withFile());
  const put = (ip) => rpc(admin, "form_upload", { p_form: f.id, p_token: null, p_name: "a.pdf", p_type: "", p_data: "A".repeat(13_333_332), p_ip: ip });
  const ip = nextIp();
  for (let i = 0; i < 5; i++) { const r = await put(ip); assert.ok(r.ok, JSON.stringify(r.data)); }
  assert.match((await put(ip)).data.message, /Too many files are waiting/);
  const more = await Promise.all([nextIp(), nextIp()].flatMap((x) => [x, x, x]).map(put));
  assert.equal(more.filter((r) => r.ok).length, 5, "100 MB for the agency");
  const [task] = (await api(ana, "POST", "tasks?select=id", { workspace_id: ws, title: "Still works" })).data;
  const file = await api(ana, "POST", "task_files?select=id", { workspace_id: ws, task_id: task.id, name: "a.txt", data: "QUJD" });
  assert.ok(file.ok, JSON.stringify(file.data));
  // What was really sent counts, and makes room for others waiting.
  const mine = (await one(`form_files?form_id=eq.${f.id}&submission_id=is.null&select=id&limit=1`))[0].id;
  assert.deepEqual((await submit(f.key, fill("filer", { brief: [mine] }))).data, { done: true });
  assert.ok((await put(nextIp())).ok);
  await api(admin, "DELETE", `form_files?form_id=eq.${f.id}&submission_id=is.null`);
});

test("a submission whose answer got lost is done, not expired, when it's sent again", async () => {
  const f = await own("again", withFile());
  const up = await upload(f.key, "brief.pdf", Buffer.from("x"));
  const once = crypto.randomUUID();
  const answers = fill("again", { brief: [up.data.id] });
  assert.deepEqual((await submit(f.key, answers, { once })).data, { done: true });
  assert.deepEqual((await submit(f.key, answers, { once })).data, { done: true });
  await set(f.id, { paused: true });
  assert.deepEqual((await submit(f.key, answers, { once })).data, { done: true }, "also when it closed meanwhile");
  assert.equal((await submit(f.key, answers)).ok, false);
  assert.equal((await from("again")).length, 1);
  const c = await client();
  const t = (await rpc(ana, "form_send", { p_form: Q.id, p_company: c.id })).data.token;
  const q = (label, v) => [id(questions, label), v];
  const said = Object.fromEntries([q("Goals for the next six months", [opt(questions, "Goals for the next six months", "More leads")]), q("Priority products or services", "Boats"), q("Service area", opt(questions, "Service area", "National")), q("Main competitors", "rival.test"), q("Website", "boats.test"), q("Previous marketing work", opt(questions, "Previous marketing work", "Agency"))]);
  assert.deepEqual((await submit(t, said, { once: once.replace(/^./, (x) => (x === "a" ? "b" : "a")) })).data, { done: true });
  assert.deepEqual((await submit(t, said, { once: once.replace(/^./, (x) => (x === "a" ? "b" : "a")) })).data, { done: true });
  assert.equal((await submit(t, said)).data.error, "This form was already submitted");
});

test("three places are three, however many press at once", async () => {
  const f = await own("full");
  await set(f.id, { most: 3 });
  const all = await Promise.all(Array.from({ length: 15 }, (_, i) => submit(f.key, fill(`full${i}`))));
  assert.equal(all.filter((r) => r.ok).length, 3);
  assert.ok(all.filter((r) => !r.ok).every((r) => r.data.error === "This form is closed"));
});

test("not spam after all: the emails go out, except to whoever pressed it", async () => {
  const f = await own("rescue");
  await set(f.id, { thanks: true });
  const sent = async (s) => (await one(`emails?once=in.(team-form:${s.id},form-thanks:${s.id})&select=kind,to_email&order=kind`)).map((e) => e.kind);
  await submit(f.key, fill("spam1"), { trap: "1" });
  const [a] = await from("spam1");
  assert.deepEqual(await sent(a), []);
  assert.ok((await rpc(ana, "form_unspam", { p_id: a.id })).ok);
  assert.deepEqual(await sent(a), ["form_thanks"], "the form's owner pressed it");
  const mate = await person("mate");
  await rpc(mate, "invite_accept", { p_token: (await rpc(ana, "invite_create", { p_ws: ws, p_email: mate.email })).data });
  await submit(f.key, fill("spam2"), { trap: "1" });
  const [b] = await from("spam2");
  assert.ok((await rpc(mate, "form_unspam", { p_id: b.id })).ok);
  assert.deepEqual(await sent(b), ["form_thanks", "team_form"]);
});

test("answers from two devices come together, question by question", async () => {
  const c = await client();
  const { token } = (await rpc(ana, "form_send", { p_form: Q.id, p_company: c.id })).data;
  const [goal, rivals, site] = ["Priority products or services", "Main competitors", "Website"].map((l) => id(questions, l));
  await ask(token, "keep", { changed: { [goal]: "Boats", [rivals]: "a.test" } });
  const phone = await ask(token, "keep", { changed: { [site]: "boats.test" } });
  assert.deepEqual(phone.data, { answers: { [goal]: "Boats", [rivals]: "a.test", [site]: "boats.test" }, files: [] });
  const laptop = await ask(token, "keep", { changed: { [rivals]: null, stranger: "x" } });
  assert.deepEqual(laptop.data.answers, { [goal]: "Boats", [site]: "boats.test" }, "emptied here stays empty there");
  assert.deepEqual((await ask(token, "keep", { changed: {} })).data.answers, laptop.data.answers);
  await ask(token, "keep", { answers: { [goal]: "From a page opened before" } });
  assert.deepEqual((await one(`form_requests?token=eq.${token}`))[0].answers, { [goal]: "From a page opened before" });
});

test("views add up past a thousand days", async () => {
  const f = await own("views");
  const days = Array.from({ length: 400 }, (_, i) => new Date(Date.UTC(2024, 0, 1 + i)).toISOString().slice(0, 10));
  assert.ok((await api(admin, "POST", "form_counts", days.flatMap((day) => ["view", "a", "b"].map((step) => ({ form_id: f.id, day, step, n: 10 }))))).ok);
  const seen = (await rpc(ana, "form_views", { p_ws: ws, p_form: f.id })).data;
  assert.deepEqual(Object.fromEntries(seen.map((x) => [x.step, x.n])), { view: 4000, a: 4000, b: 4000 });
  assert.equal((await rpc(ana, "form_views", { p_ws: ws })).data.find((x) => x.form_id === f.id).n, 4000);
  assert.deepEqual((await rpc(ben, "form_views", { p_ws: ws, p_form: f.id })).data, []);
  assert.equal((await rpc(null, "form_views", { p_ws: ws })).ok, false);
});

test("the calendar at the end is there while its link is on, and the form names itself when asked", async () => {
  await rpc(ana, "meetings_setup", { p_ws: ws });
  const [t] = await get(`meeting_types?select=id,slug&owner_id=eq.${ana.id}`);
  const f = await own("talk", { ...lead, after: { kind: "meeting", title: "Thank you", text: "Choose a time below", url: "", meeting: t.id } });
  const meeting = async () => (await rpc(admin, "form_open", { p_key: f.key })).data.meeting;
  assert.equal(await meeting(), t.slug);
  // What Meetings asks before it turns a link off.
  assert.deepEqual(await get(`forms?select=name&live->after->>kind=eq.meeting&live->after->>meeting=in.(${t.id})`), [{ name: "talk" }]);
  await api(ana, "PATCH", `meeting_types?id=eq.${t.id}`, { active: false });
  assert.equal(await meeting(), null);
  await api(ana, "PATCH", `meeting_types?id=eq.${t.id}`, { active: true });
});

test("the owner hears once a day that submissions are held as spam, and only of new ones", async () => {
  const f = await own("held");
  const day = (n) => `${new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10)}T17:00:00Z`;
  const tick = async (now) => assert.ok((await rpc(admin, "mail_tick", { p_now: now })).ok);
  const told = () => one(`emails?workspace_id=eq.${ws}&kind=eq.team_spam&select=id,to_email,data&order=created_at`);
  // A test before this one moves the clock ahead. In the evening, New York time, that already told the owner about earlier ones.
  assert.ok((await api(admin, "DELETE", `emails?workspace_id=eq.${ws}&kind=eq.team_spam`)).ok);
  await submit(f.key, fill("held1"), { trap: "1" });
  await tick(day(1));
  await tick(day(1).replace("17:", "18:"));
  // The app's own clock can have said something about earlier ones.
  const all = await told(), held = all.filter((e) => e.data.forms.includes("held"));
  assert.deepEqual(held.map((e) => e.to_email), [ana.email], JSON.stringify(all));
  await tick(day(2));
  assert.equal((await told()).length, all.length, "nothing new, nothing said");
});

test("the owner hears once that storage is over 80 percent full", async () => {
  const told = () => one(`emails?workspace_id=eq.${ws}&kind=eq.team_storage&select=to_email`);
  const tick = async (h) => assert.ok((await rpc(admin, "mail_tick", { p_now: `${new Date().toISOString().slice(0, 10)}T${h}:00:30Z` })).ok);
  await tick("15");
  assert.deepEqual(await told(), []);
  const project = (await rpc(ana, "project_create", { p_ws: ws, p_name: "Full" })).data;
  const r = (await api(admin, "POST", "requests?select=id", { workspace_id: ws, project_id: project, title: "Files", body: "", once: `full:${run}`, source: "email" })).data;
  assert.ok(r[0]?.id, JSON.stringify(r));
  const big = Buffer.alloc(9_000_000, 1).toString("base64");
  for (let i = 0; i < 27; i++) { const x = await api(admin, "POST", "request_files?select=id", { workspace_id: ws, project_id: project, request_id: r[0].id, name: `${i}.pdf`, data: big }); assert.ok(x.ok, JSON.stringify(x.data).slice(0, 300)); }
  await tick("16");
  await tick("17");
  assert.deepEqual(await told(), [{ to_email: ana.email }]);
});
