// Proposals written from a template, in folders. Needs npm run db:reset, npm run ai and the app.
import assert from "node:assert/strict";
import { test } from "node:test";
import { admin, ana, api, APP, ben, client, get, line, rpc, ws } from "./kit.mjs";

const AI = process.env.AI_API;
assert.ok((await api(admin, "POST", "stripe_accounts", { workspace_id: ws, account_id: `acct_w${Date.now()}`, charges_enabled: true })).ok);
const asked = async () => (await fetch(`${AI}/_test`)).json();
const slide = (id, layout, more = {}) => ({ id, layout, heading: "", text: "", image: "", items: [], ...more });
const TEMPLATE = [
  slide("a", "cover"), slide("b", "text", { heading: "Overview", text: "{{agency}} proposes this plan for {{client}}." }), slide("c", "cards", { heading: "Goals" }),
  slide("d", "numbers", { heading: "Results" }), slide("e", "quote"), slide("f", "team", { heading: "Team" }), slide("g", "services", { heading: "Services" }), slide("h", "pricing", { heading: "Pricing" }),
];
async function draft(more = {}) {
  const c = await client();
  const made = await api(ana, "POST", "quotes?select=id", { workspace_id: ws, company_id: c.id, contact_id: c.who, lines: [line({})], proposal: TEMPLATE, ...more });
  assert.ok(made.ok, JSON.stringify(made.data));
  return { id: made.data[0].id, c };
}
const send = (who, body) => fetch(`${APP}/api/proposals`, { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${who.token}` }, body: JSON.stringify(body) });
/** Runs one to its end. `each` sees every line as it comes. */
async function write(quote, more = {}, each = () => {}) {
  const res = await send(ana, { quote, kind: "build", template: "SEO proposal", guide: "Mention the three locations.", brief: { goals: "Calls for implants" }, ...more });
  if (!res.ok) return { status: res.status, error: (await res.json()).error };
  const news = [];
  let rest = "";
  for await (const chunk of res.body.pipeThrough(new TextDecoderStream())) {
    const lines = (rest + chunk).split("\n");
    rest = lines.pop();
    for (const l of lines) { const n = JSON.parse(l); news.push(n); await each(n); }
  }
  return { news, last: news.at(-1), end: news.find((n) => n.t === "done") };
}
const quoteOf = async (id) => (await get(`quotes?id=eq.${id}&select=title,proposal,status,folder_id`))[0];
const runs = (id) => get(`proposal_runs?quote_id=eq.${id}&order=created_at&select=*`);

test("a template becomes the client's proposal, slide by slide", async () => {
  const { id, c } = await draft();
  await api(ana, "POST", "notes", { workspace_id: ws, company_id: c.id, body: "Three locations share one page." });
  const { news, end } = await write(id);
  assert.ok(news.some((n) => n.t === "read" && n.what === "notes" && n.n === 1));
  assert.ok(news.some((n) => n.t === "thinking"));
  const seen = news.filter((n) => n.t === "slide");
  assert.ok(seen.length > TEMPLATE.length, "slides arrive in pieces");
  assert.deepEqual([...new Set(seen.map((n) => n.i))], TEMPLATE.map((_, i) => i));
  assert.deepEqual(end.slides.map((s) => s.id), TEMPLATE.map((s) => s.id));
  const q = await quoteOf(id);
  assert.deepEqual(q.proposal, end.slides);
  assert.match(q.title, /^SEO retainer for Client/);
  assert.equal(q.status, "draft");
  assert.match(q.proposal[1].text, /Agency A proposes a search program/);
  const [r] = await runs(id);
  assert.deepEqual([r.state, r.template, r.brief.goals, r.missing.length, r.before.length], ["done", "SEO proposal", "Calls for implants", 3, TEMPLATE.length]);
  assert.ok(r.tokens_in > 5000 && r.tokens_out > 1000);
  const req = (await asked()).at(-1);
  const said = req.messages[0].content;
  for (const words of ["Three locations share one page.", "Mention the three locations.", "Calls for implants", "SEO retainer"]) assert.ok(said.includes(words), words);
  assert.ok(!said.includes("1800") && !said.includes("180000"), "prices stay out");
  assert.equal(req.fallbacks, "default");
});

test("results, testimonials and people nobody gave us are taken out, and unknown figures are listed", async () => {
  const { id } = await draft();
  const { news, end } = await write(id, { brief: { goals: "test-lies" } });
  assert.deepEqual(end.slides[3].items, []);
  assert.deepEqual([end.slides[4].text, end.slides[4].items], ["", []]);
  assert.deepEqual(end.figures, ["85%"]);
  assert.ok(!news.some((n) => n.t === "slide" && /312|Invented|best agency/.test(JSON.stringify(n))), "not even for a moment");
});

test("a change keeps the other slides and can be undone", async () => {
  const { id } = await draft();
  const { end } = await write(id);
  const { end: changed } = await write(id, { kind: "change", brief: { ask: "Shorter, with a timeline" } });
  assert.match(changed.slides[1].text, /^Shorter now/);
  assert.equal(changed.slides[3].layout, "timeline");
  assert.deepEqual(changed.slides.filter((s, i) => i !== 1 && i !== 3), end.slides.filter((_, i) => i !== 1));
  const all = await runs(id);
  assert.deepEqual(all.map((r) => r.kind), ["build", "change"]);
  assert.deepEqual(all[1].before, end.slides);
  assert.deepEqual((await api(ana, "PATCH", `quotes?id=eq.${id}`, { proposal: all[1].before })).data[0].proposal, end.slides);
});

test("slides someone changed while it was writing stay, and what it wrote waits beside them", async () => {
  const { id } = await draft();
  const theirs = TEMPLATE.map((x) => (x.id === "b" ? { ...x, text: "By a teammate" } : x));
  let done = false;
  const { end } = await write(id, {}, async (n) => {
    if (done || n.t !== "slide") return;
    done = true;
    assert.ok((await api(ana, "PATCH", `quotes?id=eq.${id}`, { proposal: theirs })).ok);
  });
  assert.ok(end, "it still ends well");
  const q = await quoteOf(id);
  assert.deepEqual(q.proposal, theirs);
  const [r] = await runs(id);
  assert.deepEqual([r.state, r.after], ["done", end.slides]);
});

test("stopping keeps whole slides, and only the team can stop it", async () => {
  const { id } = await draft();
  let run;
  const { last } = await write(id, { brief: { goals: "test-slow" } }, async (n) => {
    if (n.t === "start") run = n.run;
    if (n.t !== "slide" || n.i !== 3 || !run) return;
    const del = (who) => fetch(`${APP}/api/proposals`, { method: "DELETE", headers: { "Content-Type": "application/json", Authorization: `Bearer ${who.token}` }, body: JSON.stringify({ run }) }).then((r) => r.json());
    const now = run;
    run = null;
    assert.deepEqual([await fetch(`${APP}/api/proposals`, { method: "DELETE", headers: { "Content-Type": "application/json", Authorization: `Bearer ${ben.token}` }, body: JSON.stringify({ run: now }) }).then((r) => r.json())], [{ stopped: false }]);
    run = now;
    assert.deepEqual(await del(ana), { stopped: true });
    run = null;
  });
  assert.equal(last.t, "stopped");
  const q = await quoteOf(id);
  assert.equal(q.proposal.length, TEMPLATE.length);
  assert.match(q.proposal[1].text, /search program/);
  assert.deepEqual(q.proposal[7], TEMPLATE[7]);
  assert.equal((await runs(id))[0].state, "stopped");
});

test("it's finished when the page is closed halfway", async () => {
  const { id } = await draft();
  const cut = new AbortController();
  const res = await fetch(`${APP}/api/proposals`, { method: "POST", signal: cut.signal, headers: { "Content-Type": "application/json", Authorization: `Bearer ${ana.token}` }, body: JSON.stringify({ quote: id, kind: "build", brief: {} }) });
  await res.body.getReader().read();
  assert.match((await (await send(ana, { quote: id, kind: "build", brief: {} })).json()).error, /already being written/);
  cut.abort();
  let state;
  for (let i = 0; i < 100 && state !== "done"; i++) { await new Promise((r) => setTimeout(r, 100)); state = (await runs(id))[0].state; }
  assert.equal(state, "done");
  assert.match((await quoteOf(id)).proposal[1].text, /search program/);
});

test("when it goes wrong the template is untouched and the reason is plain", async () => {
  const { id } = await draft();
  for (const [goals, why] of [["test-refuse", /could not write/], ["test-down", /busy/]]) {
    const { last } = await write(id, { brief: { goals } });
    assert.equal(last.t, "failed");
    assert.match(last.error, why);
    assert.deepEqual((await quoteOf(id)).proposal, TEMPLATE);
  }
  const { news, end } = await write(id, { brief: { goals: `test-broken-once-${id}` } });
  assert.ok(news.some((n) => n.t === "again") && end, "a broken answer is asked for again");
});

test("who may start one, on what, and how often", async () => {
  const { id } = await draft();
  const { id: empty } = await draft({ proposal: [] });
  const no = async (who, body) => { const r = await send(who, { kind: "build", brief: {}, ...body }); assert.equal(r.status, 409); return (await r.json()).error; };
  assert.equal(await no(ben, { quote: id }), "Proposal not found");
  assert.equal(await no(ana, { quote: empty }), "Template required");
  assert.equal(await no(ana, { quote: id, kind: "change", brief: {} }), "Request required");
  assert.equal(await no(ana, { quote: "x" }), "Unknown request");
  assert.equal((await rpc(null, "proposal_start", { p_quote: id, p_kind: "build", p_template: "", p_guide: "", p_brief: {} })).ok, false);
  assert.equal((await rpc(ana, "proposal_finish", { p_run: id, p_state: "done", p_slides: [], p_title: "", p_reply: "", p_missing: [], p_figures: [], p_error: null, p_in: 0, p_out: 0 })).ok, false);
  assert.equal((await api(ana, "POST", "proposal_runs", { workspace_id: ws, quote_id: id, kind: "build", before: [] })).ok, false);
  assert.deepEqual((await api(ben, "GET", `proposal_runs?workspace_id=eq.${ws}`)).data, []);
  const sent = await draft({ title: "Sent" });
  { const r = await rpc(ana, "quote_send", { p_id: sent.id }); assert.ok(r.ok, JSON.stringify(r.data)); }
  assert.equal(await no(ana, { quote: sent.id }), "This proposal has already been sent");
  // The day's limit, reached by filling it up.
  const had = (await get(`proposal_runs?workspace_id=eq.${ws}&select=id`)).length;
  await api(admin, "POST", "proposal_runs", Array.from({ length: 30 - had }, () => ({ workspace_id: ws, quote_id: id, kind: "build", state: "done", before: [] })));
  assert.match(await no(ana, { quote: id }), /Daily AI limit/);
});

test("folders keep proposals, also signed ones, and only the agency's own", async () => {
  const add = (who, name, w = ws) => api(who, "POST", "folders?select=id", { workspace_id: w, name });
  const f = (await add(ana, "Dental")).data[0].id;
  assert.equal((await add(ana, " dental ")).ok, false);
  assert.equal((await add(ben, "Theirs")).ok, false);
  const [one, two] = [await draft(), await draft({ folder_id: f, title: "Filed" })];
  assert.equal((await quoteOf(two.id)).folder_id, f);
  { const r = await rpc(ana, "quote_send", { p_id: two.id }); assert.ok(r.ok, JSON.stringify(r.data)); }
  assert.ok((await rpc(ana, "quotes_file", { p_ids: [one.id, two.id], p_folder: f })).ok);
  assert.ok((await rpc(ana, "quotes_file", { p_ids: [two.id], p_folder: null })).ok);
  assert.deepEqual([(await quoteOf(one.id)).folder_id, (await quoteOf(two.id)).folder_id], [f, null]);
  assert.equal((await rpc(ben, "quotes_file", { p_ids: [one.id], p_folder: null })).ok, false);
  const theirs = (await api(ben, "GET", "workspaces?select=id")).data[0].id;
  const other = (await add(ben, "Dental", theirs)).data[0].id;
  assert.equal((await rpc(ana, "quotes_file", { p_ids: [one.id], p_folder: other })).ok, false);
  assert.equal((await api(ana, "PATCH", `quotes?id=eq.${one.id}`, { folder_id: other })).ok, false);
  assert.ok((await api(ana, "DELETE", `folders?id=eq.${f}`)).ok);
  assert.equal((await quoteOf(one.id)).folder_id, null);
});
