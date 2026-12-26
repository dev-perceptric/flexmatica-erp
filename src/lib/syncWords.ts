// What the accounting sync is called on screen, and the first guess at which account is which (docs/logic.md, section 29).
import type { Provider } from "./composio.ts";
import type { Choice, Options } from "./ledger.ts";

export type EntryKind = "invoice" | "void" | "payment" | "unpay" | "refund" | "refund_back" | "fee" | "payout" | "payout_back";
export type EntryState = "waiting" | "sent" | "failed" | "needs" | "skipped";
export const ENTRY: Record<EntryKind, string> = { invoice: "Invoice", void: "Cancelled invoice", payment: "Payment", unpay: "Returned payment", refund: "Refund", refund_back: "Returned refund", fee: "Stripe fees", payout: "Payout", payout_back: "Failed payout" };
export const STATE: Record<EntryState, { label: string; tone: "sky" | "green" | "red" | "amber" | "gray" }> = {
  waiting: { label: "Pending", tone: "sky" },
  sent: { label: "Synced", tone: "green" },
  failed: { label: "Failed", tone: "red" },
  needs: { label: "Action required", tone: "amber" },
  skipped: { label: "Skipped", tone: "gray" },
};

const QUICK: Partial<Record<EntryKind, string>> = { invoice: "invoice", void: "creditmemo", payment: "recvpayment", refund: "refundreceipt", refund_back: "salesreceipt", payout: "transfer", payout_back: "transfer" };
/** The entry's own page in the agency's books, where it has one. */
export function entryLink(p: Provider, kind: EntryKind, id: string | null, amount: number): string | null {
  if (!id) return null;
  if (p === "quickbooks") {
    const page = kind === "fee" ? (amount < 0 ? "deposit" : "expense") : QUICK[kind];
    return page ? `https://app.qbo.intuit.com/app/${page}?txnId=${encodeURIComponent(id)}` : null;
  }
  if (kind === "invoice" || kind === "void") return `https://go.xero.com/AccountsReceivable/View.aspx?InvoiceID=${encodeURIComponent(id)}`;
  if (kind === "refund" || kind === "refund_back" || kind === "fee") return `https://go.xero.com/Bank/ViewTransaction.aspx?bankTransactionID=${encodeURIComponent(id)}`;
  return null;
}

/** 825 is "8.25%". */
export const rateWords = (bp: number) => `${bp / 100}%`;

export type Picks = { income: string; fees: string; bank: string; manual: string; clearing: string; taxes: Record<string, string> };
/** The likely ones by name. Everything stays open to change, and what isn't clear stays empty. */
export function suggest(o: Options, rates: number[]): Picks {
  const by = (list: Choice[], ...words: RegExp[]) => {
    for (const w of words) {
      const found = list.find((x) => w.test(x.name));
      if (found) return found.id;
    }
    return "";
  };
  const only = (list: Choice[]) => (list.length === 1 ? list[0]!.id : "");
  const stripe = by(o.banks, /^stripe\b/i);
  const banks = o.banks.filter((b) => b.id !== stripe && !/undeposited|paypal|petty|cash on hand/i.test(b.name));
  const bank = by(banks, /check|current|business/i) || (banks[0]?.id ?? "");
  return {
    income: by(o.income, /marketing|agency/i, /\bservices?\b/i, /\bsales\b/i) || only(o.income),
    fees: by(o.fees, /stripe/i, /merchant/i, /(bank|payment|processing).*(fee|charge)/i) || only(o.fees),
    bank,
    manual: bank,
    clearing: stripe || "new",
    taxes: Object.fromEntries(rates.map((bp) => [bp, (o.taxes.find((t) => t.rate === bp) ?? o.taxes.find((t) => new RegExp(`(^|[^\\d.])${bp % 100 ? `${String(bp / 100).replace(".", "\\.")}0*` : `${bp / 100}(\\.0+)?`}\\s*%`).test(t.name)) ?? (bp === 0 ? o.taxes.find((t) => /^(no|zero|exempt|out of scope)/i.test(t.name)) : undefined))?.id ?? ""])),
  };
}
