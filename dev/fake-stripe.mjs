// A stand-in for Stripe on one computer, for trying payments without an account: npm run stripe. It remembers accounts,
// payment pages, cards and charges, shows a payment page, and tells the app about each payment twice, as Stripe may.
// Every request goes past Stripe's own stripe-mock first (dev/compose.yml), which refuses anything the real API would.
// Banks: any of the three pays and then waits, as a real one does. The tests, or dev/bank.mjs, say how it ends.
// Cards: 4242 4242 4242 4242 pays, 4000 0000 0000 9995 has no money, 4000 0025 0000 3155 needs the bank's approval.
import { createServer } from "node:http";
import { createHmac, randomBytes } from "node:crypto";

const PORT = Number(new URL(process.env.STRIPE_API ?? "http://127.0.0.1:12112").port);
const APP = process.env.APP ?? "http://127.0.0.1:3000";
const SECRET = process.env.STRIPE_WEBHOOK_SECRET ?? "whsec_local";
const self = `http://127.0.0.1:${PORT}`;
const id = (kind) => `${kind}_${randomBytes(10).toString("hex")}`;
const now = () => Math.floor(Date.now() / 1000);
const all = { account: {}, session: {}, intent: {}, setup: {}, method: {}, charge: {}, move: {}, payout: {}, refund: {},
  // Our own side: what agencies pay us (src/lib/server/plan.ts).
  customer: {}, price: {}, sub: {}, portal: {} };
const done = new Map(); // idempotency key: what was asked and answered
const test = { broken: false, refunds: null, gone: new Set(), hold: false, held: [], saved: null, log: [] };

/** a[b][0][c]=1 as an object. */
function read(text) {
  const out = {};
  for (const [k, v] of new URLSearchParams(text)) {
    const path = k.split(/\[|\]\[|\]/).filter(Boolean);
    let at = out;
    path.slice(0, -1).forEach((p) => (at = at[p] ??= {}));
    at[path.at(-1)] = v;
  }
  return out;
}
class Refuse extends Error {
  constructor(status, error) {
    super(error.message);
    this.status = status;
    this.body = { error };
  }
}
const missing = (what) => new Refuse(404, { type: "invalid_request_error", code: "resource_missing", message: `No such ${what}` });

/** A line on an account's own list at Stripe, as every movement of money gets one. */
function move(account, type, amount, fee, source) {
  const m = { id: id("txn"), object: "balance_transaction", account, type, amount, fee, net: amount - fee, currency: "usd", created: now(), source, payout: null };
  return (all.move[m.id] = m);
}
const feeOf = (c) => (c.payment_method_details.us_bank_account ? Math.min(500, Math.round(c.amount * 0.008)) : Math.round(c.amount * 0.029) + 30);
/** Sends what's there to the agency's bank. By hand, an amount, and Stripe doesn't say what is in it. */
function payOut(account, amount) {
  const mine = Object.values(all.move).filter((m) => m.account === account && !m.payout && !m.type.startsWith("payout"));
  const p = { id: id("po"), object: "payout", account, amount: amount ?? Object.values(all.move).filter((m) => m.account === account).reduce((n, m) => n + m.net, 0), currency: "usd", automatic: amount === undefined, status: "paid", arrival_date: now(), created: now() };
  if (p.automatic) for (const m of mine) m.payout = p.id;
  move(account, "payout", -p.amount, 0, p.id);
  return (all.payout[p.id] = p);
}

async function tell(type, object, account) {
  const send = async () => {
    const body = JSON.stringify({ id: id("evt"), object: "event", type, account, livemode: false, created: now(), api_version: "2026-12-16.endive", data: { object } });
    const t = now();
    const sign = createHmac("sha256", SECRET).update(`${t}.${body}`).digest("hex");
    for (let i = 0; i < 2; i++) {
      const res = await fetch(`${APP}/api/stripe/webhook`, { method: "POST", headers: { "Content-Type": "application/json", "Stripe-Signature": `t=${t},v1=${sign}` }, body }).catch((e) => ({ status: e.message }));
      test.log.push({ type, status: res.status });
    }
  };
  if (test.hold) test.held.push(send);
  else await send();
}

const CARDS = { 4242: ["visa", null], 9995: ["visa", "insufficient_funds"], 3155: ["mastercard", "authentication_required"], 4444: ["mastercard", null] };
function charge(pi, method) {
  pi.status = "succeeded";
  pi.amount_received = pi.amount;
  pi.payment_method = method.id;
  const bank = method.type === "us_bank_account";
  // A bank takes days. The money isn't there until bankEnds says so.
  if (bank) [pi.status, pi.amount_received] = ["processing", 0];
  const c = { id: id("ch"), object: "charge", created: now(), amount: pi.amount, amount_refunded: 0, payment_intent: pi.id, receipt_url: `${self}/receipt/${pi.id}`, payment_method_details: bank ? { type: method.type, us_bank_account: method.us_bank_account } : { type: "card", card: method.card } };
  all.charge[c.id] = c;
  pi.latest_charge = c.id;
  if (!bank) move(pi.account, "charge", c.amount, feeOf(c), c.id);
}
const saveCard = (digits) => {
  const m = { id: id("pm"), object: "payment_method", type: "card", card: { brand: CARDS[digits][0], last4: digits, exp_month: 12, exp_year: new Date().getFullYear() + 3 } };
  return (all.method[m.id] = m);
};
const saveBank = (name) => {
  const m = { id: id("pm"), object: "payment_method", type: "us_bank_account", us_bank_account: { bank_name: name, last4: "6789", account_type: "checking" } };
  return (all.method[m.id] = m);
};
/** How a bank payment ends: paid, failed with a code, or returned after it was paid. */
async function bankEnds(k, end, code) {
  const pi = all.intent[k];
  if (end === "paid") {
    [pi.status, pi.amount_received] = ["succeeded", pi.amount];
    move(pi.account, "payment", pi.amount, feeOf(all.charge[pi.latest_charge]), pi.latest_charge);
    await tell("payment_intent.succeeded", pi, pi.account);
    const cs = Object.values(all.session).find((x) => x.payment_intent === k);
    if (cs) {
      cs.payment_status = "paid";
      await tell("checkout.session.async_payment_succeeded", cs, cs.account);
    }
  } else if (end === "failed") {
    pi.last_payment_error = { type: "card_error", code, message: "The payment failed.", payment_method: all.method[pi.payment_method] };
    [pi.status, pi.payment_method] = ["requires_payment_method", null];
    await tell("payment_intent.payment_failed", pi, pi.account);
  } else {
    if (end !== "asked") move(pi.account, "payment_failure_refund", -pi.amount, 400, { id: id("pyr"), object: "refund", payment_intent: k });
    await tell("charge.dispute.created", { id: id("dp"), object: "dispute", payment_intent: k, charge: pi.latest_charge, amount: pi.amount, reason: code, status: end === "asked" ? "warning_needs_response" : "lost" }, pi.account);
  }
}
const newIntent = (p, account) => {
  const pi = { id: id("pi"), object: "payment_intent", account, status: "requires_payment_method", amount: Number(p.amount), amount_received: 0, currency: p.currency, customer: p.customer ?? null, metadata: p.metadata ?? {}, description: p.description ?? null, receipt_email: p.receipt_email ?? null, created: now(), latest_charge: null, last_payment_error: null };
  return (all.intent[pi.id] = pi);
};

/** A client the agency deleted in its own Stripe account. */
const known = (p) => { if (test.gone.has(p.customer)) throw new Refuse(404, { type: "invalid_request_error", code: "resource_missing", param: "customer", message: `No such customer: '${p.customer}'` }); };
const list = (data, url) => ({ object: "list", data, has_more: false, url });
const api = {
  "POST /v1/accounts": (p) => (([a] = [{ id: id("acct"), object: "account", charges_enabled: false, details_submitted: false, country: p.country, capabilities: {}, metadata: p.metadata }]) => (all.account[a.id] = a))(),
  "GET /v1/accounts/:id": (p, k) => all.account[k] ?? missing("account"),
  "POST /v1/accounts/:id/capabilities/us_bank_account_ach_payments": (_p, k) => ((all.account[k].capabilities.us_bank_account_ach_payments = "active"), { id: "us_bank_account_ach_payments", object: "capability", account: k, requested: true, status: "active" }),
  "POST /v1/account_links": (p) => ({ object: "account_link", url: `${self}/setup/${p.account}?back=${encodeURIComponent(p.return_url)}` }),
  "POST /v1/checkout/sessions": (p, _k, account) => {
    known(p);
    const cs = { id: id("cs"), object: "checkout.session", account, mode: p.mode, status: "open", payment_status: "unpaid", url: null, metadata: p.metadata, customer: p.customer ?? null, email: p.customer_email, payment_intent: null, setup_intent: null, asked: p, cancel_url: p.cancel_url, success_url: p.success_url };
    cs.url = `${self}/pay/${cs.id}`;
    return (all.session[cs.id] = cs);
  },
  "GET /v1/checkout/sessions/:id": (_p, k) => all.session[k] ?? missing("session"),
  "POST /v1/checkout/sessions/:id/expire": (_p, k) => {
    const cs = all.session[k];
    if (cs?.status !== "open") throw new Refuse(400, { type: "invalid_request_error", message: "Only open sessions can be expired" });
    cs.status = "expired";
    void tell("checkout.session.expired", cs, cs.account);
    return cs;
  },
  "POST /v1/payment_intents": (p, _k, account) => {
    known(p);
    const pi = newIntent(p, account);
    const code = test.saved;
    if (code) {
      const bank = all.method[p.payment_method]?.type === "us_bank_account";
      pi.last_payment_error = bank ? { code, payment_method: all.method[p.payment_method] } : { code: "card_declined", decline_code: code };
      void tell("payment_intent.payment_failed", pi, account);
      if (bank) throw new Refuse(402, { type: "card_error", code, message: "The payment failed.", payment_intent: pi });
      throw new Refuse(402, { type: "card_error", code: code === "authentication_required" ? code : "card_declined", decline_code: code, message: "Your card was declined.", payment_intent: pi });
    }
    charge(pi, all.method[p.payment_method] ?? missing("payment_method"));
    setTimeout(() => void tell(`payment_intent.${pi.status}`, pi, account), 50);
    return pi;
  },
  "GET /v1/payment_intents": (p, _k, account) => (known(p), list(Object.values(all.intent).filter((x) => x.customer === p.customer && x.account === account && x.created >= Number(p.created?.gte ?? 0)).reverse(), "/v1/payment_intents")),
  "GET /v1/payment_intents/:id": (_p, k, account) => {
    const pi = all.intent[k];
    if (!pi || pi.account !== account) return missing("payment_intent");
    return { ...pi, latest_charge: all.charge[pi.latest_charge] ?? null };
  },
  "POST /v1/refunds": (p, _k, account) => {
    if (test.refunds === "never") throw new Refuse(500, { type: "api_error", message: "Lost the question" });
    const c = all.charge[all.intent[p.payment_intent]?.latest_charge];
    if (!c) return missing("payment_intent");
    if (Number(p.amount) > c.amount - c.amount_refunded) throw new Refuse(400, { type: "invalid_request_error", code: "charge_already_refunded", message: "Refund amount is greater than unrefunded amount on charge" });
    c.amount_refunded += Number(p.amount);
    setTimeout(() => void tell("charge.refunded", c, account), 50);
    const r = { id: id("re"), object: "refund", account, status: "succeeded", amount: Number(p.amount), payment_intent: p.payment_intent, metadata: p.metadata };
    move(account, "refund", -Number(p.amount), 0, { id: r.id, object: "refund", payment_intent: p.payment_intent });
    return (all.refund[r.id] = r);
  },
  "GET /v1/refunds": (p, _k, account) => list(Object.values(all.refund).filter((x) => x.account === account && x.payment_intent === p.payment_intent).reverse(), "/v1/refunds"),
  "GET /v1/balance_transactions": (p, _k, account) => {
    const rows = Object.values(all.move).filter((m) => m.account === account && (!p.payout || m.payout === p.payout) && m.created >= Number(p.created?.gte ?? 0)).reverse();
    return { object: "list", data: rows.map((m) => ({ ...m, source: typeof m.source === "string" && all.charge[m.source] ? all.charge[m.source] : m.source })), has_more: false, url: "/v1/balance_transactions" };
  },
  "GET /v1/payouts": (p, _k, account) => ({ object: "list", data: Object.values(all.payout).filter((x) => x.account === account && x.created >= Number(p.created?.gte ?? 0)).reverse(), has_more: false, url: "/v1/payouts" }),
  "POST /v1/customers": (p) => { const c = { id: id("cus"), object: "customer", email: p.email, name: p.name, metadata: p.metadata ?? {}, card: null }; return (all.customer[c.id] = c); },
  "GET /v1/prices": (p) => list(Object.values(all.price).filter((x) => Object.values(p.lookup_keys ?? {}).includes(x.lookup_key)), "/v1/prices"),
  "POST /v1/prices": (p) => { const x = { id: id("price"), object: "price", active: true, currency: p.currency, unit_amount: Number(p.unit_amount), recurring: p.recurring, lookup_key: p.lookup_key, metadata: p.metadata ?? {}, name: p.product_data.name }; return (all.price[x.id] = x); },
  "GET /v1/checkout/sessions": (p, _k, account) => list(Object.values(all.session).filter((x) => x.account === account && x.customer === p.customer && (!p.status || x.status === p.status)), "/v1/checkout/sessions"),
  "GET /v1/subscriptions": (p) => list(Object.values(all.sub).filter((x) => x.customer === p.customer && (!p.status || p.status === "all" || x.status === p.status)).reverse(), "/v1/subscriptions"),
  "POST /v1/subscriptions/:id": (p, k) => {
    const x = all.sub[k];
    if (!x) return missing("subscription");
    if (p.payment_behavior === "error_if_incomplete" && test.saved) throw new Refuse(402, { type: "card_error", code: "card_declined", decline_code: test.saved, message: "Your card was declined." });
    if (p.items) x.items.data[0].price = all.price[p.items[0].price];
    if (p.cancel_at_period_end) x.cancel_at_period_end = p.cancel_at_period_end === "true";
    x.asked = p;
    return x;
  },
  "DELETE /v1/subscriptions/:id": (_p, k) => Object.assign(all.sub[k] ?? missing("subscription"), { status: "canceled" }),
  "GET /v1/billing_portal/configurations": () => list(Object.values(all.portal), "/v1/billing_portal/configurations"),
  "POST /v1/billing_portal/configurations": (p) => { const x = { id: id("bpc"), object: "billing_portal.configuration", active: true, metadata: p.metadata, features: p.features }; return (all.portal[x.id] = x); },
  "POST /v1/billing_portal/sessions": (p) => ({ id: id("bps"), object: "billing_portal.session", customer: p.customer, url: `${self}/portal/${p.customer}?back=${encodeURIComponent(p.return_url)}` }),
  "GET /v1/setup_intents/:id": (_p, k) => (all.setup[k] ? { ...all.setup[k], payment_method: all.method[all.setup[k].payment_method] } : missing("setup_intent")),
};

const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);
const page = (title, body) => `<!doctype html><meta name="viewport" content="width=device-width"><title>${title}</title><style>body{font:16px system-ui;max-width:380px;margin:12vh auto;padding:0 20px;color:#30313d}button{width:100%;padding:12px;border:0;border-radius:6px;background:#635bff;color:#fff;font:inherit;margin-top:12px}input{width:100%;box-sizing:border-box;padding:12px;font:inherit;border:1px solid #ccc;border-radius:6px}small{color:#6d6e78}.bad{color:#c00}</style><small>Test payment page, no real money</small><h1>${title}</h1>${body}`;

/** The payment page's own button. */
async function press(cs, form) {
  const bank = cs.asked.allowed_payment_method_types?.[0] === "us_bank_account";
  const digits = String(form.card ?? "").replace(/\D/g, "").slice(-4);
  const [, refuse] = bank ? [] : CARDS[digits] ?? [null, "incorrect_number"];
  const p = cs.asked;
  if (refuse && !(refuse === "authentication_required" && form.approve)) {
    if (refuse === "authentication_required") return "approve";
    if (cs.mode === "subscription") return refuse;
    const pi = cs.mode === "payment" ? ((cs.failed ??= newIntent({ ...p.payment_intent_data, amount: p.line_items[0].price_data.unit_amount, currency: p.line_items[0].price_data.currency }, cs.account).id), all.intent[cs.failed]) : null;
    if (pi) {
      pi.last_payment_error = { code: "card_declined", decline_code: refuse };
      await tell("payment_intent.payment_failed", pi, cs.account);
    }
    return refuse;
  }
  if (cs.mode === "subscription") {
    const ends = Number(p.subscription_data?.trial_end ?? 0) || now() + 30 * 86400;
    const x = { id: id("sub"), object: "subscription", customer: cs.customer, status: p.subscription_data?.trial_end ? "trialing" : "active", cancel_at_period_end: false, cancel_at: null, metadata: p.subscription_data?.metadata ?? {}, items: { object: "list", data: [{ id: id("si"), object: "subscription_item", current_period_end: ends, price: all.price[p.line_items[0].price] }] } };
    all.sub[x.id] = x;
    [cs.status, cs.payment_status] = ["complete", "paid"];
    return null;
  }
  const method = bank ? saveBank(form.bank) : saveCard(digits);
  cs.customer ??= id("cus");
  cs.status = "complete";
  if (cs.mode === "setup") {
    const si = { id: id("seti"), object: "setup_intent", status: "succeeded", customer: cs.customer, payment_method: method.id, metadata: p.setup_intent_data.metadata };
    all.setup[si.id] = si;
    cs.setup_intent = si.id;
    cs.payment_status = "no_payment_required";
  } else {
    const pi = cs.failed ? all.intent[cs.failed] : newIntent({ ...p.payment_intent_data, amount: p.line_items[0].price_data.unit_amount, currency: p.line_items[0].price_data.currency }, cs.account);
    pi.customer = cs.customer;
    charge(pi, method);
    cs.payment_intent = pi.id;
    cs.payment_status = bank ? "unpaid" : "paid";
    void tell(`payment_intent.${pi.status}`, pi, cs.account);
  }
  void tell("checkout.session.completed", cs, cs.account);
  return null;
}

createServer(async (req, res) => {
  const url = new URL(req.url, self);
  let body = "";
  for await (const part of req) body += part;
  const json = (status, x) => res.writeHead(status, { "Content-Type": "application/json", "Request-Id": id("req") }).end(JSON.stringify(x));
  const html = (x) => res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" }).end(x);
  const [, first, key] = url.pathname.split("/");
  try {
    // For the tests: what the saved card does next, holding messages back, refunds and disputes, and what was sent.
    if (first === "_test") {
      const t = body ? JSON.parse(body) : {};
      if ("saved" in t) test.saved = t.saved;
      // Stripe takes the charge but its answer never arrives, as when our server or the network stops halfway.
      if ("broken" in t) test.broken = t.broken;
      // The same for refunds: "lost" is made without an answer, "never" isn't made at all.
      if ("refunds" in t) test.refunds = t.refunds;
      if (t.forget) test.gone.add(t.forget);
      // An account that doesn't let us in again.
      if (t.close) delete all.account[t.close];
      if (t.hold === true) test.hold = true;
      if (t.hold === false) {
        test.hold = false;
        for (const send of test.held.splice(0)) await send();
      }
      if (t.refund) {
        const c = all.charge[all.intent[t.refund].latest_charge];
        c.amount_refunded += t.amount;
        move(all.intent[t.refund].account, "refund", -t.amount, 0, { id: id("re"), object: "refund", payment_intent: t.refund });
        await tell("charge.refunded", c, all.intent[t.refund].account);
      }
      if (t.bank) await bankEnds(t.bank, t.end, t.code);
      // A card dispute: the money goes at once, with Stripe's fee, and comes back when it's won.
      if (t.dispute) {
        const pi = all.intent[t.dispute];
        const source = { id: id("dp"), object: "dispute", payment_intent: pi.id };
        if (t.end !== "lost") move(pi.account, "adjustment", t.end === "won" ? pi.amount : -pi.amount, t.end === "won" ? 0 : 1500, source);
        await tell(t.end ? "charge.dispute.closed" : "charge.dispute.created", { ...source, amount: pi.amount, reason: "fraudulent", status: t.end ?? "needs_response" }, pi.account);
      }
      // Money the agency takes at Stripe without us.
      if (t.outside) move(t.outside, "charge", t.amount, 0, { id: id("ch"), object: "charge", payment_intent: id("pi") });
      if (t.payout) return json(200, payOut(t.payout, t.amount));
      if (t.payoutFails) {
        const p = all.payout[t.payoutFails];
        p.status = "failed";
        move(p.account, "payout_failure", p.amount, 0, p.id);
      }
      if (t.capability) all.account[t.capability].capabilities.us_bank_account_ach_payments = t.status;
      // What Stripe does to an agency's own subscription: a refused card, or its end.
      if (t.sub) { const x = Object.values(all.sub).findLast((y) => y.customer === t.sub); Object.assign(x, t.set ?? {}); if (t.ends) x.items.data[0].current_period_end = t.ends; }
      if (t.tell) await tell(t.tell, t.object, t.account);
      return json(200, { log: test.log, intents: Object.values(all.intent), sessions: Object.values(all.session), refunds: Object.values(all.refund), subs: Object.values(all.sub), prices: Object.values(all.price) });
    }
    if (first === "setup") {
      const a = all.account[key];
      if (req.method === "GET") return html(page("Stripe account", `<form method="post"><p>Business details and bank account.</p><button name="ok" value="1">Submit</button></form><form method="post"><button>Leave for later</button></form>`));
      if (read(body).ok) {
        a.charges_enabled = a.details_submitted = true;
        if (a.country === "US") a.capabilities.us_bank_account_ach_payments ??= "active";
        await tell("account.updated", a, a.id);
      }
      return res.writeHead(303, { Location: url.searchParams.get("back") }).end();
    }
    if (first === "pay") {
      const cs = all.session[key];
      if (cs?.status !== "open") return html(page("Payment page closed", ""));
      const form = read(body);
      const why = req.method === "POST" ? await press(cs, form) : "";
      if (why === null) return res.writeHead(303, { Location: cs.success_url }).end();
      const amount = cs.mode !== "payment" ? "Card details" : `${(cs.asked.line_items[0].price_data.unit_amount / 100).toFixed(2)} ${cs.asked.line_items[0].price_data.currency.toUpperCase()}`;
      if (cs.mode === "subscription") {
        const x = all.price[cs.asked.line_items[0].price];
        return html(page(x.name, `<p>${(x.unit_amount / 100).toFixed(2)} USD a month${cs.asked.subscription_data?.trial_end ? ", free until the trial ends" : ""}</p><p>${esc(all.customer[cs.customer]?.email)}</p><form method="post">${why ? `<p class="bad" role="alert">Your card was declined: ${why}</p>` : ""}<label>Card number<input name="card" value="${esc(form.card ?? "4242 4242 4242 4242")}"></label><button>Subscribe</button></form><p><a href="${esc(cs.cancel_url)}">Back</a></p>`));
      }
      if (cs.asked.allowed_payment_method_types?.[0] === "us_bank_account")
        return html(page(cs.mode === "setup" ? "Bank account" : amount, `<p>${esc(cs.asked.line_items?.[0].price_data.product_data.name ?? cs.asked.setup_intent_data?.description)}</p><p>${esc(cs.email)}</p><form method="post">${["First Harbor Bank", "Bayline Bank", "Summit Credit Union"].map((b) => `<button name="bank" value="${b}">${b}</button>`).join("")}</form><p><a href="${esc(cs.cancel_url)}">Back</a></p>`));
      return html(page(amount, `<p>${esc(cs.asked.line_items?.[0].price_data.product_data.name ?? cs.asked.setup_intent_data?.description)}</p><p>${esc(cs.email)}</p><form method="post">${why === "approve" ? `<input type="hidden" name="card" value="${esc(form.card)}"><p>Your bank asks you to approve this.</p><button name="approve" value="1">Approve</button>` : `${why ? `<p class="bad" role="alert">Your card was declined: ${why}</p>` : ""}<label>Card number<input name="card" value="${esc(form.card ?? "4242 4242 4242 4242")}"></label><button>${cs.mode === "setup" ? "Save card" : "Pay"}</button>`}</form><p><a href="${esc(cs.cancel_url)}">Back</a></p>`));
    }
    if (first === "portal") {
      const x = Object.values(all.sub).findLast((y) => y.customer === key);
      if (req.method === "GET") return html(page("Your plan", `<p>${esc(x?.items.data[0].price.name)}</p><form method="post"><button name="cancel" value="1">Cancel plan</button></form><p><a href="${esc(url.searchParams.get("back"))}">Back</a></p>`));
      if (x) x.cancel_at_period_end = true;
      return res.writeHead(303, { Location: url.searchParams.get("back") }).end();
    }
    if (first === "receipt") return html(page("Receipt", `<p>${(all.intent[key].amount / 100).toFixed(2)}</p>`));

    // The API. Stripe's own checker sees the request first.
    const account = req.headers["stripe-account"];
    const strict = await fetch(`http://127.0.0.1:12111${req.url}`, { method: req.method, headers: Object.fromEntries(["authorization", "content-type", "stripe-account", "stripe-version"].flatMap((h) => (req.headers[h] ? [[h, req.headers[h]]] : []))), body: req.method === "POST" ? body : undefined }).catch(() => null);
    if (!strict) console.warn("stripe-mock isn't running, so requests aren't checked: npm run services");
    if (strict && !strict.ok) return json(strict.status, await strict.json());
    const idem = req.headers["idempotency-key"];
    const asked = `${req.url} ${account} ${body}`;
    const before = idem && req.method === "POST" ? done.get(`${account}:${idem}`) : null;
    const lost = (path) => (test.broken && path === "/v1/payment_intents") || (test.refunds === "lost" && path === "/v1/refunds");
    if (before && lost(url.pathname)) return json(500, { error: { type: "api_error", message: "Lost the answer" } });
    if (before) return before.asked === asked ? json(before.status, before.answer) : json(400, { error: { type: "idempotency_error", message: "Keys for idempotent requests can only be used with the same parameters they were first used with." } });
    const parts = url.pathname.split("/");
    const name = Object.keys(api).find((r) => {
      const [m, path] = r.split(" ");
      const want = path.split("/");
      return m === req.method && want.length === parts.length && want.every((w, i) => w === ":id" || w === parts[i]);
    });
    if (!name) return json(404, { error: { type: "invalid_request_error", message: `The stand-in doesn't know ${req.method} ${url.pathname}` } });
    const at = name.split(" ")[1].split("/").indexOf(":id");
    let status = 200;
    let answer;
    try {
      answer = api[name](read(req.method === "GET" ? url.search : body), parts[at], account);
      if (answer instanceof Refuse) throw answer;
    } catch (e) {
      if (!(e instanceof Refuse)) throw e;
      status = e.status;
      answer = e.body;
    }
    if (req.method === "POST" && lost(url.pathname)) {
      done.set(`${account}:${idem}`, { asked, status, answer: structuredClone(answer) });
      return json(500, { error: { type: "api_error", message: "Lost the answer" } });
    }
    if (idem && req.method === "POST" && status < 500) done.set(`${account}:${idem}`, { asked, status, answer: structuredClone(answer) });
    json(status, answer);
  } catch (e) {
    console.error(e);
    json(500, { error: { type: "api_error", message: e.message } });
  }
}).listen(PORT, "127.0.0.1", () => console.log(`Stand-in for Stripe on ${self}, telling ${APP}`));
