import type { Second, Sent, Side } from "./contracts/place.ts";
import type { Values } from "./contracts/words.ts";
import type { Slide } from "./proposal.ts";
import type { Plan } from "./plans.ts";
import type { Line, Pack, Repeat, Starts } from "./quotes.ts";

/** One way to pay: what they saved, a bank account or a card. `statement` is the sentence the client agrees to. */
export type PayWay = { way: "saved" | "bank" | "card"; kind: "card" | "bank"; mode: "payment" | "setup" | "card" | "none"; card: { kind: "card" | "bank"; brand: string; last4: string } | null; statement: string };
/** What signing leads to (pay_terms in db/019_bank.sql). The first of `ways` is also here itself. */
export type PayTerms = PayWay & {
  due: number;
  /** The first of everything that comes back, together. */
  month: number;
  /** What comes back and from when. The month is their whole monthly payment, with what they already pay. */
  repeats: Repeat[];
  first_on: string | null;
  joins: boolean;
  /** The later payments of a payment plan. One without a day waits for the work. */
  plan: { part: number; name: string; amount: number; on: string | null }[];
  ready: boolean;
  ways: PayWay[];
};

export type Move = { on: string; stop: "agency" | "client" };

/** What a quote's link gives back (quote_open in db/002_quotes.sql). Only an open or signed one says what's in it. */
export type OpenQuote =
  | { state: "updating" | "declined" | "expired" | "waiting"; agency: string; logo: string | null; /** One of a client who was moved in. */ day?: boolean }
  | {
      state: "open" | "signed";
      agency: string;
      logo: string | null;
      /** A teammate is looking at their own quote. */
      mine: boolean;
      /** The agency's day. */
      today: string;
      client: string;
      person: string | null;
      number: number;
      version: number;
      title: string;
      intro: string;
      lines: Line[];
      packages: Pack[];
      /** How the one-time work is paid. Empty when that is at once. */
      plan: Plan;
      tax_bp: number;
      starts: Starts;
      min_months: number;
      /** How much the recurring services go up each year, in hundredths of a percent. */
      yearly_bp?: number;
      /** A renewal: the first charge it counts for, and what they pay until then. */
      renews?: { on: string; monthly: number } | null;
      /** A client who already pays the agency somewhere else: the day of the first payment here, and who ends the old one. */
      move?: Move | null;
      expires_on: string;
      currency: string;
      /** Signed, never paid and taken back by the agency. */
      withdrawn?: boolean;
      /** What is new since the version they had, in the agency's words. */
      changes?: string | null;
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
      /** Who the link belongs to, and whose signature is missing. */
      as: "first" | "second";
      turn: "first" | "second" | null;
      /** The second person, when two sign. */
      second: Second | null;
      /** The signature this version took back: who signed the last one, and when. */
      replaced?: { name: string; at: string } | null;
      /** Whoever holds this link has opened it before. */
      opened?: boolean;
      /** Signed and not paid: what they agree to pay. */
      pay: (PayTerms & { pay_by: string; late: boolean; started: boolean; /** Why a payment they made before didn't stay. */ failure: string | null; /** What they picked last time. */ last: PayWay["way"] | null }) | null;
      /** Paid: what was paid, and what comes next when there is a monthly payment. processing: their bank has to confirm it. unpaid: it didn't, and the billing page takes it from here. */
      receipt: { on: string; amount: number | null; state: "paid" | "processing" | "unpaid"; expected_on: string | null; kind: "card" | "bank" | null; brand: string | null; last4: string | null; url: string | null; monthly: number | null; next_on: string | null; invoice: string | null; bill: string | null; /** The page of the invoice a payment plan goes on with, every payment of it, and which page takes what a bank refused. */ sale: string | null; owed: "bill" | "sale" | null; plan: { part: number; name: string; amount: number; on: string | null; state: "coming" | "due" | "processing" | "paid" | "cancelled" }[] | null } | null;
    };
/** The contract with the extras they picked (contract_preview in db/012_contracts.sql). `key` stands for what was shown. */
export type ContractPreview = { values: Values; terms: string; key: string };
/** Whose fields in the contract the holder of this link fills. */
export const sideOf = (q: { as: "first" | "second" }): Side => (q.as === "second" ? "second" : "client");
export type LiveQuote = Extract<OpenQuote, { state: "open" | "signed" }>;
