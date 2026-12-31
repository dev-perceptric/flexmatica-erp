// Payments from US bank accounts: days of waiting, a no from the bank, and money taken back weeks later. Needs the same as
// pay.test.mjs, and the stand-in for Claritia. Run with: npm run test:pay
import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import { admin, ana, api, bank, ben, card, check, client, connect, fake, get, job, mails, MONTH, ONCE, open, pay, post, rpc, settled, signed, today, ws } from "./kit.mjs";

await connect({});
beforeEach(() => fake({ saved: null, hold: false, broken: false }));

const at = (day) => `${day}T15:00:00Z`;
const run = async (now) => { const r = await job(now); assert.ok(r.ok, JSON.stringify(r)); assert.equal(r.data.errors, 0); return r.data; };
const bill = async (c) => (await get(`billing?company_id=eq.${c.id}&select=*`))[0];
const invoices = async (c, select = "due_on,status") => get(`invoices?company_id=eq.${c.id}&quote_id=is.null&select=${select}&order=number`);
const first = async (q) => (await get(`invoices?quote_id=eq.${q.id}&select=status,method,amount,paid_at&order=number`));
const payments = async (c, select = "state,amount") => get(`payments?company_id=eq.${c.id}&select=${select}&order=created_at`);
const page = async (c) => (await rpc(null, "bill_open", { p_token: (await bill(c)).token })).data;
const home = async () => (await rpc(ana, "home", { p_ws: ws })).data;
const intent = async (c, state = "processing") => (await api(admin, "GET", `payments?company_id=eq.${c.id}&state=eq.${state}&select=intent&order=created_at.desc&limit=1`)).data[0].intent;
const ends = async (c, end, code) => fake({ bank: await intent(c, end === "returned" || end === "asked" ? "paid" : "processing"), end, code });
const emails = async (c) => (await api(admin, "GET", `emails?company_id=eq.${c.id}&select=kind&order=created_at,kind`)).data.map((e) => e.kind);
/** Signs and pays from a bank account. */
async function submitted(c, more) {
  const q = await signed(c, more);
  const { data } = await pay(q, { way: "bank" });
  assert.equal(data.state, "go", JSON.stringify(data));
  await bank(data.url);
  assert.equal(["paid", "processing"].includes(await check(q)), true);
  return q;
}
/** A client paying $1,800 a month from a bank account, first payment confirmed, next on `next`. */
async function monthly(next, more = {}) {
  const c = await client();
  c.quote = await submitted(c, { lines: MONTH, ...more });
  await ends(c, "paid");
  await api(admin, "PATCH", `billing?company_id=eq.${c.id}`, { next_on: next, anchor: Number(next.slice(8)) });
  return c;
}
/** On the billing page, with a bank account or a card. */
async function change(c, way) {
  const { token } = await bill(c);
  const { data } = await post(`/api/bill/${token}`, { statement: (await page(c)).terms.ways.find((w) => w.way === way).statement, way });
  assert.equal(data.state, "go", JSON.stringify(data));
  await (way === "bank" ? bank(data.url, "Bayline Bank") : card(data.url, "5555555555554444"));
  return (await post(`/api/bill/${token}`, { check: true })).data.state;
}

test("signed and paid from a bank account: billing starts, the money counts once the bank confirms", async () => {
  const before = await home();
  const seenBefore = (await fake()).log.length;
  const c = await client();
  const q = await signed(c);
  const seen = (await open(q)).pay;
  assert.deepEqual(seen.ways.map((w) => [w.way, w.mode]), [["bank", "payment"], ["card", "payment"]]);
  assert.match(seen.ways[0].statement, /^I authorize Agency A to debit this bank account \$2,300\.00 today and \$1,800\.00 every month from .+ until the agreement ends\.$/);
  assert.match(seen.ways[1].statement, /^I authorize Agency A to charge this card \$2,300\.00 today /);
  const { data } = await pay(q, { way: "bank" });
  const { asked } = (await fake()).sessions.find((s) => s.url === data.url);
  assert.deepEqual([asked.allowed_payment_method_types[0], asked.payment_method_options.us_bank_account.verification_method, asked.payment_intent_data.setup_future_usage], ["us_bank_account", "instant", "off_session"]);
  await bank(data.url);
  assert.equal(await check(q), "processing");
  assert.equal(await check(q), "processing", "asked again, with nothing open any more");
  const [y] = await payments(c, "state,kind,amount,brand,last4,expected_on");
  assert.deepEqual([y.state, y.kind, y.amount, y.brand, y.last4], ["processing", "bank", 230000, "First Harbor Bank", "6789"]);
  assert.ok(y.expected_on > today());
  assert.deepEqual(await first(q), [{ status: "processing", method: "bank", amount: 230000, paid_at: null }]);
  const r = (await open(q)).receipt;
  assert.deepEqual([r.state, r.expected_on, r.kind, r.amount], ["processing", y.expected_on, "bank", 230000]);
  assert.deepEqual([(await bill(c)).status, (await bill(c)).monthly], ["active", 180000]);
  assert.deepEqual(await get(`cards?company_id=eq.${c.id}&select=kind,brand,last4`), [{ kind: "bank", brand: "First Harbor Bank", last4: "6789" }]);
  assert.equal((await get(`companies?id=eq.${c.id}&select=status`))[0].status, "active");
  let h = await home();
  assert.deepEqual([h.paid - before.paid, h.processing.amount - before.processing.amount, h.unpaid.amount - before.unpaid.amount], [0, 230000, 0]);
  assert.ok(h.arriving.some((x) => x.company === c.id && x.amount === 230000));
  assert.equal((await api(ana, "GET", `companies?id=eq.${c.id}&select=paid_total`)).data[0].paid_total, 0);
  assert.equal((await rpc(ana, "refund_start", { p_id: crypto.randomUUID(), p_payment: (await payments(c, "id"))[0].id, p_amount: 100 })).data.message, "Only a completed payment can be refunded");
  assert.equal((await pay(q)).data.state, "processing", "no second payment meanwhile");

  await ends(c, "paid");
  assert.deepEqual((await payments(c)), [{ state: "paid", amount: 230000 }]);
  const [i] = await first(q);
  assert.equal(i.status, "paid");
  assert.ok(i.paid_at);
  h = await home();
  assert.deepEqual([h.paid - before.paid, h.processing.amount - before.processing.amount], [230000, 0]);
  assert.equal((await open(q)).receipt.state, "paid");
  assert.deepEqual(await emails(c), ["quote", "quote_paid", "team_paid", "receipt"]);
  const log = (await fake()).log.slice(seenBefore);
  assert.ok(log.length && log.every((x) => x.status === 200), JSON.stringify(log.filter((x) => x.status !== 200)));
});

test("two tabs, one bank payment, and choosing a card instead closes the bank's page", async () => {
  const c = await client();
  const q = await signed(c);
  const all = await Promise.all([pay(q, { way: "bank" }), pay(q, { way: "bank" })]);
  assert.equal(new Set(all.map((r) => r.data.url)).size, 1);
  const { data } = await pay(q, { way: "card" });
  assert.notEqual(data.url, all[0].data.url);
  assert.match(await (await bank(all[0].data.url)).text(), /closed/);
  assert.equal((await open(q)).pay.last, "card", "coming back, their choice is still picked");
  await card(data.url, "4242424242424242");
  assert.equal(await check(q), "paid");
  assert.deepEqual(await payments(c), [{ state: "paid", amount: 230000 }]);
});

test("a month from the bank: processing, never charged twice, then paid", async () => {
  const c = await monthly("2034-01-10");
  const sum = await run(at("2034-01-10"));
  assert.ok(sum.processing >= 1);
  for (const day of ["10", "11", "12"]) await run(at(`2034-01-${day}`));
  assert.deepEqual(await invoices(c), [{ due_on: "2034-01-10", status: "processing" }]);
  assert.equal((await payments(c)).length, 2);
  const seen = await page(c);
  assert.deepEqual([seen.terms.owed, seen.processing.amount, seen.failure], [0, 180000, null]);
  const asks = async () => (await post(`/api/bill/${(await bill(c)).token}`, { check: true })).data.state;
  assert.equal(await asks(), "processing");
  assert.equal((await rpc(ana, "invoice_decide", { p_id: (await invoices(c, "id"))[0].id, p_what: "check" })).data.message, "A bank payment is processing");
  await ends(c, "paid");
  assert.deepEqual(await invoices(c), [{ due_on: "2034-01-10", status: "paid" }]);
  assert.equal(await asks(), "paid");
  // Our own monthly charge sends one receipt, and nothing about processing.
  assert.deepEqual((await emails(c)).slice(4), ["receipt"]);
});

test("no money in the account: three tries in all, then another payment method", async () => {
  const c = await monthly("2034-02-10");
  await run(at("2034-02-10"));
  await ends(c, "failed", "insufficient_funds");
  let b = await bill(c);
  assert.deepEqual([b.failure, b.needs_card, b.failed_on], ["Bank payment failed: insufficient funds", false, today()]);
  assert.deepEqual(await invoices(c), [{ due_on: "2034-02-10", status: "open" }]);
  assert.ok(b.retry_on > today());
  for (const day of ["13", "20"]) {
    await run(at(`2034-02-${day}`));
    assert.equal((await invoices(c))[0].status, "processing");
    await ends(c, "failed", "insufficient_funds");
  }
  b = await bill(c);
  assert.deepEqual([b.needs_card, b.retry_on], [true, null]);
  await run(at("2034-02-28"));
  assert.equal((await payments(c)).length, 4, "never a fourth try");
  assert.equal((await post("/api/billing", { retry: c.id }, ana)).data.error, "New payment method required");
  assert.deepEqual((await emails(c)).slice(4).sort(), ["card_failed", "card_failed", "team_card"]);
  // A card pays it at once and is used from now on.
  assert.equal((await page(c)).terms.owed, 180000);
  assert.equal(await change(c, "card"), "paid");
  b = await bill(c);
  assert.deepEqual([b.failed_on, b.needs_card], [null, false]);
  assert.deepEqual(await invoices(c, "status,method"), [{ status: "paid", method: "card" }]);
  assert.equal((await page(c)).card.kind, "card");
});

test("a closed account is never tried again, and another bank account pays", async () => {
  const c = await monthly("2034-03-10");
  await run(at("2034-03-10"));
  await ends(c, "failed", "account_closed");
  assert.deepEqual([(await bill(c)).failure, (await bill(c)).needs_card, (await bill(c)).retry_on], ["Bank payment failed: account closed", true, null]);
  for (const day of ["13", "20"]) await run(at(`2034-03-${day}`));
  assert.equal((await payments(c)).length, 2);
  await change(c, "bank");
  await settled(async () => (await invoices(c))[0].status === "processing", "the new account's payment");
  const b = await bill(c);
  assert.deepEqual([b.failed_on, b.needs_card], [null, false]);
  assert.equal((await page(c)).card.brand, "Bayline Bank");
  await ends(c, "paid");
  assert.equal((await invoices(c))[0].status, "paid");
  assert.deepEqual((await emails(c)).slice(-2), ["processing", "receipt"]);
});

test("refused at once by Stripe: the same rules as days later", async () => {
  const c = await monthly("2034-04-10");
  await fake({ saved: "bank_account_unusable" });
  await run(at("2034-04-10"));
  const b = await bill(c);
  assert.deepEqual([b.failure, b.needs_card, b.retry_on], ["Bank payment failed: account not accepted", true, null]);
  assert.deepEqual(await invoices(c), [{ due_on: "2034-04-10", status: "open" }]);
});

test("taken back by the bank: owed again, that account is never charged again, both sides hear it", async () => {
  const c = await monthly("2034-05-10");
  await run(at("2034-05-10"));
  await ends(c, "paid");
  const paid = (await home()).paid;
  await ends(c, "asked", "general");
  assert.equal((await bill(c)).needs_card, false, "a question from the bank changes nothing");
  await ends(c, "returned", "debit_not_authorized");
  const b = await bill(c);
  assert.deepEqual([b.failure, b.needs_card, b.retry_on, b.status], ["Bank payment returned: payment not authorized", true, null, "active"]);
  assert.deepEqual(await invoices(c), [{ due_on: "2034-05-10", status: "open" }]);
  assert.deepEqual((await payments(c)).map((p) => p.state), ["paid", "returned"]);
  assert.equal(paid - (await home()).paid, 180000);
  for (const day of ["05-13", "06-10", "06-13"]) await run(at(`2034-${day}`));
  assert.equal((await payments(c)).length, 2, "never charged again");
  assert.ok((await emails(c)).includes("card_failed") && (await emails(c)).includes("team_card"));
  assert.equal(await change(c, "card"), "paid");
  assert.deepEqual((await invoices(c)).map((i) => i.status), ["paid", "paid"]);
});

test("one-time work: a refused payment opens the quote again, and it's paid with a card", async () => {
  const c = await client();
  const q = await submitted(c, { lines: ONCE });
  assert.deepEqual(await get(`billing?company_id=eq.${c.id}&select=monthly`), []);
  await ends(c, "failed", "no_account");
  const o = await open(q);
  assert.deepEqual([o.receipt, o.pay.failure, o.pay.due], [null, "Bank payment failed: account not found", 50000]);
  const need = (await home()).needs.find((n) => n.quote === q.id);
  assert.deepEqual([need.kind, need.note], ["unpaid", "Bank payment failed: account not found"]);
  assert.deepEqual((await first(q)).map((i) => i.status), ["void"]);
  assert.equal((await api(ana, "PATCH", `quotes?id=eq.${q.id}`, { paid_at: null })).ok, false, "nobody else can undo a payment");
  const { data } = await pay(q, { way: "card" });
  await card(data.url, "4242424242424242");
  assert.equal(await check(q), "paid");
  assert.deepEqual((await first(q)).map((i) => i.status), ["void", "paid"]);
  assert.deepEqual((await payments(c)).map((p) => p.state), ["failed", "paid"]);
  assert.equal((await open(q)).receipt.kind, "card");
  assert.deepEqual((await emails(c)).sort(), ["quote", "quote_failed", "quote_paid", "quote_paid", "team_failed", "team_paid", "team_paid"].sort());
});

test("the first month refused: the retainer stays, and it's owed on the billing page", async () => {
  const c = await client();
  const q = await submitted(c, { lines: MONTH });
  await ends(c, "failed", "account_closed");
  assert.equal((await open(q)).receipt.state, "unpaid");
  assert.deepEqual([(await first(q))[0].status, (await bill(c)).status, (await page(c)).terms.owed], ["open", "active", 180000]);
  assert.equal(await change(c, "card"), "paid");
  assert.deepEqual([(await first(q))[0].status, (await open(q)).receipt.state], ["paid", "paid"]);
});

test("a saved account pays more work in one press, and a hard no asks for another one", async () => {
  const c = await monthly("2034-07-10");
  const q = await signed(c, { lines: ONCE });
  assert.equal((await open(q)).pay.ways[0].statement, "I authorize Agency A to debit my First Harbor Bank account ending in 6789 $500.00 today.");
  assert.deepEqual((await pay(q)).data, { state: "processing" });
  await ends(c, "failed", "account_closed");
  assert.equal((await bill(c)).needs_card, true);
  assert.deepEqual((await open(q)).pay.ways.map((w) => w.way), ["bank", "card"], "a dead account isn't offered");
});

test("nothing due today: the account is only saved", async () => {
  const c = await client();
  const q = await signed(c, { lines: MONTH, starts: "first" });
  const { data } = await pay(q, { way: "bank" });
  await bank(data.url);
  assert.equal(await check(q), "paid");
  assert.deepEqual(await payments(c), []);
  assert.equal((await get(`cards?company_id=eq.${c.id}&select=kind`))[0].kind, "bank");
});

test("Stripe's message never came: the job asks once the answer is due", async () => {
  const c = await monthly("2034-08-10");
  await run(at("2034-08-10"));
  const mine = await intent(c);
  await fake({ hold: true });
  await fake({ bank: mine, end: "paid" });
  assert.equal((await invoices(c))[0].status, "processing");
  // The first run has just asked about it, and it asks again after six hours.
  await api(admin, "PATCH", `payments?intent=eq.${mine}`, { looked_at: "2020-01-01" });
  await run(at("2034-08-11"));
  assert.equal((await invoices(c))[0].status, "paid");
  await fake({ hold: false });
  assert.deepEqual((await payments(c)).map((p) => p.state), ["paid", "paid"], "its late message changes nothing");
});

test("only where it can work, and only what the agency offers", async () => {
  const ways = async (q) => (await open(q)).pay.ways.map((w) => w.way);
  const q = await signed(await client());
  const set = (body, who = ana) => api(who, "PATCH", `workspaces?id=eq.${ws}`, body);
  await set({ pay_card: false });
  assert.deepEqual(await ways(q), ["bank"]);
  assert.equal((await set({ pay_bank: false })).ok, false, "one always stays on");
  await set({ pay_bank: false, pay_card: true });
  assert.deepEqual(await ways(q), ["card"]);
  assert.match((await pay(q, { way: "bank", statement: "I authorize Agency A to debit this bank account" })).data.error, /payment terms have changed/);
  await set({ pay_bank: true });
  const [{ account_id }] = (await api(admin, "GET", `stripe_accounts?workspace_id=eq.${ws}&select=account_id`)).data;
  await fake({ capability: account_id, status: "pending" });
  await post("/api/stripe/connect", { ws, refresh: true }, ana);
  assert.deepEqual(await ways(q), ["card"], "until Stripe allows it");
  await fake({ capability: account_id, status: "active" });
  await post("/api/stripe/connect", { ws, refresh: true }, ana);
  assert.deepEqual(await ways(q), ["bank", "card"]);
});

test("a stranger and another agency can't settle or end anything", async () => {
  const c = await monthly("2034-09-10");
  const y = (await payments(c, "id,intent")).length;
  assert.equal(y ?? 1, 1);
  for (const who of [null, ana, ben]) for (const [fn, body] of [["bank_end", { p_account: "", p_intent: "", p_state: "failed", p_failure: "", p_hard: true }], ["bank_next", {}], ["pay_start", { p_token: "", p_statement: "", p_way: "bank", p_ip: "", p_browser: "" }]]) assert.equal((await rpc(who, fn, body)).ok, false, fn);
  assert.deepEqual((await api(ben, "GET", `payments?company_id=eq.${c.id}&select=id`)).data, []);
});

test("each side reads what happened to a bank payment, once", async () => {
  const mine = async (c) => (await api(admin, "GET", `contacts?id=eq.${c.who}&select=email`)).data[0].email;
  const words = (all) => all.map((m) => m.subject);
  const c = await client();
  const q = await submitted(c, { lines: ONCE });
  const to = await mine(c);
  let all = await mails(to, null);
  assert.ok(words(all).includes("Payment processing: $500.00 to Agency A"), JSON.stringify(words(all)));
  assert.match(all.at(-1).text, /usually confirms your payment within 4 business days/);
  assert.match(all.at(-1).text, /Bank account: First Harbor Bank ending in 6789/);
  assert.deepEqual(all.at(-1).attachments.map((a) => a.filename.replace(/-\d+/, "")), ["signed-quote.pdf", "invoice.pdf"]);
  await ends(c, "failed", "insufficient_funds");
  all = await mails(to, all.length + 1);
  assert.equal(all.at(-1).subject, "Payment unsuccessful: $500.00 to Agency A");
  assert.match(all.at(-1).text, new RegExp(`Reason: Bank payment failed: insufficient funds[^]*/q/${q.token}`));
  assert.ok(words(await mails(ana.email, null)).some((x) => x.startsWith("Payment failed: ")));
  const m = await monthly("2034-10-10");
  const theirs = await mine(m);
  const before = (await mails(theirs, null)).length;
  await run(at("2034-10-10"));
  await mails(theirs, before);
  await ends(m, "paid");
  all = await mails(theirs, before + 1);
  assert.match(all.at(-1).subject, /^Receipt from Agency A: invoice /);
  assert.match(all.at(-1).text, /Bank account: First Harbor Bank ending in 6789/);
  await ends(m, "returned", "debit_not_authorized");
  all = await mails(theirs, before + 2);
  assert.match(all.at(-1).text, /Your bank returned the payment to Agency A, and this account will not be charged again/);
  assert.match(all.at(-1).text, /Pay another way: /);
});

test("the version before this one still takes card payments on this database while the app updates", async () => {
  const c = await client();
  const q = await signed(c);
  const seen = (await rpc(null, "pay_choose", { p_token: q.token, p_new_card: true })).data;
  assert.match(seen.statement, /to charge this card/);
  const a = (await rpc(admin, "pay_start", { p_token: q.token, p_statement: seen.statement, p_new_card: true, p_ip: "", p_browser: "" })).data;
  assert.deepEqual([a.state, a.mode, a.way], ["open", "payment", "card"]);
  for (const who of [null, ana]) assert.equal((await rpc(who, "pay_start", { p_token: q.token, p_statement: seen.statement, p_new_card: true, p_ip: "", p_browser: "" })).ok, false);
});
