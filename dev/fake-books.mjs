// Practice books for the stand-in for Composio: a small QuickBooks and a small Xero that keep balances, refuse what the real
// ones refuse, and can lose an answer after doing the work. The names of tools and fields follow Composio's documentation.
import { randomUUID } from "node:crypto";

const cents = (n) => Math.round(Number(n) * 100);
export class No extends Error {}
/** The work is done, and its answer never arrives. */
export class Lost extends Error {}
const need = (ok, message) => { if (!ok) throw new No(message); };

/** A new company's books. `how`: us, gb, eur or empty. */
export function newBooks(app, how = "us") {
  const country = how === "gb" || app === "xero" ? "GB" : "US";
  const b = { app, how, country, currency: how === "eur" ? "EUR" : "USD", n: 100, lose: null, refuse: null, calls: {}, keys: new Map(), overwritten: 0, of: {} };
  const put = (kind, ...rows) => (b.of[kind] ??= []).push(...rows);
  if (app === "quickbooks") {
    const acc = (Id, Name, AccountType, AccountSubType = "") => ({ Id, Name, FullyQualifiedName: Name, AccountType, AccountSubType, Active: true, SyncToken: "0", opening: 0 });
    put("Account", acc("1", "Checking", "Bank", "Checking"), acc("2", "Undeposited Funds", "Other Current Asset", "UndepositedFunds"), acc("3", "Sales", "Income"), acc("4", "Merchant account fees", "Expense"), acc("5", "Advertising", "Expense"));
    put("Item", ...(how === "empty" ? [] : [{ Id: "11", Name: "Hours", FullyQualifiedName: "Hours", Type: "Service", IncomeAccountRef: { value: "3" }, Active: true, SyncToken: "0" }, { Id: "12", Name: "Marketing services", FullyQualifiedName: "Marketing services", Type: "Service", IncomeAccountRef: { value: "3" }, Active: true, SyncToken: "0" }]));
    put("TaxCode", ...(country === "US" ? [["21", "Texas 8.25%"], ["22", "California"]] : [["23", "20.0% S"], ["24", "No VAT"]]).map(([Id, Name]) => ({ Id, Name, Active: true, SyncToken: "0" })));
    put("Customer", { Id: "31", DisplayName: "Summit Roofing", Active: true, SyncToken: "0" });
  } else {
    const acc = (Code, Name, Type) => ({ AccountID: randomUUID(), Code, Name, Type, Status: "ACTIVE", opening: 0 });
    put("Account", acc("090", "Business account", "BANK"), acc("200", "Sales", "REVENUE"), acc("260", "Other revenue", "REVENUE"), acc("404", "Bank fees", "EXPENSE"), acc("400", "Advertising", "OVERHEADS"));
    put("TaxRate", { TaxType: "OUTPUT2", Name: "20% (VAT on Income)", EffectiveRate: 20, CanApplyToRevenue: true, Status: "ACTIVE" }, { TaxType: "TAX825", Name: "Sales tax 8.25%", EffectiveRate: 8.25, CanApplyToRevenue: true, Status: "ACTIVE" }, { TaxType: "INPUT2", Name: "20% (VAT on Expenses)", EffectiveRate: 20, CanApplyToRevenue: false, Status: "ACTIVE" }, { TaxType: "NONE", Name: "No VAT", EffectiveRate: 0, CanApplyToRevenue: true, Status: "ACTIVE" });
    put("Contact", { ContactID: randomUUID(), Name: "Summit Roofing", ContactStatus: "ACTIVE" });
  }
  return b;
}
const all = (b, kind) => (b.of[kind] ??= []);
const refOf = (x) => String(x?.value ?? x ?? "");

/** What an account holds, in cents. */
export function balanceOf(b, id) {
  const key = b.app === "quickbooks" ? "Id" : "AccountID";
  let n = all(b, "Account").find((a) => a[key] === id)?.opening ?? 0;
  if (b.app === "quickbooks") {
    const at = (r) => refOf(r) === id;
    for (const x of all(b, "Payment")) if (at(x.DepositToAccountRef)) n += cents(x.TotalAmt);
    for (const x of all(b, "SalesReceipt")) if (at(x.DepositToAccountRef)) n += cents(x.TotalAmt);
    for (const x of all(b, "Deposit")) if (at(x.DepositToAccountRef)) n += cents(x.TotalAmt);
    for (const x of all(b, "RefundReceipt")) if (at(x.DepositToAccountRef)) n -= cents(x.TotalAmt);
    for (const x of all(b, "Purchase")) if (at(x.AccountRef)) n -= cents(x.TotalAmt);
    for (const x of all(b, "Transfer")) n += (at(x.ToAccountRef) ? 1 : 0) * cents(x.Amount) - (at(x.FromAccountRef) ? 1 : 0) * cents(x.Amount);
  } else {
    for (const x of all(b, "Payment")) if (x.AccountID === id && x.Status !== "DELETED") n += cents(x.Amount);
    for (const x of all(b, "BankTransaction")) if (x.BankAccountID === id) n += (x.Type === "SPEND" ? -1 : 1) * cents(x.Total);
    for (const x of all(b, "BankTransfer")) n += (x.to_account_id === id ? 1 : 0) * cents(x.Amount) - (x.from_account_id === id ? 1 : 0) * cents(x.Amount);
  }
  return n;
}

// QuickBooks ---------------------------------------------------------------------------------------------------------------

const quickDue = (b, i) => cents(i.TotalAmt) - all(b, "Payment").reduce((n, p) => n + p.Line.filter((l) => l.LinkedTxn.some((t) => t.TxnType === "Invoice" && t.TxnId === i.Id)).reduce((m, l) => m + cents(l.Amount), 0), 0);
const show = (b, kind, x) => (kind === "Invoice" ? { ...x, Balance: quickDue(b, x) / 100 } : kind === "Account" ? { ...x, CurrentBalance: balanceOf(b, x.Id) / 100 } : x);
function select(b, text) {
  const m = /^SELECT \* FROM (\w+)(?: WHERE (.+?))? MAXRESULTS 1000$/.exec(text);
  need(m, `QueryParserError: ${text}`);
  need(!/ OR /.test(m[2] ?? ""), "QueryParserError: OR is not supported");
  const tests = (m[2] ?? "").split(" AND ").filter(Boolean).map((t) => {
    const [, field, raw] = /^(\w+) (?:=|IN) (.+)$/.exec(t) ?? need(false, `QueryValidationError: ${t}`);
    need(!["PrivateNote", "AccountRef"].includes(field), `QueryValidationError: Property ${field} is not queryable`);
    const values = [...raw.matchAll(/'((?:[^'\\]|\\.)*)'|(true)/g)].map((v) => (v[2] ? true : v[1].replace(/\\(.)/g, "$1")));
    return (o) => values.includes(field === "PrimaryEmailAddr" ? o[field]?.Address : o[field]);
  });
  return { QueryResponse: { [m[1]]: all(b, m[1]).filter((o) => tests.every((t) => t(o))).map((o) => show(b, m[1], o)), maxResults: 1000 } };
}
function lines(b, list) {
  need(Array.isArray(list) && list.length, "Required param missing: Line");
  let sum = 0;
  for (const l of list) {
    const d = l.SalesItemLineDetail ?? {};
    need(all(b, "Item").some((i) => i.Id === refOf(d.ItemRef)), "Invalid Reference Id: Item");
    need(cents(l.Amount) === Math.round(cents(d.UnitPrice) * d.Qty), "Amount calculation incorrect in the request");
    need(b.country === "US" ? ["TAX", "NON"].includes(refOf(d.TaxCodeRef)) : all(b, "TaxCode").some((t) => t.Id === refOf(d.TaxCodeRef)), "Make sure all your transactions have a VAT rate before you save");
    sum += cents(l.Amount);
  }
  return sum;
}
const quick = {
  QUICKBOOKS_GET_PREFERENCES: (b) => ({ Preferences: { CurrencyPrefs: { HomeCurrency: { value: b.currency } } } }),
  QUICKBOOKS_QUERY_ENTITIES: (b, a) => select(b, a.query),
  QUICKBOOKS_CREATE_ACCOUNT: (b, a) => keep(b, "Account", { Name: a.name, FullyQualifiedName: a.name, AccountType: a.account_type, AccountSubType: a.account_sub_type, Active: true, opening: 0 }),
  QUICKBOOKS_CREATE_ITEM: (b, a) => keep(b, "Item", { Name: a.name, FullyQualifiedName: a.name, Type: a.type, IncomeAccountRef: a.income_account_ref, Active: true }),
  QUICKBOOKS_CREATE_CUSTOMER: (b, a) => {
    need(!/[:\t\n]/.test(a.display_name), "Invalid character in name");
    need(![...all(b, "Customer"), ...all(b, "Vendor")].some((c) => c.DisplayName === a.display_name), '{"Fault":{"Error":[{"Message":"Duplicate Name Exists Error","Detail":"The name supplied already exists.","code":"6240"}]}}');
    return keep(b, "Customer", { DisplayName: a.display_name, CompanyName: a.CompanyName, PrimaryEmailAddr: a.PrimaryEmailAddr, Active: true });
  },
  QUICKBOOKS_CREATE_INVOICE: (b, a) => {
    customer(b, a.customer_id);
    need(a.doc_number.length <= 21, "Doc number too long");
    return keep(b, "Invoice", { DocNumber: a.doc_number, TxnDate: a.txn_date, DueDate: a.due_date, CustomerRef: { value: a.customer_id }, PrivateNote: a.private_note, Line: a.lines.map((l, i) => ({ Id: String(i + 1), ...l })), TotalAmt: (lines(b, a.lines) + (b.wrongTax ?? cents(a.txn_tax_detail?.TotalTax ?? 0))) / 100 }, a.requestid);
  },
  QUICKBOOKS_CREATE_CREDIT_MEMO: (b, a) => keep(b, "CreditMemo", { DocNumber: a.doc_number, TxnDate: a.txn_date, CustomerRef: a.customer_ref, PrivateNote: a.private_note, TotalAmt: (lines(b, a.line) + cents(a.txn_tax_detail?.TotalTax ?? 0)) / 100 }),
  QUICKBOOKS_CREATE_PAYMENT: (b, a) => {
    customer(b, a.customer_id);
    need(a.total_amt > 0, "Invalid amount");
    return pay(b, { CustomerRef: { value: a.customer_id }, TxnDate: a.txn_date, TotalAmt: a.total_amt, PaymentRefNum: a.payment_ref_num, PrivateNote: a.private_note, DepositToAccountRef: { value: a.deposit_to_account_ref_id }, Line: a.lines });
  },
  QUICKBOOKS_EXECUTE_BATCH_OPERATION: (b, a) => ({ BatchItemResponse: a.BatchItemRequest.map((r) => {
    try {
      if (r.operation === "create" && r.Payment) return { bId: r.bId, ...pay(b, r.Payment) };
      const at = all(b, "Payment").findIndex((p) => p.Id === r.Payment?.Id && p.SyncToken === r.Payment.SyncToken);
      need(r.operation === "delete" && at >= 0, "Object Not Found");
      all(b, "Payment").splice(at, 1);
      return { bId: r.bId, Payment: { Id: r.Payment.Id, status: "Deleted" } };
    } catch (e) {
      return { bId: r.bId, Fault: { Error: [{ Message: e.message, Detail: e.message }], type: "ValidationFault" } };
    }
  }) }),
  QUICKBOOKS_CREATE_REFUND_RECEIPT: (b, a) => keep(b, "RefundReceipt", { ...a, TotalAmt: taxed(b, a.Line) }),
  QUICKBOOKS_CREATE_SALES_RECEIPT: (b, a) => keep(b, "SalesReceipt", { TxnDate: a.txn_date, CustomerRef: a.customer_ref, PrivateNote: a.private_note, DepositToAccountRef: a.deposit_to_account_ref, TotalAmt: taxed(b, a.line) }),
  QUICKBOOKS_CREATE_PURCHASE: (b, a) => keep(b, "Purchase", { ...a, TotalAmt: a.Line.reduce((n, l) => n + cents(l.Amount), 0) / 100 }),
  QUICKBOOKS_CREATE_DEPOSIT: (b, a) => keep(b, "Deposit", { TxnDate: a.txn_date, PrivateNote: a.private_note, DepositToAccountRef: a.deposit_to_account_ref, TotalAmt: a.line.reduce((n, l) => n + cents(l.Amount), 0) / 100 }),
  QUICKBOOKS_CREATE_TRANSFER: (b, a) => {
    need(a.Amount > 0 && refOf(a.FromAccountRef) !== refOf(a.ToAccountRef), "Invalid transfer");
    return keep(b, "Transfer", { ...a }, a.request_id);
  },
};
const customer = (b, id) => need(all(b, "Customer").some((c) => c.Id === id && c.Active), "Invalid Reference Id: Customer");
/** A receipt's tax comes from the code on its lines. */
const taxed = (b, list) => (lines(b, list) + list.reduce((n, l) => n + (refOf(l.SalesItemLineDetail.TaxCodeRef) === "TAX" ? Math.round(cents(l.Amount) * 0.0825) : refOf(l.SalesItemLineDetail.TaxCodeRef) === "23" ? Math.round(cents(l.Amount) * 0.2) : 0), 0)) / 100;
function pay(b, p) {
  for (const l of p.Line) for (const t of l.LinkedTxn) if (t.TxnType === "Invoice") {
    const i = all(b, "Invoice").find((x) => x.Id === t.TxnId);
    need(i, "Object Not Found: Invoice");
    need(cents(l.Amount) <= quickDue(b, i), "Amount is more than the balance of the invoice");
  }
  return keep(b, "Payment", p);
}
/** Saves an entry, once for each request key. */
function keep(b, kind, row, key) {
  if (key && b.keys.has(key)) return { [kind]: b.keys.get(key) };
  const saved = { Id: String(++b.n), SyncToken: "0", ...row };
  all(b, kind).push(saved);
  if (key) b.keys.set(key, saved);
  return { [kind]: show(b, kind, saved) };
}

// Xero ---------------------------------------------------------------------------------------------------------------------

/** Xero's filters, such as Type=="ACCREC" AND Date==DateTime(2026,12,1). */
function where(text) {
  if (!text) return () => true;
  const strings = [];
  const js = text
    .replace(/DateTime\((\d+),(\d+),(\d+)\)/g, (_, y, m, d) => `"${y}-${m.padStart(2, "0")}-${d.padStart(2, "0")}"`)
    .replace(/Guid\((".*?")\)/g, "$1")
    .replace(/"[^"]*"/g, (s) => `\u0001${strings.push(s) - 1}\u0002`)
    .replace(/\bAND\b/g, "&&").replace(/\bOR\b/g, "||").replace(/\b([A-Z]\w+)\b/g, "o.$1")
    .replace(/\u0001(\d+)\u0002/g, (_, i) => strings[i]);
  // Only this project's own code writes these.
  return new Function("o", `return ${js}`);
}
const list = (b, kind, name, a) => ({ [name]: all(b, kind).filter(where(a.where)).slice(((a.page ?? 1) - 1) * 100, (a.page ?? 1) * 100) });
const xeroDue = (b, i) => cents(i.Total) - all(b, "Payment").filter((p) => p.InvoiceID === i.InvoiceID && p.Status !== "DELETED").reduce((n, p) => n + cents(p.Amount), 0);
function xeroSum(b, items) {
  need(Array.isArray(items) && items.length, "A validation exception occurred: LineItems");
  return items.reduce((n, l) => {
    need(all(b, "Account").some((c) => c.Code === l.AccountCode), `Account code '${l.AccountCode}' is not a valid code for this document.`);
    need(all(b, "TaxRate").some((t) => t.TaxType === l.TaxType), "The TaxType is not valid");
    const net = Math.round(cents(l.UnitAmount) * l.Quantity);
    return n + net + (l.TaxAmount === undefined ? Math.round((net * all(b, "TaxRate").find((t) => t.TaxType === l.TaxType).EffectiveRate) / 100) : cents(l.TaxAmount));
  }, 0) / 100;
}
const add = (b, kind, name, id, row, key) => {
  if (key && b.keys.has(key)) return { [name]: [b.keys.get(key)] };
  const saved = { [id]: randomUUID(), ...row };
  all(b, kind).push(saved);
  if (key) b.keys.set(key, saved);
  return { [name]: [saved] };
};
const contact = (b, id) => need(all(b, "Contact").some((c) => c.ContactID === id), "The contact with the specified contact details has been archived or does not exist");
const xero = {
  XERO_GET_ORGANISATION: (b) => ({ Organisations: [{ Name: "Bright Search", BaseCurrency: b.currency, CountryCode: b.country }] }),
  XERO_LIST_ACCOUNTS: (b, a) => list(b, "Account", "Accounts", a),
  XERO_LIST_TAX_RATES: (b, a) => list(b, "TaxRate", "TaxRates", a),
  XERO_GET_CONTACTS: (b, a) => list(b, "Contact", "Contacts", a),
  XERO_CREATE_CONTACT: (b, a) => {
    need(!all(b, "Contact").some((c) => c.Name === a.Name), "The contact name must be unique across all active contacts.");
    return add(b, "Contact", "Contacts", "ContactID", { Name: a.Name, EmailAddress: a.EmailAddress, ContactStatus: "ACTIVE" });
  },
  XERO_CREATE_OR_UPDATE_ACCOUNT: (b, a) => add(b, "Account", "Accounts", "AccountID", { Name: a.name, Type: a.account_type, Status: "ACTIVE", opening: 0 }, a.idempotency_key),
  XERO_LIST_INVOICES: (b, a) => {
    if (a.InvoiceIDs) return { Invoices: all(b, "Invoice").filter((i) => a.InvoiceIDs.split(",").includes(i.InvoiceID)) };
    return list(b, "Invoice", "Invoices", a);
  },
  XERO_CREATE_INVOICE: (b, a) => {
    contact(b, a.ContactID);
    const row = { Type: a.Type, Status: a.Status, InvoiceNumber: a.InvoiceNumber, Reference: a.Reference, Date: a.Date, DueDate: a.DueDate, CurrencyCode: a.CurrencyCode, Contact: { ContactID: a.ContactID }, LineItems: a.LineItems, Total: xeroSum(b, a.LineItems) };
    const same = all(b, "Invoice").find((i) => i.InvoiceNumber === a.InvoiceNumber);
    if (same) return b.overwritten++, { Invoices: [Object.assign(same, row)] };
    return add(b, "Invoice", "Invoices", "InvoiceID", row);
  },
  XERO_POST_INVOICE_UPDATE: (b, a) => {
    const i = all(b, "Invoice").find((x) => x.InvoiceID === a.InvoiceID);
    need(i, "Invoice not found");
    if (a.Invoices[0].Status === "VOIDED") need(xeroDue(b, i) === cents(i.Total), "Invoice not of valid status for modification: it has payments");
    return { Invoices: [Object.assign(i, a.Invoices[0])] };
  },
  XERO_LIST_PAYMENTS: (b, a) => list(b, "Payment", "Payments", a),
  XERO_CREATE_PAYMENT: (b, a) => {
    const i = all(b, "Invoice").find((x) => x.InvoiceID === a.InvoiceID);
    need(i && i.Status !== "VOIDED", "Invoice not of valid status for payment");
    need(all(b, "Account").some((c) => c.AccountID === a.AccountID && c.Type === "BANK"), "The account is not valid for payments");
    need(cents(a.Amount) <= xeroDue(b, i), "Payment amount exceeds the amount outstanding on this document");
    return add(b, "Payment", "Payments", "PaymentID", { InvoiceID: a.InvoiceID, Invoice: { InvoiceID: a.InvoiceID }, AccountID: a.AccountID, Amount: a.Amount, Date: a.Date, Reference: a.Reference, Status: "AUTHORISED" });
  },
  XERO_DELETE_PAYMENT: (b, a) => {
    const p = all(b, "Payment").find((y) => y.PaymentID === a.payment_id);
    need(p && p.Status !== "DELETED", "Payment not found");
    p.Status = "DELETED";
    return { Payments: [p] };
  },
  XERO_LIST_BANK_TRANSACTIONS: (b, a) => list(b, "BankTransaction", "BankTransactions", a),
  XERO_CREATE_BANK_TRANSACTION: (b, a) => {
    contact(b, a.ContactID);
    return add(b, "BankTransaction", "BankTransactions", "BankTransactionID", { ...a, Status: "AUTHORISED", Total: xeroSum(b, a.LineItems) });
  },
  XERO_CREATE_BANK_TRANSFER: (b, a) => add(b, "BankTransfer", "BankTransfers", "BankTransferID", { ...a, Amount: a.amount }, a.idempotency_key),
  XERO_GET_BANK_SUMMARY_REPORT: (b) => ({ Reports: [{ Rows: [{ RowType: "Section", Rows: all(b, "Account").filter((c) => c.Type === "BANK").map((c) => ({ RowType: "Row", Cells: [c.Name, "0.00", "0.00", "0.00", (balanceOf(b, c.AccountID) / 100).toFixed(2)].map((Value) => ({ Value, Attributes: [{ Id: "accountID", Value: c.AccountID }] })) })) }] }] }),
};

/** Runs one tool. Null when it isn't about the books. */
export function runBook(b, tool, args) {
  const work = (b.app === "quickbooks" ? quick : xero)[tool];
  if (!work) return null;
  b.calls[tool] = (b.calls[tool] ?? 0) + 1;
  if (b.refuse && tool.includes(b.refuse.tool)) {
    const { message } = b.refuse;
    b.refuse = null;
    throw new No(message);
  }
  const data = work(b, args);
  if (b.lose && tool.includes(b.lose)) {
    b.lose = null;
    throw new Lost("Lost the answer");
  }
  return structuredClone(data);
}
