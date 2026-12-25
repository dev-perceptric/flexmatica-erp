import type { Sent } from "./contracts/place.ts";
import type { Values } from "./contracts/words.ts";
import type { Slide } from "./proposal.ts";
import type { Line, Starts } from "./quotes.ts";

/** What signing leads to (pay_terms in db/003_payments.sql). `statement` is the sentence the client agrees to. */
export type PayTerms = {
  due: number;
  month: number;
  /** Their whole monthly payment, with what they already pay. */
  monthly: number;
  first_on: string | null;
  joins: boolean;
  mode: "payment" | "setup" | "card" | "none";
  card: { brand: string; last4: string } | null;
  statement: string;
  ready: boolean;
};

/** What a quote's link gives back (quote_open in db/002_quotes.sql). Only an open or signed one says what's in it. */
export type OpenQuote =
  | { state: "updating" | "declined" | "expired"; agency: string; logo: string | null }
  | {
      state: "open" | "signed";
      agency: string;
      logo: string | null;
      /** A teammate is looking at their own quote. */
      mine: boolean;
      client: string;
      person: string | null;
      number: number;
      version: number;
      title: string;
      intro: string;
      lines: Line[];
      tax_bp: number;
      starts: Starts;
      min_months: number;
      expires_on: string;
      currency: string;
      /** The words of a written contract, filled in. */
      terms: string;
      proposal: Slide[];
      sent_on: string;
      contract: Sent | null;
      mark: string | null;
      initials: string | null;
      agree: string;
      signed_by: string | null;
      signed_on: string | null;
      /** Signed and not paid: what they agree to pay. */
      pay: (PayTerms & { pay_by: string; late: boolean; started: boolean }) | null;
      /** Paid: what was paid, and what comes next when there is a monthly payment. */
      receipt: { on: string; amount: number | null; brand: string | null; last4: string | null; url: string | null; monthly: number | null; next_on: string | null; invoice: string | null; bill: string | null } | null;
    };
/** The contract with the extras they picked (contract_preview in db/012_contracts.sql). `key` stands for what was shown. */
export type ContractPreview = { values: Values; terms: string; key: string };
export type LiveQuote = Extract<OpenQuote, { state: "open" | "signed" }>;
