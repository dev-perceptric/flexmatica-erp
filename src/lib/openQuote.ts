import type { Line, Starts } from "./quotes.ts";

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
      terms: string;
      agree: string;
      signed_by: string | null;
      signed_on: string | null;
    };
export type LiveQuote = Extract<OpenQuote, { state: "open" | "signed" }>;
