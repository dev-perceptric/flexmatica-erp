import assert from "node:assert/strict";
import { test } from "node:test";
import { ComposioError } from "../src/lib/composio.ts";
import { entryLink, rateWords, suggest } from "../src/lib/syncWords.ts";
import { kindOf, ledger, lineTaxes, major, reasonOf, shares, taxes, type Setup } from "../src/lib/ledger.ts";

test("a tax split over lines adds up to the invoice's own tax", () => {
  assert.deepEqual(taxes([180_000, 99_999], 23_100), [14_850, 8250]);
  for (const lines of [[333, 333, 334], [1, 1, 1], [100_000], [0, 0]]) assert.equal(taxes(lines, 83).reduce((a, b) => a + b, 0), 83);
  assert.equal(major(303_099, "USD"), 3030.99);
  assert.equal(major(500, "JPY"), 500);
});

test("what an error means", () => {
  assert.equal(kindOf(new ComposioError("x", 0)), "again");
  assert.equal(kindOf(new ComposioError("x", 503)), "again");
  assert.equal(kindOf(new ComposioError("ThrottleExceeded: too many requests", 200)), "again");
  assert.equal(kindOf(new ComposioError("invalid_grant", 200, true)), "gone");
  assert.equal(kindOf(new ComposioError("Amount is more than the balance", 200)), "no");
  assert.equal(kindOf(new TypeError("fetch failed")), "again");
  assert.equal(reasonOf(new ComposioError('QUICKBOOKS_CREATE_CUSTOMER: {"Fault":{"Error":[{"Message":"Duplicate","Detail":"The name \\"A\\" exists."}]}}', 200)), "Duplicate");
  assert.equal(reasonOf(new ComposioError("XERO_CREATE_PAYMENT: The period is locked", 200)), "The period is locked");
});

/** A desk whose every request is answered in turn. */
function desk(provider: "quickbooks" | "xero", ...answers: unknown[]) {
  const asked: { tool: string; args: Record<string, unknown> }[] = [];
  const fetcher = (async (url: string, init: RequestInit) => {
    asked.push({ tool: url.split("/").at(-1)!, args: JSON.parse(init.body as string).arguments });
    return new Response(JSON.stringify({ data: answers.shift() ?? {}, successful: true, error: null }), { status: 200 });
  }) as unknown as typeof fetch;
  return { asked, l: ledger({ provider, ws: "w", account: "ca", company: provider === "xero" ? "t1" : null, net: { env: { COMPOSIO_API_KEY: "k" }, fetcher, sleep: async () => {} } }) };
}
const setup: Setup = { country: "US", income: { id: "12", name: "" }, taxes: { 825: { id: "21", name: "" } }, clearing: { id: "50", name: "" }, fees: { id: "4", name: "" }, bank: { id: "1", name: "" }, manual: { id: "1", name: "" }, payee: null };
const bill = { due: "2026-12-10", subtotal: 100, tax: 8, amount: 108, bp: 825, lines: [{ name: "SEO", description: "", qty: 1, price: 100 }] };
const work = { client: "31", doc: "1001", day: "2026-12-01", mark: "abc", currency: "USD", bill };

test("an invoice that is there already is used and not made again", async () => {
  const { asked, l } = desk("quickbooks", { QueryResponse: { Invoice: [{ Id: "7", SyncToken: "0", DocNumber: "1001", TotalAmt: 1.08, PrivateNote: "Flexmatica abc" }] } });
  assert.deepEqual(await l.invoice(setup, work), { id: "7", number: "1001", total: 108 });
  assert.equal(asked.length, 1);
});

test("in Xero every request names the organization, and quotes can't break out of a filter", async () => {
  const { asked, l } = desk("xero", {}, {}, { Contacts: [{ ContactID: "c1", Name: "A" }] });
  await l.clients('A" OR 1==1', 'b"@x.test');
  assert.deepEqual(asked.map((a) => a.args.where), ['EmailAddress=="b@x.test"', 'Name=="A OR 1==1"']);
  assert.ok(asked.every((a) => a.args.tenant_id === "t1"));
  const quick = desk("quickbooks");
  await quick.l.clients("O'Neil", null);
  assert.equal(quick.asked[0]!.args.query, "SELECT * FROM Customer WHERE Active = true AND DisplayName = 'O\\'Neil' MAXRESULTS 1000");
});

test("an answer without an id is not taken for done", async () => {
  const { l } = desk("quickbooks", {}, {});
  await assert.rejects(l.invoice(setup, work), (e: ComposioError) => kindOf(e) === "again");
});

test("a no inside a batch counts as a no", async () => {
  const { l } = desk("quickbooks", { QueryResponse: { Payment: [{ Id: "9", SyncToken: "2" }] } }, { BatchItemResponse: [{ bId: "1", Fault: { Error: [{ Message: "Stale", Detail: "Someone changed it." }] } }] });
  await assert.rejects(l.unpay("9", "k"), (e: ComposioError) => kindOf(e) === "no");
});

test("the likely accounts are filled in, and what isn't clear stays empty", () => {
  const named = (...names: string[]) => names.map((name) => ({ id: name, name }));
  const o = { currency: "USD", country: "US", income: named("Hours", "Marketing services"), fees: named("Advertising", "Bank fees"), banks: named("PayPal", "Business Checking", "Stripe"), taxes: named("Texas 8.25%", "Old 18.25%", "20.0% S", "No VAT") };
  assert.deepEqual(suggest(o, [0, 825, 2000, 500]), { income: "Marketing services", fees: "Bank fees", bank: "Business Checking", manual: "Business Checking", clearing: "Stripe", taxes: { 0: "No VAT", 825: "Texas 8.25%", 2000: "20.0% S", 500: "" } });
  assert.deepEqual(suggest({ ...o, income: [], fees: [], banks: [], taxes: [] }, []), { income: "", fees: "", bank: "", manual: "", clearing: "new", taxes: {} });
  assert.equal(rateWords(825), "8.25%");
});

test("an entry opens at its own page", () => {
  assert.equal(entryLink("quickbooks", "invoice", "7", 1), "https://app.qbo.intuit.com/app/invoice?txnId=7");
  assert.equal(entryLink("quickbooks", "fee", "7", -5), "https://app.qbo.intuit.com/app/deposit?txnId=7");
  assert.equal(entryLink("xero", "payment", "7", 1), null);
  assert.equal(entryLink("xero", "invoice", null, 1), null);
});

test("an invoice with several tax rates keeps each line's own, in the tax and in a refund", () => {
  const l = (price: number, bp: number) => ({ name: "", description: "", qty: 1, price, bp });
  const two = { due: "", subtotal: 140_000, tax: 1650, amount: 141_650, bp: 825, lines: [l(120_000, 0), l(20_000, 825)] };
  assert.deepEqual(lineTaxes(two), [0, 1650]);
  assert.deepEqual(shares(141_650, two), [{ bp: 0, net: 120_000, tax: 0 }, { bp: 825, net: 20_000, tax: 1650 }]);
  for (const n of [1, 999, 70_825]) assert.equal(shares(n, two).reduce((s, x) => s + x.net + x.tax, 0), n);
  const three = { ...two, tax: 4_001, bp: 2000, lines: [l(10_000, 500), l(0, 0), l(17_500, 2000)] };
  assert.deepEqual(lineTaxes(three), [500, 0, 3501], "the cent that rounding left goes to the last");
  const one = { ...two, subtotal: 100, tax: 8, amount: 108, lines: [{ name: "", description: "", qty: 1, price: 100 }] };
  assert.deepEqual([lineTaxes(one), shares(54, one)], [[8], [{ bp: 825, net: 50, tax: 4 }]]);
});

test("an invoice of ours proves which QuickBooks company it is", async () => {
  const has = (note: string) => desk("quickbooks", { QueryResponse: { Invoice: [{ Id: "7", SyncToken: "0", PrivateNote: note }] } }).l.holds([{ remote: "7", mark: "abc" }]);
  assert.deepEqual([await has("Flexmatica abc"), await has("Flexmatica xyz")], [true, false], "the same number in another company is theirs");
});
