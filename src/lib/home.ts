// Home's rows in words (docs/logic.md, section 10). The database decides what's on the list: home_needs in db/007_home.sql.
// Its one import has none of its own, so tests load it directly.
import { PROBLEM, type Problem } from "./events.ts";

export type Kind = "failed" | "overdue" | "dispute" | "held" | "unpaid" | "declined" | "price_no" | "expired" | "waiting" | "approval" | "met" | "undelivered" | "lead" | "raise" | "books" | "move" | "old_payment" | "usage" | "over" | "hook" | "trouble" | "cards" | "paused" | "mate";
export type Need = {
  kind: Kind;
  company: string;
  name: string;
  currency?: string;
  /** Owed, disputed or on hold. */
  amount?: number;
  /** A quote's totals. */
  month?: number;
  quarter?: number;
  year?: number;
  once?: number;
  quote?: string;
  /** A contract without a quote. */
  agreement?: string;
  /** An invoice the agency wrote. */
  sale?: string;
  number?: number;
  token?: string;
  /** When it happened, or a failed card's next attempt. */
  day?: string | null;
  note?: string | null;
  count?: number;
  /** How many clients those are about. */
  clients?: number;
  /** Increases sent together, still without an answer from some. */
  raise?: string;
  /** The one client this is about, when it's only one, and how many asked for a change. */
  move?: string | null;
  changes?: number;
  /** Entries the agency's books didn't take, and whether the Stripe account there holds another amount. */
  app?: "quickbooks" | "xero";
  off?: boolean;
  /** Another app that isn't told any more: "web" or "slack" is its `title`. */
  hook?: string;
  /** Only a new card or bank account helps. */
  card?: boolean;
  /** Signed, and the time to pay is over. */
  late?: boolean;
  viewed?: boolean;
  /** An email that didn't arrive: which one, whether it can go out once more as it was, and whether it was marked as spam. */
  email?: string;
  again?: boolean;
  spam?: boolean;
  /** A finished meeting and its name. */
  meeting?: string;
  title?: string;
};

/** The page of the app where a row is dealt with. */
export function placeOf(n: Need): string {
  if (n.kind === "mate") return "/settings/team";
  if ((n.kind === "trouble" || n.kind === "cards") && !n.company) return "/clients";
  if (n.hook) return "/settings/integrations";
  if (n.kind === "usage" || n.kind === "over") return "/payments/variable";
  if (n.kind === "move" || n.kind === "old_payment") return n.move ? `/clients/moves/${n.move}` : `/clients/moves?view=${n.kind === "move" ? "pending" : "old"}`;
  if (n.app) return `/settings/accounting${n.count ? "/entries?view=review" : ""}`;
  if (n.raise) return "/clients/increases";
  if (n.agreement) return `/contracts/sign/${n.agreement}`;
  if (n.quote) return `/quotes/${n.quote}`;
  if (n.sale) return `/invoices/${n.sale}`;
  return `/clients/${n.company}${n.kind === "lead" || n.kind === "met" || n.kind === "undelivered" ? "" : "/billing"}`;
}

/** What's going on, in one line. `date` writes a day out. */
export function needWords(n: Need, date: (day: string) => string): string {
  const day = n.day ? date(n.day) : "";
  const what = n.agreement ? n.title : `Quote ${n.number}`;
  switch (n.kind) {
    case "overdue":
      return `Invoice ${n.number}, due ${day}`;
    case "failed":
      return `${n.sale ? `Invoice ${n.number}. ` : ""}${n.note ?? "Payment declined by the bank"}. ${n.card ? "New payment method required" : day ? `Next attempt: ${day}` : "No further attempts"}`;
    case "dispute":
      return `Payment of ${day}. Response required in Stripe`;
    case "held":
      return `${n.count} ${n.count === 1 ? "invoice" : "invoices"} on hold`;
    case "unpaid":
      return `Quote ${n.number}, signed ${day}${n.note ? `. ${n.note}` : ""}${n.late ? ". Payment period ended" : ""}`;
    case "declined":
      return `${what}, ${n.note ? `“${n.note}”` : `declined ${day}`}`;
    case "price_no":
      return `Price increase ${n.note ? `“${n.note}”` : `declined ${day}`}`;
    case "expired":
      return `${what}, expired ${day}`;
    case "waiting":
      return `${what}, ${n.viewed ? `viewed ${day}` : `sent ${day}, not viewed`}`;
    case "approval":
      return `Requested ${day}`;
    case "raise":
      return `Requested ${day}`;
    case "move":
      return [n.changes ? `${n.changes} requested a change` : "", `First payment ${n.count === 1 ? "" : "from "}${day}`].filter(Boolean).join(". ");
    case "old_payment":
      return `First payment here ${n.count === 1 ? "" : "from "}${day}. Please end the old payment before that day`;
    case "usage":
      return n.count === 1 ? `${n.title}. Charged from ${day}` : `${n.count} amounts. Charged from ${day}`;
    case "over":
      return `${n.count === 1 ? n.title : `${n.count} amounts`} above the agreed maximum. Requested ${day}`;
    case "books":
      return n.count ? `${n.count} ${n.count === 1 ? "entry" : "entries"} to review` : "Stripe balance differs from the synced entries";
    case "hook":
      return n.note ? PROBLEM[n.note as Problem] : "";
    case "trouble":
      return "An invoice or charge could not be completed. It is tried again every hour";
    case "cards":
      return `${n.count === 1 ? "A new payment method is" : "New payment methods are"} required before the next payment`;
    case "paused":
      return "Billing paused since the dispute";
    case "undelivered":
      return `${n.number ? `Quote ${n.number}, ` : n.title ? `${n.title}, ` : ""}${n.note}${n.spam ? ". Marked as spam" : ""}`;
    case "mate":
      return n.spam ? "Marked our emails as spam, so alerts no longer arrive" : "This address refuses our emails, so alerts don't arrive";
    case "met":
      return `${n.title}, ${day}`;
    case "lead":
      return `Added ${day}`;
  }
}
