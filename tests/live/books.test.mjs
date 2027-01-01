// Invoices, payments, fees and payouts in QuickBooks and Xero, against practice books that keep balances (npm run accounting).
import assert from "node:assert/strict";
import { test } from "node:test";
import { admin, ana, api, bank, card, check, client, connect, fake, get, job, line, pay, person, post, rpc, settled, signed, today, ws } from "./kit.mjs";

const composio = async (body = {}) => (await fetch(`${process.env.COMPOSIO_API}/_test`, { method: "POST", body: JSON.stringify(body) })).json();
const step = (name, more = {}, who = ana) => post("/api/accounting", { ws, step: name, ...more }, who);
const ok = async (name, more, who) => { const r = await step(name, more, who); assert.ok(r.ok, `${name}: ${JSON.stringify(r.data)}`); return r.data; };
const books = async (more = {}) => (await composio({ ws, ...more })).books.at(-1);
/** One run, waited for. The one that started by itself may still be going. */
const sync = async () => {
  await settled(async () => !(await api(admin, "GET", `books?workspace_id=eq.${ws}&select=leased_until`)).data[0]?.leased_until, "the run before ends");
  await api(admin, "PATCH", `book_items?workspace_id=eq.${ws}&state=eq.waiting`, { next_at: "2020-01-01T00:00:00Z" });
  return ok("send", { wait: true });
};
const items = async (where = "") => get(`book_items?workspace_id=eq.${ws}&select=*&order=created_at${where}`);
const states = async () => Object.fromEntries(Object.entries(Object.groupBy(await items(), (x) => x.state)).map(([k, v]) => [k, v.length]));
async function signIn(provider, how = "ok") {
  const { url } = await ok("connect", { provider });
  const back = new URL((await fetch(url, { method: "POST", redirect: "manual", body: new URLSearchParams({ how }) })).headers.get("location"));
  await ok("finish", { attempt: back.searchParams.get("accounting") });
}
const start = today();
/** Sets everything up with what the practice books have. */
async function setUp(more = {}) {
  const o = await ok("options");
  const id = (list, name) => o[list].find((x) => x.name.includes(name))?.id;
  const bankId = o.banks[0].id;
  await ok("save", { start_on: start, income: id("income", "Marketing") ?? id("income", "Sales") ?? "new", fees: id("fees", "fees"), bank: bankId, manual: bankId, clearing: "new", taxes: { 825: id("taxes", "8.25") }, wait: true, ...more });
  return o;
}
let account; // at Stripe
const c = {};
let q = {};
const intentOf = async (k) => (await api(admin, "GET", `payments?company_id=eq.${k.id}&select=intent&order=created_at.desc&limit=1`)).data[0].intent;

test("a month at the agency: card, tax, two bank payments", async () => {
  await fake({ saved: null, hold: false, broken: false });
  await connect({ pay_bank: true });
  account = (await api(admin, "GET", `stripe_accounts?workspace_id=eq.${ws}&select=account_id`)).data[0].account_id;
  for (const k of ["card", "bank", "back"]) c[k] = await client();
  await rpc(ana, "update_record", { p_type: "company", p_id: c.card.id, p_key: "name", p_value: "Summit Roofing" });
  q.card = await signed(c.card, { lines: [line({}), line({ id: "b", name: "Setup: audit & plan", description: "Once, at the start", qty: 3, price: 33333, every: "once" })], tax_bp: 825 });
  await card((await pay(q.card, { way: "card" })).data.url, "4242424242424242");
  assert.equal(await check(q.card), "paid");
  for (const k of ["bank", "back"]) {
    q[k] = await signed(c[k], { lines: [line({ price: k === "bank" ? 240000 : 90000 })] });
    await bank((await pay(q[k], { way: "bank" })).data.url);
    await post(`/api/pay/${q[k].token}`, { check: true });
    await settled(async () => (await get(`payments?company_id=eq.${c[k].id}&select=state`))[0]?.state === "processing", "the bank has it");
    await fake({ bank: await intentOf(c[k]), end: "paid" });
    await settled(async () => (await get(`payments?company_id=eq.${c[k].id}&select=state`))[0]?.state === "paid", "the bank paid");
  }
});

for (const app of ["xero", "quickbooks"]) {
  test(`${app}: nothing goes there before it's set up, and only what's in the books can be chosen`, async () => {
    await signIn(app);
    assert.equal((await ok("send", { wait: true })).sent, 0);
    const o = await ok("options");
    assert.deepEqual([o.currency, o.rates], ["USD", [825]]);
    assert.ok(!o.taxes.some((t) => t.name.includes("Expenses")));
    const pick = { start_on: start, income: o.income[0].id, fees: o.fees[0].id, bank: o.banks[0].id, manual: o.banks[0].id, clearing: "new", taxes: {} };
    assert.equal((await step("save", { ...pick, income: "999" })).data.error, app === "xero" ? "Income account required" : "Item required");
    assert.match((await step("save", { ...pick, clearing: o.banks[0].id })).data.error, /must differ/);
    assert.match((await step("save", { ...pick, start_on: "2001-01-01" })).data.error, /within a year/);
  });

  test(`${app}: a client of the same name is used, new ones are made, and a missing tax rate waits`, async () => {
    // The refused tries above made no account.
    await setUp({ taxes: {} });
    await sync();
    const waits = (await items("&state=eq.needs")).map((x) => [x.kind, x.need, x.note]);
    assert.ok(waits.length);
    for (const w of waits) assert.deepEqual(w, ["invoice", "tax:825", "Tax rate of 8.25% is not matched"]);
    await setUp({ taxes: { 825: (await ok("options")).taxes.find((t) => t.name.includes("8.25")).id }, clearing: (await get("books?select=clearing"))[0].clearing.id });
    await sync();
    assert.equal((await states()).needs, undefined);
    const names = (await books()).of[app === "xero" ? "Contact" : "Customer"].map((x) => x.Name ?? x.DisplayName);
    assert.equal(names.filter((n) => n === "Summit Roofing").length, 1);
  });

  const no = (i) => i.InvoiceNumber ?? i.DocNumber;
  const cents = (n) => Math.round(Number(n) * 100);
  const total = (i) => cents(i.Total ?? i.TotalAmt);
  const count = async (kind) => ((await books()).of[kind] ?? []).filter((x) => x.Status !== "DELETED").length;
  const stripe = async () => (await books()).balances.Stripe;
  /** A client who pays $700 once by card. */
  async function once(amount = 70000) {
    const k = await client();
    const s = await signed(k, { lines: [line({ name: "Audit", price: amount, every: "once" })] });
    await card((await pay(s, { way: "card" })).data.url, "4242424242424242");
    assert.equal(await check(s), "paid");
    k.number = String((await get(`invoices?company_id=eq.${k.id}&select=number`))[0].number);
    return k;
  }

  test(`${app}: every invoice and payment is there once, with its tax, and paid`, async () => {
    const b = await books();
    const ours = await get(`invoices?workspace_id=eq.${ws}&status=neq.void&select=number,amount,tax&order=number`);
    const mine = new Set(ours.map((i) => String(i.number)));
    assert.deepEqual(b.of.Invoice.filter((i) => mine.has(no(i))).map((i) => [no(i), total(i)]).sort(), ours.map((i) => [String(i.number), i.amount]).sort());
    assert.ok(ours.some((i) => i.tax > 0));
    assert.deepEqual((await items("&kind=in.(invoice,payment)")).filter((x) => x.note), []);
    const before = await count("Invoice");
    const again = await sync();
    assert.deepEqual([again.sent, again.failed, again.later], [0, 0, 0]);
    assert.equal(await count("Invoice"), before, "a second run adds nothing");
    assert.equal((await books()).overwritten, 0);
  });

  test(`${app}: an answer that got lost never makes anything twice`, async () => {
    const was = [await count("Invoice"), await count("Payment")];
    const k = await once();
    for (const tool of ["CREATE_INVOICE", "CREATE_PAYMENT"]) {
      await books({ set: { lose: tool } });
      assert.equal((await sync()).later, 1, tool);
      const [w] = await items(`&company_id=eq.${k.id}&state=eq.waiting&tries=eq.1`);
      assert.match(w.note, /is not answering$/);
    }
    assert.equal((await sync()).later, 0);
    assert.deepEqual([await count("Invoice"), await count("Payment")], [was[0] + 1, was[1] + 1]);
    assert.deepEqual((await items(`&company_id=eq.${k.id}`)).map((x) => x.state), ["sent", "sent"]);
  });

  test(`${app}: their own invoice with our number is left alone`, async () => {
    const next = String(Math.max(...(await get(`invoices?workspace_id=eq.${ws}&select=number`)).map((i) => i.number)) + 1);
    await books({ add: { Invoice: [app === "xero" ? { InvoiceID: "theirs", Type: "ACCREC", InvoiceNumber: next, Total: 5, Date: start, Status: "AUTHORISED", Reference: "" } : { Id: "9001", SyncToken: "0", DocNumber: next, TotalAmt: 5, TxnDate: start, PrivateNote: "" }] } });
    const k = await once();
    assert.equal(k.number, next);
    await sync();
    const b = await books();
    assert.deepEqual(b.of.Invoice.filter((i) => no(i).startsWith(next)).map((i) => [no(i), total(i)]), [[next, 500], [`${next}-F`, 70000]]);
    assert.equal(b.overwritten, 0);
    assert.equal((await items(`&company_id=eq.${k.id}&kind=eq.invoice`))[0].remote_number, `${next}-F`);
  });

  test(`${app}: two customers fit, and a person picks`, async () => {
    const k = await once();
    const { email } = (await get(`contacts?id=eq.${k.who}&select=email`))[0];
    await books({ add: app === "xero" ? { Contact: ["One", "Two"].map((n) => ({ ContactID: `${n}-${k.id}`, Name: `${n} ${k.id}`, EmailAddress: email, ContactStatus: "ACTIVE" })) } : { Customer: ["One", "Two"].map((n) => ({ Id: `${n}-${k.id}`, SyncToken: "0", DisplayName: `${n} ${k.id}`, PrimaryEmailAddr: { Address: email }, Active: true })) } });
    await sync();
    const [w] = await items(`&company_id=eq.${k.id}&kind=eq.invoice`);
    assert.deepEqual([w.state, w.need], ["needs", "client"]);
    const { data: home } = await rpc(ana, "home", { p_ws: ws });
    assert.equal(home.needs.find((n) => n.kind === "books").count, 1);
    assert.equal((await step("client", { company: k.id, remote: "nobody" })).data.error, "This customer is not available any more");
    await ok("client", { company: k.id, remote: `Two-${k.id}`, wait: true });
    await sync();
    const mine = (await books()).of.Invoice.find((i) => no(i) === k.number);
    assert.equal(mine.Contact?.ContactID ?? mine.CustomerRef.value, `Two-${k.id}`);
    assert.ok(!(await rpc(ana, "home", { p_ws: ws })).data.needs.some((n) => n.kind === "books"));
  });

  test(`${app}: a no is shown in the app's own words, and can be tried again or skipped`, async () => {
    const why = "The document date cannot be before the period lock date.";
    const refused = async () => {
      const k = await once();
      await books({ set: { refuse: { tool: "CREATE_INVOICE", message: why } } });
      await sync();
      assert.deepEqual((await items("&state=eq.failed")).map((x) => [x.company_id, x.kind, x.note]), [[k.id, "invoice", why]]);
      return k;
    };
    const states = async (k) => (await items(`&company_id=eq.${k.id}`)).map((x) => x.state);
    const k = await refused();
    assert.deepEqual((await states(k)).sort(), ["failed", "waiting"], "its payment waits for it");
    await ok("retry", { wait: true });
    assert.deepEqual(await states(k), ["sent", "sent"]);
    // Its payment is left out with it, and what that payment brings isn't counted later on.
    const l = await refused();
    await ok("skip", { ids: (await items("&state=eq.failed")).map((x) => x.id) });
    assert.deepEqual(await states(l), ["skipped", "skipped"]);
  });

  test(`${app}: one paid by hand goes to the bank account, and a cancelled one is settled`, async () => {
    const bankName = (await books()).of.Account[0].Name;
    const was = (await books()).balances[bankName];
    const [a, b] = await Promise.all([client(), client()]);
    const made = [];
    for (const k of [a, b]) {
      const s = (await api(ana, "POST", "sales?select=id,token", { workspace_id: ws, company_id: k.id, contact_id: k.who, lines: [line({ name: "Website", price: 120000, every: "once" })], tax_bp: 825 })).data[0];
      assert.ok((await rpc(ana, "sale_send", { p_id: s.id })).ok);
      made.push(s);
    }
    await sync();
    const paidBy = await rpc(ana, "sale_record", { p_id: made[0].id, p_what: "check" });
    assert.ok(paidBy.ok, JSON.stringify(paidBy.data));
    assert.ok((await rpc(ana, "sale_cancel", { p_id: made[1].id })).ok);
    await sync();
    const now = await books();
    assert.equal(now.balances[bankName] - was, 129900);
    // Recorded by mistake: taken back there too, and then recorded again on the right invoice.
    const [{ id: first }] = await get(`invoices?company_id=eq.${a.id}&select=id`);
    assert.ok((await rpc(ana, "invoice_undo", { p_id: first })).ok);
    await sync();
    assert.equal((await books()).balances[bankName], was);
    for (const undo of [true, false]) {
      assert.ok((await rpc(ana, "sale_record", { p_id: made[0].id, p_what: "cash" })).ok);
      // Undone before it was sent, it never gets there.
      if (undo) assert.ok((await rpc(ana, "invoice_undo", { p_id: first })).ok);
      await sync();
      assert.equal((await books()).balances[bankName], was + (undo ? 0 : 129900));
    }
    const { number } = (await get(`invoices?company_id=eq.${b.id}&select=number`))[0];
    const mine = now.of.Invoice.find((i) => no(i) === String(number));
    if (app === "xero") assert.equal(mine.Status, "VOIDED");
    else {
      assert.equal(now.of.CreditMemo.at(-1).TotalAmt, 1299);
      assert.equal(now.of.Payment.at(-1).TotalAmt, 0);
      assert.deepEqual(now.of.Payment.at(-1).Line.map((l) => l.LinkedTxn[0].TxnType), ["Invoice", "CreditMemo"]);
    }
  });

  test(`${app}: refunds, a dispute, a returned payment and payouts end with the Stripe account at zero`, async () => {
    const [k, d] = [await once(80000), await once(60000)];
    const [p] = (await api(admin, "GET", `payments?company_id=eq.${k.id}&select=id,intent`)).data;
    const disputed = await intentOf(d);
    await sync();
    const refund = await post("/api/billing", { refund: { id: crypto.randomUUID(), payment: p.id, amount: 30000 } }, ana);
    assert.equal(refund.data.state, "done", JSON.stringify(refund.data));
    await fake({ dispute: disputed });
    if (app === "xero") {
      // A bank takes its payment back weeks later.
      const back = await intentOf(c.back);
      await fake({ bank: back, end: "returned" });
      await settled(async () => (await api(admin, "GET", `payments?intent=eq.${back}&select=state`)).data[0].state !== "paid", "the bank took it back");
    }
    await sync();
    assert.deepEqual((await items("&state=neq.sent&state=neq.skipped")).map((x) => [x.kind, x.state, x.note]), []);
    if (app === "xero") assert.deepEqual((await items("&kind=eq.unpay&by_hand=is.false")).map((x) => [x.state, x.amount]), [["sent", 90000]]);
    assert.ok((await stripe()) > 0);

    // The first payout Stripe sends by itself.
    await fake({ payout: account });
    await sync();
    assert.equal(await stripe(), 0, "everything reached the bank, and the fees are booked");
    const [b] = await get(`books?workspace_id=eq.${ws}&select=off_by,checked_at`);
    assert.equal(b.off_by, 0);
    const n = [await count("Invoice"), await count("Payment"), (await items()).length];
    assert.equal((await sync()).sent, 0);
    assert.deepEqual([await count("Invoice"), await count("Payment"), (await items()).length], n);

    // The dispute is won: the money returns, and goes out with a payout that fails and is sent again.
    await fake({ dispute: disputed, end: "won" });
    const second = await fake({ payout: account });
    await sync();
    assert.equal(await stripe(), 0);
    await fake({ payoutFails: second.id });
    await sync();
    assert.equal(await stripe(), 60000);
    assert.equal((await get(`books?workspace_id=eq.${ws}&select=off_by`))[0].off_by, 0);
    await fake({ payout: account, amount: 60000 });
    await sync();
    assert.equal(await stripe(), 0);

    // Part of a payment is taken out by hand, and Stripe's own next payout lists that payment again: its fee is there once.
    await once();
    await sync();
    await fake({ payout: account, amount: 10000 });
    await sync();
    assert.equal(await stripe(), 70000 - 2060 - 10000);
    await fake({ payout: account });
    await sync();
    assert.equal(await stripe(), 0);
    assert.equal((await get(`books?workspace_id=eq.${ws}&select=off_by`))[0].off_by, 0);
  });

  test(`${app}: a change by hand in the books shows as a difference`, async () => {
    const book = await books();
    const { Id, AccountID } = book.of.Account.find((a) => a.Name === "Stripe");
    await books({ add: app === "xero" ? { BankTransaction: [{ BankTransactionID: "x", Type: "SPEND", BankAccountID: AccountID, Total: 12.5, Date: start }] } : { Purchase: [{ Id: "9100", SyncToken: "0", AccountRef: { value: Id }, TotalAmt: 12.5, TxnDate: start }] } });
    await sync();
    assert.equal((await get(`books?workspace_id=eq.${ws}&select=off_by`))[0].off_by, -1250);
    assert.equal((await rpc(ana, "home", { p_ws: ws })).data.needs.find((n) => n.kind === "books").off, true);
  });

  test(`${app}: nothing is sent while it's paused`, async () => {
    await ok("switch", { active: false });
    const k = await once();
    assert.equal((await ok("send", { wait: true })).sent, 0);
    assert.equal((await items(`&company_id=eq.${k.id}`)).length, 0);
    await ok("switch", { active: true, wait: true });
    await sync();
    assert.equal((await items(`&company_id=eq.${k.id}&state=eq.sent`)).length, 2);
  });
}

/** Signs in to another company of theirs. */
async function company(kind) {
  await ok("disconnect");
  await composio({ ws, kind });
  const { url } = await ok("connect", { provider: "quickbooks" });
  const back = new URL((await fetch(url, { method: "POST", redirect: "manual", body: new URLSearchParams({ how: "ok" }) })).headers.get("location"));
  const { account: id } = (await api(admin, "GET", `accounting_attempts?workspace_id=eq.${ws}&select=account`)).data[0];
  await composio({ account: id, name: `Company ${kind}` });
  await ok("finish", { attempt: back.searchParams.get("accounting") });
}

test("another company gets nothing until it's set up, and one in another currency can't be", async () => {
  const was = (await items()).length;
  await company("eur");
  assert.equal((await ok("send", { wait: true })).sent, 0);
  const o = await ok("options");
  assert.equal((await step("save", { start_on: start, income: o.income[0].id, fees: o.fees[0].id, bank: o.banks[0].id, manual: o.banks[0].id, clearing: "new", taxes: {} })).data.error, "The books are in EUR, and this agency bills in USD");
  assert.equal((await items()).length, was);
});

test("QuickBooks outside the United States wants a code for no tax too, and one without services gets one", async () => {
  await company("gb");
  const o = await ok("options");
  assert.deepEqual(o.rates, [0, 825]);
  await setUp({ taxes: { 0: o.taxes.find((t) => t.name === "No VAT").id, 825: o.taxes.find((t) => t.name.startsWith("20")).id } });
  await sync();
  assert.deepEqual((await items("&state=neq.sent")).map((x) => [x.kind, x.state, x.note]), []);
  await company("empty");
  assert.deepEqual((await ok("options")).income, [{ id: "new", name: "New item: Services" }]);
  await setUp({ income: "new" });
  await sync();
  assert.deepEqual((await books()).of.Item.map((x) => x.Name), ["Services"]);
  assert.deepEqual((await items("&state=neq.sent")).map((x) => [x.kind, x.state, x.note]), []);
});

test("the owner sets it up, admins keep it going, and members see nothing of it", async () => {
  const [kim, lee] = await Promise.all([person("kim"), person("lee")]);
  for (const [who, role] of [[kim, "admin"], [lee, "member"]]) {
    const { data: token } = await rpc(ana, "invite_create", { p_ws: ws, p_email: who.email, p_role: role });
    assert.ok((await rpc(who, "invite_accept", { p_token: token })).ok);
  }
  for (const s of ["options", "save", "switch"]) assert.match((await step(s, {}, kim)).data.error, /Only the owner/, s);
  await ok("send", { wait: true }, kim);
  for (const s of ["send", "retry", "skip", "client", "options"]) assert.ok((await step(s, {}, lee)).data.error, s);
  assert.ok((await api(kim, "GET", "book_items?select=id&limit=1")).data.length);
  for (const t of ["books", "book_items", "book_clients"]) assert.deepEqual((await api(lee, "GET", `${t}?select=*`)).data, [], t);
  assert.ok(!(await rpc(lee, "home", { p_ws: ws })).data.needs.some((n) => n.kind === "books"));
});

test("an invoice brought back after it was skipped brings its payment", async () => {
  const k = await client();
  const s = await signed(k, { lines: [line({ name: "Audit", price: 50000, every: "once" })] });
  await card((await pay(s, { way: "card" })).data.url, "4242424242424242");
  assert.equal(await check(s), "paid");
  await composio({ ws, set: { refuse: { tool: "CREATE_INVOICE", message: "Period locked" } } });
  await sync();
  const mine = async () => (await items(`&company_id=eq.${k.id}`)).map((x) => [x.kind, x.state]).sort();
  const [bad] = await items(`&company_id=eq.${k.id}&kind=eq.invoice`);
  await ok("skip", { ids: [bad.id] });
  assert.deepEqual(await mine(), [["invoice", "skipped"], ["payment", "skipped"]]);
  await ok("retry", { ids: [bad.id], wait: true });
  await sync();
  assert.deepEqual(await mine(), [["invoice", "sent"], ["payment", "sent"]]);
});

test("a month with two tax rates goes with each, and one on hold waits for the owner", async () => {
  const k = await client();
  for (const more of [{ lines: [line({ name: "SEO", price: 120000 })] }, { lines: [line({ name: "Hosting", price: 20000 })], tax_bp: 825 }]) {
    const s = await signed(k, more);
    const { data } = await pay(s, { way: "card" });
    if (data.state === "go") await card(data.url, "4242424242424242");
    assert.equal(await check(s), "paid");
  }
  const [{ next_on }] = await get(`billing?company_id=eq.${k.id}&select=next_on`);
  assert.ok((await job(`${next_on}T15:00:00Z`)).ok);
  const [i] = await get(`invoices?company_id=eq.${k.id}&quote_id=is.null&select=id,number,amount,tax,status`);
  assert.deepEqual([i.amount, i.tax, i.status], [141650, 1650, "paid"]);
  const hold = (status) => api(admin, "PATCH", `invoices?id=eq.${i.id}`, { status, paid_at: status === "paid" ? new Date().toISOString() : null });
  assert.ok((await hold("held")).ok);
  await sync();
  const of = () => items(`&company_id=eq.${k.id}&kind=eq.invoice&ref=eq.${i.id}`);
  assert.deepEqual(await of(), [], "not before the owner decided");
  assert.ok((await hold("paid")).ok);
  await sync();
  const [x] = await of();
  assert.deepEqual([x.state, x.note], ["sent", null]);
  const sent = (await books()).of.Invoice.find((y) => y.DocNumber === String(i.number)) ?? (await composio({ ws })).books.flatMap((b) => b.of.Invoice ?? []).find((y) => y.DocNumber === String(i.number));
  assert.equal(sent.TotalAmt, 1416.5);
  assert.deepEqual(sent.Line.map((l) => l.SalesItemLineDetail.TaxCodeRef.value), ["NON", "TAX"]);
});

/** Signs in to the practice company `name`, which shows the name `called`. */
async function signInTo(name, called) {
  await composio({ ws, kind: "us" });
  const { url } = await ok("connect", { provider: "quickbooks" });
  const back = new URL((await fetch(url, { method: "POST", redirect: "manual", body: new URLSearchParams({ how: "ok" }) })).headers.get("location"));
  const { account: id } = (await api(admin, "GET", `accounting_attempts?workspace_id=eq.${ws}&select=account`)).data[0];
  await composio({ account: id, name, called });
  await ok("finish", { attempt: back.searchParams.get("accounting") });
}
const sizes = (b) => ["Invoice", "Payment", "RefundReceipt", "SalesReceipt", "Purchase", "Deposit", "Transfer", "CreditMemo"].map((k) => (b.of[k] ?? []).length);

test("a renamed company is the same one, and one of the same name is another", async () => {
  await signInTo("one", "Bright Books");
  await setUp();
  await sync();
  const all = async () => (await composio({ ws })).books;
  const at = (await all()).length - 1;
  const one = async () => sizes((await all())[at]);
  const had = await one();
  assert.ok(had[0] > 3 && had[1] > 3 && had[6] > 0, String(had));
  await signInTo("one", "Brighter Books");
  const [b] = await get(`books?workspace_id=eq.${ws}&select=company_name`);
  assert.equal(b.company_name, "Brighter Books");
  assert.equal((await sync()).sent, 0);
  assert.deepEqual(await one(), had);
  // Another company with that name gets nothing until it's set up, and then everything once.
  await signInTo("two", "Brighter Books");
  const [link] = await get(`accounting_connections?workspace_id=eq.${ws}&select=company_id`);
  assert.match(link.company_id, /^qb-/);
  assert.equal((await ok("send", { wait: true })).sent, 0);
  await setUp();
  await sync();
  assert.deepEqual(sizes((await all()).at(-1)), had);
  await ok("check");
  assert.equal((await get(`accounting_connections?workspace_id=eq.${ws}&select=status`))[0].status, "connected");
  // Back to the first one, which has to be set up again: what was sent there is found, and nothing goes twice.
  await signInTo("one", "Brighter Books");
  assert.equal((await ok("send", { wait: true })).sent, 0);
  await setUp({ clearing: (await ok("options")).banks.find((x) => x.name === "Stripe").id });
  await sync();
  assert.deepEqual(await one(), had);
  assert.deepEqual((await items("&state=neq.sent")).map((x) => [x.kind, x.state, x.note]), []);
});
