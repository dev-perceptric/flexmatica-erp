"use client";

import { useEffect, useRef, useState } from "react";
import { useDb } from "../Db";
import { ArrowLeft, ArrowRight, Download, Refresh, ScrollText, Signature, X } from "../Icons";
import { Modal } from "../Overlay";
import { AgencyMark, downloadPdf, QuotePaper } from "../QuotePaper";
import { Button, Checkbox, Empty, ErrorNote, Field, Input, Loading, Notice, TextArea, useAddressTab, useLoad } from "../ui";
import { formatMoney } from "@/lib/books/money";
import { fmtDay } from "@/lib/format";
import type { LiveQuote, OpenQuote } from "@/lib/openQuote";
import { plainError, withRetry } from "@/lib/retry";
import { box } from "@/lib/quotes";

const STEPS = ["review", "sign"] as const;

/** What the client gets from the link: read the quote, add extras, sign or decline it. */
export function PublicQuote({ token }: { token: string }) {
  const sb = useDb();
  const open = useLoad(async () => {
    const { data, error } = await withRetry(() => sb.rpc("quote_open", { p_token: token }));
    if (error) throw new Error(error.message);
    return { quote: data as OpenQuote | null };
  }, `open:${token}`);
  // Why the page moved on by itself. Kept here because a new version of the quote starts its page afresh.
  const [note, setNote] = useState("");
  const q = open.data?.quote;
  const live = q && (q.state === "open" || q.state === "signed") ? q : null;

  // Email scanners open links too, so it counts as opened only once it has been on a real screen for a moment.
  const state = q?.state;
  useEffect(() => {
    if (state !== "open") return;
    let t: ReturnType<typeof setTimeout> | undefined;
    const look = () => {
      clearTimeout(t);
      if (document.visibilityState === "visible") t = setTimeout(() => void sb.rpc("quote_seen", { p_token: token }).then(() => {}), 1000);
    };
    look();
    document.addEventListener("visibilitychange", look);
    return () => {
      clearTimeout(t);
      document.removeEventListener("visibilitychange", look);
    };
  }, [state, sb, token]);

  if (!open.data)
    return (
      <main className="min-h-dvh bg-canvas p-6">
        {open.error ? <Empty title="Connection problem" action={<Button onClick={open.reload}><Refresh size={14} /> Try again</Button>} /> : <div className="mx-auto max-w-[680px]"><Loading /></div>}
      </main>
    );
  if (live) return <Live key={`${live.version}:${live.state}`} q={live} token={token} reload={open.reload} note={note} setNote={setNote} />;
  const ask = q ? `Please contact ${q.agency} for a new link.` : "Please check the address.";
  const words = { updating: ["Quote revision in progress", "The new version will be available at this link."], declined: ["Quote declined", `For any changes, please contact ${q?.agency}.`], expired: ["Expired quote", ask], none: ["Invalid link", ask] }[(q?.state as "updating" | "declined" | "expired") ?? "none"];
  return (
    <main className="min-h-dvh bg-panel">
      {q ? (
        <div className="px-5 pt-6 sm:px-8">
          <AgencyMark name={q.agency} logo={q.logo} />
        </div>
      ) : null}
      <Empty figure={q?.state === "updating" ? "format" : q?.state === "declined" ? "query" : "padlock"} title={words[0]!}>
        {words[1]}
      </Empty>
    </main>
  );
}

function Live({ q, token, reload, note, setNote }: { q: LiveQuote; token: string; reload: () => void; note: string; setNote: (s: string) => void }) {
  const sb = useDb();
  const [step, setStep] = useAddressTab(`/q/${token}`, STEPS, "review");
  const [picked, setPicked] = useState(() => new Set(q.lines.filter((l) => l.picked).map((l) => l.id)));
  const [declining, setDeclining] = useState(false);
  const [name, setName] = useState("");
  const [agreed, setAgreed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const top = useRef<HTMLElement>(null);
  const signed = q.state === "signed";
  const lines = q.lines.map((l) => (l.optional ? { ...l, picked: picked.has(l.id) } : l));
  const money = (n: number) => formatMoney(n, q.currency);
  const [month, once] = [box(lines, "month", q.tax_bp).total, box(lines, "once", q.tax_bp).total];
  const totals = [month ? `${money(month)} per month` : "", once ? `${money(once)} one-time` : ""].filter(Boolean);
  const go = (to: (typeof STEPS)[number]) => {
    setError("");
    setNote("");
    setStep(to);
    top.current?.scrollTo({ top: 0 });
  };

  async function sign(e: React.FormEvent) {
    e.preventDefault();
    if (busy) return;
    if (name.trim().length < 2) return setError("Full name required");
    if (!agreed) return setError("Agreement required");
    setBusy(true);
    setError("");
    const { error: failed } = await sb.rpc("quote_sign", { p_token: token, p_version: q.version, p_name: name, p_picked: [...picked] });
    setBusy(false);
    if (!failed) return reload();
    // Someone else signed it, or it changed while they were reading: show how it is now.
    if (/has changed|already signed|has expired/.test(failed.message)) {
      go("review");
      setNote(plainError(failed.message));
      return reload();
    }
    setError(plainError(failed.message, "Submission failed. Please try again."));
  }

  const paper = (extra?: React.ReactNode) => <QuotePaper q={{ ...q, lines }} signed={signed} onPick={signed ? undefined : (id, on) => setPicked((now) => { const next = new Set(now); if (on) next.add(id); else next.delete(id); return next; })}>{extra}</QuotePaper>;
  const pdf = (
    <Button variant="ghost" onClick={() => downloadPdf(token)}>
      <Download size={14} /> Download PDF
    </Button>
  );
  return (
    <main ref={top} className="flex h-dvh flex-col overflow-y-auto overscroll-contain bg-canvas">
      <div className="mx-auto w-full max-w-[680px] flex-1 space-y-4 px-3 py-4 sm:px-6 sm:py-10">
        {q.mine ? <Notice message="Client view. Signing is limited to the client." /> : null}
        {signed ? (
          <>
            <Done q={q}>{pdf}</Done>
            {paper(q.terms.trim() ? <Agreement terms={q.terms} /> : null)}
          </>
        ) : step === "review" ? (
          <>
            {note ? <ErrorNote message={note} /> : null}
            {paper()}
            <div className="flex flex-wrap justify-center gap-2 py-1">
              {pdf}
              <Button variant="plain" disabled={q.mine} onClick={() => setDeclining(true)}>
                <X size={14} /> Decline
              </Button>
            </div>
          </>
        ) : (
          <>
            <button type="button" onClick={() => go("review")} className="flex min-h-8 items-center gap-1.5 text-muted hover:text-ink">
              <ArrowLeft size={14} /> Back to quote
            </button>
            <form onSubmit={sign} className="space-y-5 rounded-2xl bg-panel p-5 shadow-card sm:p-8">
              {q.terms.trim() ? (
                <div className="border-b border-line pb-6">
                  <Agreement terms={q.terms} />
                </div>
              ) : null}
              <div>
                <h1 className={HEAD}>
                  <Signature /> Signature
                </h1>
                <p className="mt-2 text-[14px] wrap-anywhere text-muted">
                  {q.title}: {totals.join(", ")}
                </p>
              </div>
              <Field label="Full name">
                <Input aria-label="Full name" autoComplete="name" maxLength={200} disabled={q.mine} className="!h-11 text-[16px]" value={name} onChange={(e) => { setName(e.target.value); setError(""); }} />
              </Field>
              <label className="flex cursor-pointer items-start gap-3 text-[14px]">
                <Checkbox className="mt-0.5" checked={agreed} disabled={q.mine} onChange={(on) => { setAgreed(on); setError(""); }} />
                <span className="min-w-0 flex-1">{q.agree}</span>
              </label>
              {error ? <ErrorNote message={error} /> : null}
              <Button type="submit" busy={busy} disabled={q.mine} className="w-full">
                <Signature size={14} /> Sign quote
              </Button>
            </form>
          </>
        )}
      </div>
      {!signed && step === "review" ? (
        <div className="sticky bottom-0 border-t border-line bg-panel px-4 pt-3 pb-[max(12px,env(safe-area-inset-bottom))]">
          <div className="mx-auto flex max-w-[632px] flex-wrap items-center gap-x-4 gap-y-2">
            <p aria-live="polite" className="min-w-0 flex-1 basis-40 leading-snug tabular-nums">
              {totals.map((t, i) => (
                <span key={i} className={`block ${i ? "text-muted" : "text-[15px] font-semibold"}`}>
                  {t}
                </span>
              ))}
            </p>
            <Button className="shrink-0" onClick={() => go("sign")}>
              Continue <ArrowRight size={14} />
            </Button>
          </div>
        </div>
      ) : null}
      {declining ? <Decline q={q} token={token} onClose={() => setDeclining(false)} onDone={reload} /> : null}
    </main>
  );
}

/** The one moment worth celebrating. */
function Done({ q, children }: { q: LiveQuote; children: React.ReactNode }) {
  return (
    <section className="flex flex-col items-center px-5 pt-4 pb-6 text-center sm:px-8">
      <span className="rise flex size-12 items-center justify-center rounded-full bg-success-soft text-success">
        <svg aria-hidden viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.4} strokeLinecap="round" strokeLinejoin="round" className="draw-check size-6">
          <path d="M20 6 9 17l-5-5" />
        </svg>
      </span>
      <h1 className="rise mt-4 text-[24px] font-semibold [--d:60ms]">Signature complete</h1>
      <p className="rise mt-2 max-w-sm text-[14px] wrap-anywhere text-muted [--d:110ms]">
        Signed by {q.signed_by} on {fmtDay(q.signed_on, { year: true })}. {q.agency} will contact you regarding payment.
      </p>
      <div className="rise mt-5 [--d:170ms]">{children}</div>
    </section>
  );
}

const HEAD = "flex items-center gap-2 text-[16px] font-semibold [&_svg]:size-4 [&_svg]:text-muted";

const Agreement = ({ terms }: { terms: string }) => (
  <section aria-label="Service agreement">
    <h2 className={HEAD}>
      <ScrollText /> Service agreement
    </h2>
    <p className="mt-3 text-[14px] leading-relaxed whitespace-pre-wrap wrap-anywhere text-body">{terms.trim()}</p>
  </section>
);

function Decline({ q, token, onClose, onDone }: { q: LiveQuote; token: string; onClose: () => void; onDone: () => void }) {
  const sb = useDb();
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function send() {
    if (busy) return;
    setBusy(true);
    const { error: failed } = await sb.rpc("quote_decline", { p_token: token, p_version: q.version, p_reason: reason });
    if (!failed) return onDone();
    setBusy(false);
    setError(plainError(failed.message, "Submission failed. Please try again."));
  }
  return (
    <Modal
      title="Decline reason"
      onClose={onClose}
      submit
      locked={busy}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="danger" busy={busy} onClick={() => void send()}>
            Decline quote
          </Button>
        </>
      }
    >
      <Field label={`Message to ${q.agency} (optional)`}>
        <TextArea aria-label="Reason" autoFocus rows={3} maxLength={1000} value={reason} onChange={(e) => setReason(e.target.value)} />
      </Field>
      {error ? <ErrorNote message={error} /> : null}
    </Modal>
  );
}
