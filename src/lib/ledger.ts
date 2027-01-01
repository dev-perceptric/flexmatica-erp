// What an entry looks like in QuickBooks and in Xero (docs/logic.md, section 29). Each function does one thing in the
// agency's books, with its own sign-in, through Composio. Only server code uses it.
import { fromMinor, toMinor } from "./books/money.ts";
import { ComposioError, inside, run, type Net, type Provider } from "./composio.ts";

export type Pick = { id: string; name: string };
export type Choice = Pick & { rate?: number };
/** What the owner can choose from, read from the books. */
export type Options = { currency: string; country: string | null; income: Choice[]; taxes: Choice[]; banks: Choice[]; fees: Choice[] };
export type Setup = { country: string | null; income: Pick; taxes: Record<string, Pick>; clearing: Pick; fees: Pick; bank: Pick; manual: Pick; payee: string | null };
export type Bill = { due: string; subtotal: number; tax: number; amount: number; bp: number; lines: { name: string; description: string; qty: number; price: number; /** Its own tax rate, when the invoice has several. `bp` is the highest. */ bp?: number }[] };
type Obj = Record<string, unknown>;
export type Seat = { provider: Provider; ws: string; account: string; company: string | null; net?: Net };

/** Marks every entry as ours, so a second try finds the first. */
export const markOf = (mark: string) => `Flexmatica ${mark}`;
const text = (x: unknown) => (typeof x === "string" || typeof x === "number" ? String(x) : "");
/** For QuickBooks' query language, and for Xero's filters. */
const q = (s: string) => `'${s.replace(/\\/g, "\\\\").replace(/'/g, "\\'")}'`;
const x = (s: string) => `"${s.replace(/["\\]/g, "")}"`;
const same = (a: unknown, b: string) => text(a).trim().toLowerCase() === b.trim().toLowerCase();
/** An amount as the apps want it. */
export const major = (minor: number, currency: string) => Number(fromMinor(minor, currency));
const minorOf = (n: unknown, currency: string) => (n === undefined || n === null || n === "" ? null : toMinor(text(n), currency));

/** Everything in an answer that has this id. */
const all = (data: unknown, id: string): Obj[] => [...inside(data)].filter((o) => text(o[id]));
/** A tax split over the lines, so they add up to the invoice's own tax. */
export function taxes(lines: number[], tax: number): number[] {
  const sum = lines.reduce((a, b) => a + b, 0);
  let left = tax;
  return lines.map((n, i) => {
    const mine = i === lines.length - 1 ? left : sum ? Math.round((tax * n) / sum) : 0;
    left -= mine;
    return mine;
  });
}

/** The tax of each line. With several rates each has its own, and a cent from rounding goes to the last one. */
export function lineTaxes(b: { bp: number; tax: number; lines: Bill["lines"] }): number[] {
  const out = b.lines.map(() => 0);
  const at = (bp: number) => b.lines.flatMap((l, i) => ((l.bp ?? b.bp) === bp ? [i] : []));
  const net = (i: number) => b.lines[i]!.price * b.lines[i]!.qty;
  const rates = [...new Set(b.lines.map((l) => l.bp ?? b.bp))];
  const taxed = rates.length > 1 ? rates.filter((bp) => bp && at(bp).some(net)).sort((x, y) => x - y) : rates;
  let left = b.tax;
  taxed.forEach((bp, n) => {
    const own = at(bp).filter((i) => taxed.length === 1 || net(i));
    const tax = n === taxed.length - 1 ? left : Math.round((own.reduce((m, i) => m + net(i), 0) * bp) / 10_000);
    left -= tax;
    taxes(own.map(net), tax).forEach((t, k) => (out[own[k]!] = t));
  });
  return out;
}
/** Part of an invoice's amount for each of its rates, with the share of tax it had. */
export function shares(amount: number, b: Bill): { bp: number; net: number; tax: number }[] {
  const tax = lineTaxes(b);
  const all = [...new Set(b.lines.map((l) => l.bp ?? b.bp))].map((bp) => b.lines.reduce((s, l, i) => ((l.bp ?? b.bp) === bp ? { ...s, net: s.net + l.price * l.qty, tax: s.tax + tax[i]! } : s), { bp, net: 0, tax: 0 })).filter((s) => s.net);
  // One rate takes it all, whatever the lines say.
  if (all.length < 2) { const t = Math.round((amount * b.tax) / b.amount); return [{ bp: all[0]?.bp ?? b.bp, net: amount - t, tax: t }]; }
  const parts = taxes(all.map((s) => s.net + s.tax), amount);
  return all.map((s, i) => { const t = Math.round((parts[i]! * s.tax) / (s.net + s.tax)); return { bp: s.bp, net: parts[i]! - t, tax: t }; }).filter((s) => s.net + s.tax);
}

export function ledger(seat: Seat) {
  const { provider: p, ws, account, company, net = {} } = seat;
  const quick = p === "quickbooks";
  async function ask(tool: string, args: object): Promise<unknown> {
    const data = await run(p, ws, account, tool, quick || !company ? args : { ...args, ...(tool === "XERO_LIST_INVOICES" ? { tenantId: company } : { tenant_id: company }) }, net);
    // A batch can succeed as a whole and still say no to what was in it.
    for (const o of inside(data)) if (o.Fault || o.fault) throw new ComposioError(`${tool}: ${JSON.stringify(o.Fault ?? o.fault).slice(0, 300)}`, 200);
    return data;
  }
  // Its lines have ids as well. Only whole entries have a SyncToken.
  const query = async (entity: string, where = "") => all(await ask("QUICKBOOKS_QUERY_ENTITIES", { query: `SELECT * FROM ${entity}${where ? ` WHERE ${where}` : ""} MAXRESULTS 1000` }), "Id").filter((o) => o.SyncToken !== undefined);
  /** The new entry's id. Without one we can't say it was made, and the next try looks for it. */
  function made(data: unknown, id: string): Obj {
    const found = all(data, id)[0];
    if (!found) throw new ComposioError(`${p}: no ${id} in the answer`, 503);
    return found;
  }
  const ref = (value: string) => ({ value });
  const onDay = (day: string) => { const [y, m, d] = day.split("-").map(Number); return `Date==DateTime(${y},${m},${d})`; };

  const quickLine = (setup: Setup, amount: number, bp: number, currency: string, more: { Description: string; Qty?: number; UnitPrice?: number }) => ({
    DetailType: "SalesItemLineDetail",
    Amount: major(amount, currency),
    Description: more.Description,
    SalesItemLineDetail: { ItemRef: ref(setup.income.id), Qty: more.Qty ?? 1, UnitPrice: more.UnitPrice ?? major(amount, currency), TaxCodeRef: ref(setup.country === "US" ? (bp ? "TAX" : "NON") : setup.taxes[bp]!.id) },
  });
  const xeroLine = (setup: Setup, code: string, amount: number, tax: number, bp: number, currency: string, more: { Description: string; Quantity?: number; UnitAmount?: number }) => ({
    Description: more.Description,
    Quantity: more.Quantity ?? 1,
    UnitAmount: more.UnitAmount ?? major(amount, currency),
    AccountCode: code,
    TaxType: bp ? setup.taxes[bp]!.id : "NONE",
    TaxAmount: major(tax, currency),
  });
  const wordsOf = (l: Bill["lines"][number]) => (l.description ? `${l.name}\n${l.description}` : l.name).slice(0, 3900);

  /** Entries of one kind on one day that carry our mark. */
  async function find(kind: "Payment" | "RefundReceipt" | "SalesReceipt" | "Purchase" | "Deposit" | "CreditMemo" | "Transfer", day: string, mark: string): Promise<string | null> {
    const has = (o: Obj) => Object.values(o).some((v) => typeof v === "string" && v.includes(mark));
    if (quick) return text((await query(kind, `TxnDate = ${q(day)}`)).find(has)?.Id) || null;
    const [tool, id] = kind === "Payment" ? ["XERO_LIST_PAYMENTS", "PaymentID"] : ["XERO_LIST_BANK_TRANSACTIONS", "BankTransactionID"];
    for (let page = 1; ; page++) {
      const rows = all(await ask(tool, { where: onDay(day), page }), id);
      const mine = rows.find((o) => has(o) && o.Status !== "DELETED");
      if (mine) return text(mine[id]);
      if (rows.length < 100) return null;
    }
  }

  return {
    async options(): Promise<Options> {
      if (quick) {
        const [items, accounts, codes, prefs, about] = [await query("Item", "Active = true"), await query("Account", "Active = true"), await query("TaxCode", "Active = true"), await ask("QUICKBOOKS_GET_PREFERENCES", {}), await ask("QUICKBOOKS_GET_COMPANY_INFO", {})];
        const currency = [...inside(prefs)].map((o) => text((o.HomeCurrency as Obj | undefined)?.value)).find(Boolean) ?? "";
        const country = [...inside(about)].map((o) => text(o.Country)).find(Boolean) ?? null;
        const pick = (rows: Obj[], is: (o: Obj) => boolean, name = "FullyQualifiedName") => rows.filter(is).map((o) => ({ id: text(o.Id), name: text(o[name]) || text(o.Name) }));
        const income = pick(items, (o) => (o.Type === "Service" || o.Type === "NonInventory") && !!o.IncomeAccountRef);
        return {
          currency,
          country,
          // A company without any service gets one of its own, on its first income account.
          income: income.length ? income : accounts.some((o) => o.AccountType === "Income") ? [{ id: "new", name: "New item: Services" }] : [],
          taxes: pick(codes, () => true, "Name"),
          banks: pick(accounts, (o) => o.AccountType === "Bank" || (o.AccountType === "Other Current Asset" && o.AccountSubType === "UndepositedFunds")),
          fees: pick(accounts, (o) => ["Expense", "Other Expense", "Cost of Goods Sold"].includes(text(o.AccountType))),
        };
      }
      const [accounts, rates, about] = [all(await ask("XERO_LIST_ACCOUNTS", { where: 'Status=="ACTIVE"' }), "AccountID"), all(await ask("XERO_LIST_TAX_RATES", { where: 'Status=="ACTIVE"' }), "TaxType"), await ask("XERO_GET_ORGANISATION", {})];
      const org = [...inside(about)].find((o) => o.BaseCurrency) ?? {};
      const coded = (types: string[]) => accounts.filter((o) => types.includes(text(o.Type)) && text(o.Code)).map((o) => ({ id: text(o.Code), name: `${text(o.Code)} ${text(o.Name)}` }));
      return {
        currency: text(org.BaseCurrency),
        country: text(org.CountryCode) || null,
        income: coded(["REVENUE", "SALES", "OTHERINCOME"]),
        taxes: rates.filter((o) => o.CanApplyToRevenue !== false).map((o) => ({ id: text(o.TaxType), name: text(o.Name), rate: Math.round(Number(o.EffectiveRate ?? o.DisplayTaxRate ?? 0) * 100) })),
        banks: accounts.filter((o) => o.Type === "BANK").map((o) => ({ id: text(o.AccountID), name: text(o.Name) })),
        fees: coded(["EXPENSE", "OVERHEADS", "DIRECTCOSTS"]),
      };
    },

    /** The account Stripe's money passes through, when they have none yet. */
    async makeClearing(currency: string, key: string): Promise<Pick> {
      if (quick) return { id: text(made(await ask("QUICKBOOKS_CREATE_ACCOUNT", { name: "Stripe", account_type: "Bank", account_sub_type: "Checking" }), "Id").Id), name: "Stripe" };
      const o = made(await ask("XERO_CREATE_OR_UPDATE_ACCOUNT", { name: "Stripe", account_type: "BANK", BankAccountType: "BANK", BankAccountNumber: `STRIPE-${key.slice(0, 8)}`, CurrencyCode: currency, idempotency_key: `clearing-${key}` }), "AccountID");
      return { id: text(o.AccountID), name: "Stripe" };
    },
    /** Whether any of these invoices of ours is in these books. QuickBooks doesn't say which company a sign-in opens. */
    async holds(sent: { remote: string; mark: string }[]): Promise<boolean> {
      const have = sent.length ? await query("Invoice", `Id IN (${sent.map((s) => q(s.remote)).join(", ")})`) : [];
      return have.some((o) => sent.some((s) => s.remote === text(o.Id) && text(o.PrivateNote).includes(s.mark)));
    },
    async makeItem(): Promise<Pick> {
      const income = (await query("Account", "Active = true")).find((o) => o.AccountType === "Income")!;
      return { id: text(made(await ask("QUICKBOOKS_CREATE_ITEM", { name: "Services", type: "Service", income_account_ref: ref(text(income.Id)) }), "Id").Id), name: "Services" };
    },

    /** Their customers with this email address, else with exactly this name. */
    async clients(name: string, email: string | null): Promise<Pick[]> {
      const show = (rows: Obj[], id: string, label: string, mail: (o: Obj) => string): Pick[] => [...new Map(rows.map((o) => [text(o[id]), { id: text(o[id]), name: [text(o[label]), mail(o)].filter(Boolean).join(", ") }])).values()];
      if (quick) {
        const mail = (o: Obj) => text((o.PrimaryEmailAddr as Obj | undefined)?.Address);
        const by = async (where: string) => (await query("Customer", `Active = true AND ${where}`)).filter((o) => o.DisplayName);
        const found = email ? (await by(`PrimaryEmailAddr = ${q(email)}`)).filter((o) => same(mail(o), email)) : [];
        return show(found.length ? found : (await by(`DisplayName = ${q(name)}`)).filter((o) => same(o.DisplayName, name)), "Id", "DisplayName", mail);
      }
      const by = async (where: string) => all(await ask("XERO_GET_CONTACTS", { where, pageSize: 100, page: 1 }), "ContactID").filter((o) => o.ContactStatus !== "ARCHIVED" && o.Name);
      const found = email ? (await by(`EmailAddress==${x(email)}`)).filter((o) => same(o.EmailAddress, email)) : [];
      return show(found.length ? found : (await by(`Name==${x(name)}`)).filter((o) => same(o.Name, name)), "ContactID", "Name", (o) => text(o.EmailAddress));
    },
    async makeClient(name: string, email: string | null): Promise<Pick> {
      const clean = name.replace(/[:"\t\n]/g, " ").trim().slice(0, 100);
      if (!quick) return { id: text(made(await ask("XERO_CREATE_CONTACT", { Name: clean, ...(email ? { EmailAddress: email } : {}), IsCustomer: true }), "ContactID").ContactID), name: clean };
      const make = async (as: string) => ({ id: text(made(await ask("QUICKBOOKS_CREATE_CUSTOMER", { display_name: as, CompanyName: clean, ...(email ? { PrimaryEmailAddr: { Address: email } } : {}) }), "Id").Id), name: as });
      try {
        return await make(clean);
      } catch (e) {
        // A supplier or a former customer has the name. QuickBooks allows each name once.
        if (!(e instanceof ComposioError && /duplicate|6240|already (in use|exists)/i.test(e.message))) throw e;
        return make(`${clean} (client)`);
      }
    },

    /** Always looks first: Xero changes the invoice that has the number, and theirs may have it. */
    async invoice(setup: Setup, w: { client: string; doc: string; day: string; mark: string; currency: string; bill: Bill }): Promise<{ id: string; number: string; total: number | null }> {
      const b = w.bill;
      const numbers = [w.doc, `${w.doc}-F`];
      const [id, no, total, note] = quick ? ["Id", "DocNumber", "TotalAmt", "PrivateNote"] : ["InvoiceID", "InvoiceNumber", "Total", "Reference"];
      const have = quick ? await query("Invoice", `DocNumber IN (${numbers.map(q).join(", ")})`) : all(await ask("XERO_LIST_INVOICES", { where: `Type=="ACCREC" AND (${numbers.map((n) => `InvoiceNumber==${x(n)}`).join(" OR ")})`, page: 1 }), "InvoiceID").filter((o) => o.InvoiceNumber);
      const is = (o: Obj) => ({ id: text(o[id]), number: text(o[no]) || w.doc, total: minorOf(o[total], w.currency) });
      const ours = have.find((o) => text(o[note]).includes(w.mark));
      if (ours) return is(ours);
      const number = numbers.find((n) => !have.some((o) => same(o[no], n)));
      if (!number) throw new ComposioError(`Number ${w.doc} is taken`, 200);
      const nets = b.lines.map((l) => l.price * l.qty);
      if (quick)
        return is(made(await ask("QUICKBOOKS_CREATE_INVOICE", {
          customer_id: w.client, doc_number: number, txn_date: w.day, due_date: b.due, private_note: markOf(w.mark), requestid: w.mark,
          lines: b.lines.map((l, i) => quickLine(setup, nets[i]!, l.bp ?? b.bp, w.currency, { Description: wordsOf(l), Qty: l.qty, UnitPrice: major(l.price, w.currency) })),
          ...(b.tax ? { txn_tax_detail: { TotalTax: major(b.tax, w.currency), ...(setup.country === "US" ? { TxnTaxCodeRef: ref(setup.taxes[b.bp]!.id) } : {}) } } : {}),
        }), "Id"));
      const tax = lineTaxes(b);
      return is(made(await ask("XERO_CREATE_INVOICE", {
        Type: "ACCREC", Status: "AUTHORISED", ContactID: w.client, InvoiceNumber: number, Date: w.day, DueDate: b.due, Reference: markOf(w.mark), CurrencyCode: w.currency,
        LineItems: b.lines.map((l, i) => xeroLine(setup, setup.income.id, nets[i]!, tax[i]!, l.bp ?? b.bp, w.currency, { Description: wordsOf(l), Quantity: l.qty, UnitAmount: major(l.price, w.currency) })),
      }), "InvoiceID"));
    },

    /** Xero can cancel an invoice. QuickBooks' tools can't, so a credit note settles it there. */
    async cancel(setup: Setup, w: { invoice: string; client: string; doc: string; day: string; mark: string; again: boolean; currency: string; bill: Bill }): Promise<string> {
      if (!quick) {
        const now = all(await ask("XERO_LIST_INVOICES", { InvoiceIDs: w.invoice }), "InvoiceID")[0];
        if (now && now.Status !== "VOIDED" && now.Status !== "DELETED") await ask("XERO_POST_INVOICE_UPDATE", { InvoiceID: w.invoice, Invoices: [{ InvoiceID: w.invoice, Status: "VOIDED" }] });
        return w.invoice;
      }
      const [i] = await query("Invoice", `Id = ${q(w.invoice)}`);
      if (!i) return w.invoice;
      const credit = (w.again ? await find("CreditMemo", w.day, w.mark) : null) ?? text(made(await ask("QUICKBOOKS_CREATE_CREDIT_MEMO", {
        customer_ref: ref(w.client), doc_number: `${text(i.DocNumber) || w.doc}-C`, txn_date: w.day, private_note: markOf(w.mark),
        line: w.bill.lines.map((l) => quickLine(setup, l.price * l.qty, l.bp ?? w.bill.bp, w.currency, { Description: wordsOf(l), Qty: l.qty, UnitPrice: major(l.price, w.currency) })),
        ...(w.bill.tax ? { txn_tax_detail: { TotalTax: major(w.bill.tax, w.currency), ...(setup.country === "US" ? { TxnTaxCodeRef: ref(setup.taxes[w.bill.bp]!.id) } : {}) } } : {}),
      }), "Id").Id);
      // Some companies let QuickBooks put credits on invoices by itself.
      const [now] = await query("Invoice", `Id = ${q(w.invoice)}`);
      const open = Number(now?.Balance ?? 0);
      if (open > 0) {
        const link = (TxnId: string, TxnType: string) => ({ Amount: open, LinkedTxn: [{ TxnId, TxnType }] });
        await ask("QUICKBOOKS_EXECUTE_BATCH_OPERATION", { BatchItemRequest: [{ bId: "1", operation: "create", Payment: { CustomerRef: ref(w.client), TotalAmt: 0, TxnDate: w.day, PrivateNote: markOf(w.mark), Line: [link(w.invoice, "Invoice"), link(credit, "CreditMemo")] } }] });
      }
      return credit;
    },

    async payment(w: { invoice: string; client: string; to: string; doc: string; paidWith: string | null; day: string; amount: number; currency: string; mark: string; again: boolean }): Promise<string> {
      const before = w.again ? await find("Payment", w.day, w.mark) : null;
      if (before) return before;
      const amount = major(w.amount, w.currency);
      const about = [`Invoice ${w.doc}`, w.paidWith, markOf(w.mark)].filter(Boolean).join(", ");
      if (quick) return text(made(await ask("QUICKBOOKS_CREATE_PAYMENT", { customer_id: w.client, total_amt: amount, txn_date: w.day, deposit_to_account_ref_id: w.to, payment_ref_num: w.doc.slice(0, 21), private_note: about, lines: [{ Amount: amount, LinkedTxn: [{ TxnId: w.invoice, TxnType: "Invoice" }] }] }), "Id").Id);
      return text(made(await ask("XERO_CREATE_PAYMENT", { InvoiceID: w.invoice, AccountID: w.to, Amount: amount, Date: w.day, Reference: about }), "PaymentID").PaymentID);
    },
    async unpay(payment: string, key: string): Promise<string> {
      if (!quick) {
        const now = [...inside(await ask("XERO_LIST_PAYMENTS", { where: `PaymentID==Guid(${x(payment)})`, page: 1 }))].find((o) => o.PaymentID === payment);
        if (now && now.Status !== "DELETED") await ask("XERO_DELETE_PAYMENT", { payment_id: payment, idempotency_key: `undo-${key}` });
        return payment;
      }
      const [now] = await query("Payment", `Id = ${q(payment)}`);
      if (now) await ask("QUICKBOOKS_EXECUTE_BATCH_OPERATION", { BatchItemRequest: [{ bId: "1", operation: "delete", Payment: { Id: payment, SyncToken: text(now.SyncToken) } }] });
      return payment;
    },

    /** Money given back to a client, or a dispute. `back`: it returned to the agency. */
    async refund(setup: Setup, w: { client: string; doc: string; day: string; amount: number; bill: Bill; currency: string; mark: string; again: boolean; back: boolean }): Promise<{ id: string; total: number | null }> {
      const kind = w.back ? "SalesReceipt" : "RefundReceipt";
      const before = w.again ? await find(kind, w.day, w.mark) : null;
      if (before) return { id: before, total: null };
      // The same share of tax as the invoice had.
      const parts = shares(w.amount, w.bill);
      const words = `${w.back ? "Returned refund or dispute" : "Refund or dispute"}, invoice ${w.doc}`;
      if (quick) {
        const line = parts.map((s) => quickLine(setup, s.net, s.bp, w.currency, { Description: words }));
        const o = made(
          w.back
            ? await ask("QUICKBOOKS_CREATE_SALES_RECEIPT", { customer_ref: ref(w.client), deposit_to_account_ref: ref(setup.clearing.id), txn_date: w.day, private_note: markOf(w.mark), line })
            : await ask("QUICKBOOKS_CREATE_REFUND_RECEIPT", { CustomerRef: ref(w.client), DepositToAccountRef: ref(setup.clearing.id), TxnDate: w.day, PrivateNote: markOf(w.mark), Line: line }),
          "Id",
        );
        return { id: text(o.Id), total: minorOf(o.TotalAmt, w.currency) };
      }
      const o = made(await ask("XERO_CREATE_BANK_TRANSACTION", { Type: w.back ? "RECEIVE" : "SPEND", ContactID: w.client, BankAccountID: setup.clearing.id, Date: w.day, Reference: markOf(w.mark), LineItems: parts.map((s) => xeroLine(setup, setup.income.id, s.net, s.tax, s.bp, w.currency, { Description: words })) }), "BankTransactionID");
      return { id: text(o.BankTransactionID), total: minorOf(o.Total, w.currency) };
    },

    /** Stripe's fees of one payout. Below zero, Stripe gave some back. */
    async fee(setup: Setup, w: { payee: string; day: string; amount: number; currency: string; mark: string; again: boolean }): Promise<string> {
      const back = w.amount < 0;
      const before = w.again ? await find(back ? "Deposit" : "Purchase", w.day, w.mark) : null;
      if (before) return before;
      const amount = major(Math.abs(w.amount), w.currency);
      if (!quick) return text(made(await ask("XERO_CREATE_BANK_TRANSACTION", { Type: back ? "RECEIVE" : "SPEND", ContactID: w.payee, BankAccountID: setup.clearing.id, Date: w.day, Reference: markOf(w.mark), LineItems: [{ Description: "Stripe fees", Quantity: 1, UnitAmount: amount, AccountCode: setup.fees.id, TaxType: "NONE" }] }), "BankTransactionID").BankTransactionID);
      if (back) return text(made(await ask("QUICKBOOKS_CREATE_DEPOSIT", { deposit_to_account_ref: ref(setup.clearing.id), txn_date: w.day, private_note: markOf(w.mark), line: [{ Amount: amount, DetailType: "DepositLineDetail", DepositLineDetail: { AccountRef: ref(setup.fees.id) } }] }), "Id").Id);
      return text(made(await ask("QUICKBOOKS_CREATE_PURCHASE", { AccountRef: ref(setup.clearing.id), PaymentType: "Cash", TxnDate: w.day, PrivateNote: markOf(w.mark), Line: [{ Amount: amount, DetailType: "AccountBasedExpenseLineDetail", Description: "Stripe fees", AccountBasedExpenseLineDetail: { AccountRef: ref(setup.fees.id), ...(setup.country !== "US" && setup.taxes[0] ? { TaxCodeRef: ref(setup.taxes[0].id) } : {}) } }] }), "Id").Id);
    },

    /** A payout, between the two accounts. Both apps know a repeated request by its key, for a while. Xero's tools can't list them. */
    async transfer(w: { from: string; to: string; day: string; amount: number; currency: string; mark: string; again: boolean }): Promise<string> {
      const before = w.again && quick ? await find("Transfer", w.day, w.mark) : null;
      if (before) return before;
      const [from, to] = w.amount < 0 ? [w.to, w.from] : [w.from, w.to];
      const amount = major(Math.abs(w.amount), w.currency);
      if (quick) return text(made(await ask("QUICKBOOKS_CREATE_TRANSFER", { FromAccountRef: ref(from), ToAccountRef: ref(to), Amount: amount, TxnDate: w.day, PrivateNote: markOf(w.mark), request_id: w.mark }), "Id").Id);
      const data = await ask("XERO_CREATE_BANK_TRANSFER", { from_account_id: from, to_account_id: to, amount, date: w.day, reference: markOf(w.mark), idempotency_key: w.mark });
      return text((all(data, "BankTransferID")[0] ?? {}).BankTransferID) || text(made(data, "bank_transfer_id").bank_transfer_id);
    },

    /** What an account holds, or null when the app doesn't say. */
    async balance(of: Pick, today: string, currency: string): Promise<number | null> {
      if (quick) return minorOf((await query("Account", `Id = ${q(of.id)}`))[0]?.CurrentBalance, currency);
      for (const row of inside(await ask("XERO_GET_BANK_SUMMARY_REPORT", { from_date: today, to_date: today }))) {
        const cells = row.Cells as { Value?: string; Attributes?: { Value?: string }[] }[] | undefined;
        if (Array.isArray(cells) && cells.length > 1 && cells.some((c) => c.Attributes?.some((a) => a.Value === of.id))) return minorOf(cells.at(-1)!.Value, currency);
      }
      // Without a movement the account isn't on the report.
      return 0;
    },
  };
}

/** What to do with an error: sign in again, try later, or tell the agency what the app said. */
export function kindOf(e: unknown): "gone" | "again" | "no" {
  if (!(e instanceof ComposioError)) return "again";
  if (e.gone) return "gone";
  if (e.status === 0 || e.status === 429 || e.status >= 500 || e.status === 401 || e.status === 403) return "again";
  return /\b429\b|rate.?limit|too many|throttl|time?d? ?out|temporar|unavailable|\b50[0-4]\b/i.test(e.message) ? "again" : "no";
}

/** The app's own reason, without the wrapping. */
export function reasonOf(e: unknown): string {
  const said = e instanceof Error ? e.message : String(e);
  const inner = /"(?:Detail|Message|message|detail)"\s*:\s*"((?:[^"\\]|\\.)+)"/.exec(said)?.[1] ?? said.replace(/^[A-Z_]+: /, "");
  return inner.replace(/\\"/g, '"').replace(/\s+/g, " ").trim().slice(0, 200) || "No reason given";
}
