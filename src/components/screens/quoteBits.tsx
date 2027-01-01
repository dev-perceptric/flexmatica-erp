"use client";

import type { SupabaseClient } from "@supabase/supabase-js";
import { useState } from "react";
import { Building, Plus } from "../Icons";
import { Modal } from "../Overlay";
import { RecordPicker, type RecordName } from "../Records";
import { Button, ErrorNote, Field, useApp, type Tone, type Workspace } from "../ui";
import { notify } from "../Undo";
import { plainError, withRetry } from "@/lib/retry";
import type { Sent } from "@/lib/contracts/place";
import type { Values } from "@/lib/contracts/words";
import { copySlides, type Slide } from "@/lib/proposal";
import { without, type Plan } from "@/lib/plans";
import { copyOffers, type Line, type Pack, type Saved, type Starts, type Status } from "@/lib/quotes";
import { recoin } from "@/lib/readMoney";
import { NewRecord } from "./shared";

export type Signature = { name: string; email: string | null; ip: string | null; on: string; at?: string; values?: Values; fields?: Record<string, string> };
export type Marks = { mark: string; initials: string | null };
export type Quote = {
  id: string;
  number: number;
  company_id: string;
  contact_id: string | null;
  second_id: string | null;
  status: Saved;
  version: number;
  token: string;
  /** The second person's own link. */
  token2: string;
  title: string;
  intro: string;
  lines: Line[];
  packages: Pack[];
  plan: Plan;
  tax_bp: number;
  starts: Starts;
  min_months: number;
  yearly_bp: number;
  /** The running services this one replaces, and not before which day. */
  renews: string[] | null;
  renew_on: string | null;
  expires_on: string | null;
  currency: string;
  sent_at: string | null;
  viewed_at: string | null;
  signed_at: string | null;
  declined_at: string | null;
  decline_reason: string | null;
  signature: Signature | null;
  signature2: Signature | null;
  marks2: Marks | null;
  /** What the first of two people signed, until the second one has. */
  half: { lines: Line[]; terms: string; marks: Marks | null; signature: Signature } | null;
  proposal: Slide[];
  contract_id: string | null;
  /** The contract as it was sent. */
  contract: Omit<Sent, "values" | "filled"> | null;
  pay_by: string | null;
  paid_at: string | null;
  created_at: string;
  updated_at: string;
  /** Signed and not paid, and taken back by the agency. */
  withdrawn_at: string | null;
  /** What is new since the version the client had, in the agency's words. */
  changes: string;
  /** Where the tasks of its services go once it's paid. */
  project_to: "none" | "new" | "old";
  project_id: string | null;
  tasks_at: string | null;
  tasks_problem: string | null;
};
export const QUOTE = "project_to, project_id, tasks_at, tasks_problem, yearly_bp, renews, renew_on, id, number, company_id, contact_id, second_id, status, version, token, token2, title, intro, lines, packages, plan, tax_bp, starts, min_months, expires_on, currency, sent_at, viewed_at, signed_at, declined_at, decline_reason, signature, signature2, marks2, half, proposal, contract_id, contract, pay_by, paid_at, created_at, updated_at, withdrawn_at, changes";

export const STATUS: Record<Status, { label: string; tone: Tone }> = {
  draft: { label: "Draft", tone: "gray" },
  sent: { label: "Sent", tone: "sky" },
  viewed: { label: "Viewed", tone: "violet" },
  partial: { label: "Partly signed", tone: "sky" },
  unpaid: { label: "Payment pending", tone: "amber" },
  signed: { label: "Signed", tone: "green" },
  withdrawn: { label: "Withdrawn", tone: "gray" },
  declined: { label: "Declined", tone: "red" },
  expired: { label: "Expired", tone: "amber" },
};
export const quoteLink = (token: string) => `${window.location.origin}/q/${token}`;

/** Copies a link and says so. `done` can add what else just happened. */
export async function copyLink(link: string, done = "Link copied") {
  try {
    await navigator.clipboard.writeText(link);
    notify(done);
  } catch {
    notify("Couldn't copy the link", { label: "Retry", run: () => void copyLink(link, done) });
  }
}

/** Runs a change, tries hiccups again, and says so in one line when it still fails. */
export async function attempt<T>(run: () => PromiseLike<{ data: T; error: { message: string } | null }>, failed = "Couldn't save"): Promise<{ data: T } | null> {
  const { data, error } = await withRetry(run);
  if (!error) return { data: data as T };
  notify(plainError(error.message, failed));
  return null;
}

/** A new draft. Tax and terms start as on the agency's last quote, so they're set once, with its default proposal and contract. `from` copies a whole quote, for any client, and `start` is what a new one begins with instead. */
export async function makeQuote(sb: SupabaseClient, ws: Workspace, companyId: string, from?: Quote, start?: { proposal: Slide[]; folder_id?: string | null }): Promise<string | null> {
  const same = from?.company_id === companyId;
  // A renewal takes the place of services by name, so its copy is made from the ones that run now.
  if (from?.renews && same) {
    const { data, error } = await sb.rpc("quote_renew_copy", { p_id: from.id });
    if (error) return notify(plainError(error.message, "Couldn't create the quote")), null;
    const made = data as { id: string; same: boolean };
    if (!made.same) notify("The client's services changed since. This renewal starts from the current ones.");
    return made.id;
  }
  const [{ data: last }, { data: people }, { data: contracts }, { data: proposals }] = await Promise.all([
    sb.from("quotes").select("tax_bp, starts, min_months").eq("workspace_id", ws.id).neq("starts", "day").order("number", { ascending: false }).limit(1),
    sb.from("contacts").select("id").eq("workspace_id", ws.id).eq("company_id", companyId).not("email", "is", null).order("created_at").limit(1),
    sb.from("contracts").select("id").eq("workspace_id", ws.id).eq("is_default", true),
    sb.from("proposals").select("slides").eq("workspace_id", ws.id).eq("is_default", true),
  ]);
  const copied = from ? recoin({ ...copyOffers(from), plan: from.plan.map((p) => without(p, "on")) }, from.currency, ws.currency) : null;
  const copy = from ? { title: from.renews ? from.title.replace(/^Renewal: /, "") : from.title, intro: from.intro, ...copied!, tax_bp: from.tax_bp, starts: from.starts, min_months: from.min_months, yearly_bp: from.yearly_bp, proposal: copySlides(from.proposal), contract_id: from.contract_id } : { ...last?.[0], proposal: copySlides((proposals?.[0]?.slides as Slide[] | undefined) ?? []), contract_id: contracts?.[0]?.id ?? null };
  const made = await attempt(() => sb.from("quotes").insert({ workspace_id: ws.id, company_id: companyId, contact_id: (same ? from?.contact_id : null) ?? people?.[0]?.id ?? null, second_id: (same ? from?.second_id : null) ?? null, ...copy, ...start }).select("id").single(), "Couldn't create the quote");
  return made ? (made.data as { id: string }).id : null;
}

/** Asks who it's for, then makes it: a quote, unless `make` makes something else. */
export function NewQuote({ noun = "quote", title = `New ${noun}`, ok = `Create ${noun}`, make: maker = makeQuote, start = null, children, onClose, onMade }: { noun?: string; title?: string; ok?: string; start?: RecordName | null; /** More to choose. */ children?: React.ReactNode; make?: (sb: SupabaseClient, ws: Workspace, companyId: string) => Promise<string | null>; onClose: () => void; onMade: (id: string) => void }) {
  const { sb, ws } = useApp();
  const [client, setClient] = useState<RecordName | null>(start);
  const [adding, setAdding] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function make() {
    if (busy) return;
    if (!client) return setError("Client required");
    setBusy(true);
    const id = await maker(sb, ws, client.id);
    if (id) onMade(id);
    else setBusy(false);
  }
  if (adding)
    return (
      <NewRecord
        type="company"
        picks
        onClose={() => setAdding(false)}
        onMade={async (id) => {
          const { data } = await sb.from("companies").select("id, name").eq("id", id).single();
          setClient(data as RecordName);
          setAdding(false);
        }}
      />
    );
  return (
    <Modal
      title={title}
      onClose={onClose}
      submit
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button busy={busy} onClick={() => void make()}>
            <Plus size={14} /> {ok}
          </Button>
        </>
      }
    >
      <Field icon={<Building />} label="Client" aside={<button type="button" className="flex items-center gap-1 text-[12px] text-muted hover:text-ink" onClick={() => setAdding(true)}><Plus size={12} /> New client</button>}>
        <RecordPicker sb={sb} wsId={ws.id} type="company" value={client} onChange={(c) => { setClient(c); setError(""); }} placeholder="Client name" autoFocus />
      </Field>
      {children}
      {error ? <ErrorNote message={error} /> : null}
    </Modal>
  );
}
