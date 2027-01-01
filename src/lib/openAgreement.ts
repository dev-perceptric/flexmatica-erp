import type { Second, Sent } from "./contracts/place.ts";

/** A contract without a quote. What its link gives back (agreement_open in db/023_signing.sql). */
export type LiveAgreement = {
  state: "open" | "signed";
  agency: string;
  logo: string | null;
  /** A teammate is looking at their own document. */
  mine: boolean;
  client: string;
  name: string;
  version: number;
  expires_on: string;
  /** The words of a written one, filled in. */
  terms: string;
  /** Stands for what was shown, so they sign exactly that. */
  key: string;
  agree: string;
  contract: Sent;
  as: "first" | "second";
  turn: "first" | "second" | null;
  person: string | null;
  signed_by: string | null;
  signed_on: string | null;
  mark: string | null;
  initials: string | null;
  second: Second | null;
  /** The signature this version took back: who signed the last one, and when. */
  replaced?: { name: string; at: string } | null;
  /** Whoever holds this link has opened it before. */
  opened?: boolean;
};
export type OpenAgreement = LiveAgreement | { state: "updating" | "declined" | "expired" | "waiting"; agency: string; logo: string | null };
