// Home's numbers against the payments and invoices behind them, what's on its list and when it leaves, and extra work.
import assert from "node:assert/strict";
import { test } from "node:test";
import { admin, ana, api, ben, client, connect, fake, get, job, MONTH, ONCE, open, paid, pay, person, rpc, ws } from "./kit.mjs";

const DAY = 864e5;
const ago = (n) => new Date(Date.now() - n * DAY).toISOString();
const day = (n) => new Date(Date.now() + n * DAY).toISOString().slice(0, 10);
const home = async (who = ana, p_ws = ws) => (await rpc(who, "home", { p_ws })).data;
const set = async (path, body) => { const r = await api(admin, "PATCH", path, body); assert.ok(r.ok, JSON.stringify(r.data)); };
const kinds = async (c) => (await home()).needs.filter((n) => n.company === c.id).map((n) => n.kind);
const one = async (c) => (await home()).needs.find((n) => n.company === c.id);
const sent = async (c, more = {}) => {
  const q = (await api(ana, "POST", "quotes?select=id,token,number", { workspace_id: ws, company_id: c.id, contact_id: c.who, title: "SEO", lines: MONTH, ...more })).data[0];
  const r = await rpc(ana, "quote_send", { p_id: q.id });
  assert.ok(r.ok, JSON.stringify(r.data));
  return q;
};

test("a new agency sees its setup, and it goes away with the first payment", async () => {
  assert.deepEqual((await home()).start, { logo: false, service: false, hours: false, client: false, quote: false });
  await connect();
  await fake({ saved: null, hold: false, broken: false });
  await api(ana, "POST", "services", { workspace_id: ws, name: "SEO", price: 100, every: "month" });
  const c = await client();
  const q = await sent(c, { lines: ONCE });
  assert.deepEqual((await home()).start, { logo: false, service: true, hours: false, client: true, quote: true });
  assert.equal((await home()).stripe, true);
  await rpc(null, "quote_decline", { p_token: q.token, p_version: 1 });
  await paid(await client(), { lines: ONCE });
  assert.equal((await home()).start, null);
});

test("the numbers are the payments and invoices, no more and no less", async () => {
  const was = await home();
  const a = await client();
  await paid(a, { lines: MONTH });
  const b = await client();
  await paid(b, { lines: MONTH });
  // Due today, so it belongs to this month whatever day it is.
  await set(`billing?company_id=eq.${b.id}`, { next_on: was.today });
  let h = await home();
  assert.deepEqual([h.monthly.amount - was.monthly.amount, h.monthly.clients - was.monthly.clients], [360000, 2]);
  assert.equal(h.paid - was.paid, 360000);
  assert.deepEqual([h.expected.amount - was.expected.amount, h.expected.clients - was.expected.clients], [180000, 1]);
  assert.equal(h.unpaid.amount, was.unpaid.amount);
  // A refund comes off. Last month's money and a paused client don't count.
  const [y] = await get(`payments?company_id=eq.${a.id}&select=id`);
  await set(`payments?id=eq.${y.id}`, { refunded: 50000 });
  assert.equal((await home()).paid - was.paid, 310000);
  await set(`payments?id=eq.${y.id}`, { refunded: 0, paid_at: ago(40) });
  assert.equal((await home()).paid - was.paid, 180000);
  await rpc(ana, "billing_pause", { p_company: b.id });
  h = await home();
  assert.deepEqual([h.monthly.amount - was.monthly.amount, h.expected.amount - was.expected.amount], [180000, 0]);
  // The whole month adds up to what the invoices say.
  const invoices = await get(`invoices?status=eq.paid&select=amount,method,payments(amount,refunded,disputed,paid_at)`);
  const month = h.today.slice(0, 7);
  const local = (at) => new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York" }).format(new Date(at));
  assert.equal(h.paid, invoices.filter((i) => local(i.payments.paid_at).startsWith(month)).reduce((n, i) => n + i.amount - i.payments.refunded, 0));
});

test("a failed card, money paid another way, and invoices on hold", async () => {
  const c = await client();
  await paid(c, { lines: MONTH });
  await set(`billing?company_id=eq.${c.id}`, { next_on: day(-1), anchor: Number(day(-1).slice(8)) });
  const was = await home();
  await fake({ saved: "insufficient_funds" });
  await job(new Date().toISOString().slice(0, 10) + "T23:00:00Z");
  let n = await one(c);
  assert.deepEqual([n.kind, n.amount, n.note, n.card], ["failed", 180000, "Card declined: insufficient funds", false]);
  assert.ok(n.day && n.token);
  assert.equal((await home()).unpaid.amount - was.unpaid.amount, 180000);
  // First on the list, before anything else.
  assert.equal((await home()).needs[0].kind, "failed");
  const [i] = await get(`invoices?company_id=eq.${c.id}&status=eq.open&select=id`);
  const before = (await home()).paid;
  await rpc(ana, "invoice_decide", { p_id: i.id, p_what: "transfer" });
  assert.deepEqual(await kinds(c), []);
  assert.equal((await home()).paid - before, 180000);
  await fake({ saved: null });
  await api(admin, "PATCH", `invoices?id=eq.${i.id}`, { status: "held", paid_at: null, method: null });
  n = await one(c);
  assert.deepEqual([n.kind, n.count, n.amount], ["held", 1, 180000]);
  await rpc(ana, "invoice_decide", { p_id: i.id, p_what: "void" });
  assert.deepEqual(await kinds(c), []);
});

test("a dispute stays until the bank decides", async () => {
  for (const [status, left] of [["won", "Paid"], ["lost", "Lost"]]) {
    const c = await client();
    await paid(c, { lines: MONTH });
    const { id, intent, account_id: account } = (await api(admin, "GET", `payments?company_id=eq.${c.id}&select=id,intent,account_id`)).data[0];
    const was = (await home()).paid;
    await fake({ tell: "charge.dispute.created", account, object: { payment_intent: intent } });
    assert.deepEqual(await kinds(c), ["dispute"]);
    assert.equal(was - (await home()).paid, 180000);
    await fake({ tell: "charge.dispute.closed", account, object: { payment_intent: intent, status } });
    assert.deepEqual(await kinds(c), ["paused"], "until someone resumes or ends their billing");
    const [y] = await get(`payments?id=eq.${id}&select=disputed,dispute_lost`);
    assert.deepEqual(y, { disputed: left === "Lost", dispute_lost: left === "Lost" });
    assert.equal(was - (await home()).paid, left === "Lost" ? 180000 : 0);
    // An old message arriving again doesn't bring a lost one back.
    if (left === "Lost") {
      await fake({ tell: "charge.dispute.created", account, object: { payment_intent: intent } });
      assert.deepEqual(await kinds(c), ["paused"]);
    }
  }
});

test("quotes show when a nudge helps, and leave when it doesn't", async () => {
  const c = await client();
  const q = await sent(c);
  assert.deepEqual(await kinds(c), [], "just sent");
  await set(`quotes?id=eq.${q.id}`, { sent_at: ago(4) });
  assert.deepEqual([(await one(c)).kind, (await one(c)).viewed, (await one(c)).month], ["waiting", false, 180000]);
  await rpc(null, "quote_seen", { p_token: q.token });
  assert.deepEqual(await kinds(c), [], "just opened");
  await set(`quotes?id=eq.${q.id}`, { viewed_at: ago(3) });
  assert.equal((await one(c)).viewed, true);
  await set(`quotes?id=eq.${q.id}`, { expires_on: day(-3) });
  assert.deepEqual(await kinds(c), ["expired"]);
  await rpc(ana, "quote_extend", { p_id: q.id });
  assert.deepEqual(await kinds(c), ["waiting"]);
  // Signed on their side, never paid.
  await set(`quotes?id=eq.${q.id}`, { status: "signed", signed_at: ago(2), pay_by: day(-3), signature: { name: "Ana Ruiz" } });
  assert.deepEqual([(await one(c)).kind, (await one(c)).late], ["unpaid", true]);
  const d = await client();
  const no = await sent(d);
  await rpc(null, "quote_decline", { p_token: no.token, p_version: 1, p_reason: "Too expensive" });
  assert.deepEqual([(await one(d)).kind, (await one(d)).note], ["declined", "Too expensive"]);
  // A newer quote answers it. So does a lost deal.
  const again = await sent(d);
  assert.deepEqual(await kinds(d), []);
  await rpc(null, "quote_decline", { p_token: again.token, p_version: 1 });
  assert.deepEqual(await kinds(d), ["declined"]);
  const [{ deal_id }] = await get(`quotes?id=eq.${again.id}&select=deal_id`);
  await set(`deals?id=eq.${deal_id}`, { stage: "lost" });
  assert.deepEqual(await kinds(d), []);
});

test("leads, price approvals and agreements about to end", async () => {
  const lead = await client();
  assert.deepEqual(await kinds(lead), ["lead"]);
  // A contract or an invoice out means they're past being a lead, and an archived client is nobody's.
  const [busy, billed, old] = [await client(), await client(), await client()];
  await api(admin, "POST", "agreements", { workspace_id: ws, company_id: busy.id, name: "NDA", status: "sent", expires_on: day(9) }).then((r) => assert.ok(r.ok, JSON.stringify(r.data)));
  await api(admin, "POST", "sales", { workspace_id: ws, company_id: billed.id, status: "sent", number: 90001 }).then((r) => assert.ok(r.ok, JSON.stringify(r.data)));
  assert.equal((await rpc(ana, "clients_archive", { p_ids: [old.id], p_on: true })).data, 1);
  for (const x of [busy, billed, old]) assert.deepEqual(await kinds(x), []);
  for (let i = 0; i < 6; i++) await client();
  assert.equal((await home()).needs.filter((n) => n.kind === "lead").length, 5);
  const c = await client();
  await paid(c, { lines: MONTH, min_months: 3 });
  const ending = async () => (await home()).ending.filter((x) => x.company === c.id).map((x) => x.final);
  assert.deepEqual(await ending(), [], "three months away");
  await set(`billing?company_id=eq.${c.id}`, { min_until: day(30) });
  assert.deepEqual(await ending(), [false]);
  await rpc(ana, "billing_end", { p_company: c.id, p_now: false });
  assert.deepEqual(await ending(), [true]);
  await rpc(ana, "billing_keep", { p_company: c.id });
  const [{ quote_id }] = await get(`billing_parts?company_id=eq.${c.id}&select=quote_id`);
  await rpc(ana, "billing_price", { p_quote: quote_id, p_line: "a", p_price: 200000 });
  assert.deepEqual(await kinds(c), []);
  await set(`billing_changes?company_id=eq.${c.id}`, { created_at: ago(3) });
  assert.deepEqual(await kinds(c), ["approval"]);
});

test("extra work is one small quote, signed and paid like any other", async () => {
  const c = await client();
  await paid(c, { lines: MONTH, tax_bp: 1000 });
  const ask = (more = {}, who = ana) => rpc(who, "quote_extra", { p_company: c.id, p_title: "Landing page", p_description: "One page", p_price: 40000, p_every: "once", ...more });
  assert.equal((await ask({ p_title: " " })).data.message, "Title required");
  assert.equal((await ask({ p_price: 0 })).data.message, "Price required");
  assert.equal((await ask({}, ben)).data.message, "Client not found");
  const { token, id } = (await ask()).data;
  const q = await open({ token });
  assert.deepEqual([q.state, q.lines.length, q.tax_bp, q.pay?.due], ["open", 1, 1000, undefined]);
  const terms = (await rpc(null, "pay_preview", { p_token: token, p_picked: [] })).data;
  assert.ok((await rpc(null, "quote_sign", { p_token: token, p_version: 1, p_name: "Ana Ruiz", p_picked: [], p_consent: terms.statement })).ok);
  assert.equal((await pay({ token })).data.state, "paid");
  const bought = await get(`invoices?quote_id=eq.${id}&select=amount,status`);
  assert.deepEqual(bought, [{ amount: 44000, status: "paid" }]);
  // Monthly work joins the next normal charge, once.
  const more = (await ask({ p_title: "Link building", p_price: 30000, p_every: "month" })).data;
  const t2 = (await rpc(null, "pay_preview", { p_token: more.token, p_picked: [] })).data;
  assert.ok((await rpc(null, "quote_sign", { p_token: more.token, p_version: 1, p_name: "Ana Ruiz", p_picked: [], p_consent: t2.statement })).ok);
  const [b] = await get(`billing?company_id=eq.${c.id}&select=monthly,next_on`);
  assert.equal(b.monthly, 231000);
  await job(`${b.next_on}T15:00:00Z`);
  assert.deepEqual((await get(`invoices?company_id=eq.${c.id}&due_on=eq.${b.next_on}&select=amount,status`)), [{ amount: 231000, status: "paid" }]);
  // While something is unpaid it's refused, and leaves no draft behind.
  await set(`billing?company_id=eq.${c.id}`, { failed_on: b.next_on });
  const n = (await get(`quotes?company_id=eq.${c.id}&select=id`)).length;
  assert.equal((await ask()).data.message, "Unpaid invoice on this client");
  assert.equal((await get(`quotes?company_id=eq.${c.id}&select=id`)).length, n);
});

test("a withdrawn quote isn't waiting for a payment, and doesn't block extra work", async () => {
  const c = await client();
  await paid(c, { lines: MONTH, tax_bp: 700 });
  const q = await sent(c, { tax_bp: 900 });
  await set(`quotes?id=eq.${q.id}`, { status: "signed", signed_at: ago(2), pay_by: day(-1), signature: { name: "Ana Ruiz" } });
  assert.ok((await kinds(c)).includes("unpaid"));
  assert.ok((await rpc(ana, "quote_withdraw", { p_id: q.id })).ok);
  assert.ok(!(await kinds(c)).includes("unpaid"));
  // The window shows the rate that the quote then gets.
  const rate = (await rpc(ana, "quote_extra_tax", { p_company: c.id })).data;
  const made = (await rpc(ana, "quote_extra", { p_company: c.id, p_title: "Audit", p_description: "", p_price: 40000, p_every: "once" })).data;
  assert.deepEqual([rate, (await open(made)).tax_bp], [900, 900]);
  assert.equal((await rpc(ben, "quote_extra_tax", { p_company: c.id })).data, null);
});

test("Home belongs to its own agency", async () => {
  const cy = await person("cy");
  for (const who of [ben, cy, null]) assert.equal((await rpc(who, "home", { p_ws: ws })).ok, false);
  for (const who of [ana, ben, null]) assert.equal((await rpc(who, "home_needs", { p_ws: ws, p_today: day(0) })).ok, false);
  await rpc(cy, "invite_accept", { p_token: (await rpc(ana, "invite_create", { p_ws: ws, p_email: cy.email, p_role: "member" })).data });
  assert.ok((await home(cy)).monthly);
});
