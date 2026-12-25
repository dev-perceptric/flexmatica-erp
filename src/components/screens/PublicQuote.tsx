"use client";

import { useEffect, useRef, useState } from "react";
import { useDb } from "../Db";
import { ArrowLeft, Download } from "../Icons";
import { Modal } from "../Overlay";
import { AgencyMark, downloadPdf, QuotePaper } from "../QuotePaper";
import { Button, Checkbox, Empty, ErrorNote, Field, Input, Loading, Notice, TextArea, useAddressTab, useLoad } from "../ui";
import { formatMoney } from "@/lib/books/money";
import { fmtDay } from "@/lib/format";
import type { LiveQuote, OpenQuote } from "@/lib/openQuote";
import { plainError, withRetry } from "@/lib/retry";
import { box } from "@/lib/quotes";

const STEPS = ["review", "sign"] as const;

/** What the client gets from the link: read the quote, add extras, sign it or say no. */
export function PublicQuote({ token }: { token: string }) {
  const sb = useDb();
  const open = useLoad(async () => {
    const { data, error } = await withRetry(() => sb.rpc("quote_open", { p_token: token }));
    if (error) throw new Error(error.message);
    return { quote: data as OpenQuote | null };
  }, `open:${token}`);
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
        {open.error ? <Empty title="This didn't load" action={<Button onClick={open.reload}>Try again</Button>} /> : <div className="mx-auto max-w-[680px]"><Loading /></div>}
      </main>
    );
  if (live) return <Live key={`${live.version}:${live.state}`} q={live} token={token} reload={open.reload} />;
  const ask = q ? `Ask ${q.agency} for a new link.` : "Check that you copied all of it.";
  const words = { updating: ["This quote is being updated", "The same link will show it again soon."], declined: ["You said no to this quote", `Changed your mind? Tell ${q?.agency}.`], expired: ["This quote has expired", ask], none: ["This link doesn't work", ask] }[(q?.state as "updating" | "declined" | "expired") ?? "none"];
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

function Live({ q, token, reload }: { q: LiveQuote; token: string; reload: () => void }) {
  const sb = useDb();
  const [step, setStep] = useAddressTab(`/q/${token}`, STEPS, "review");
  const [picked, setPicked] = useState(() => new Set(q.lines.filter((l) => l.picked).map((l) => l.id)));
  const [saying, setSaying] = useState(false);
  const [name, setName] = useState("");
  const [agreed, setAgreed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const top = useRef<HTMLElement>(null);
  const signed = q.state === "signed";
  const lines = q.lines.map((l) => (l.optional ? { ...l, picked: picked.has(l.id) } : l));
  const money = (n: number) => formatMoney(n, q.currency);
  const [month, once] = [box(lines, "month", q.tax_bp).total, box(lines, "once", q.tax_bp).total];
  const totals = [month ? `${money(month)} every month` : "", once ? `${money(once)} once` : ""].filter(Boolean);
  const go = (to: (typeof STEPS)[number]) => {
    setError("");
    setStep(to);
    top.current?.scrollTo({ top: 0 });
  };

  async function sign(e: React.FormEvent) {
    e.preventDefault();
    if (busy) return;
    if (name.trim().length < 2) return setError("Type your full name");
    if (!agreed) return setError("Tick the box to agree");
    setBusy(true);
    setError("");
    const { error: failed } = await sb.rpc("quote_sign", { p_token: token, p_version: q.version, p_name: name, p_picked: [...picked] });
    setBusy(false);
    if (!failed) return reload();
    // Someone else signed it, or it changed while they were reading: show how it is now.
    if (/just changed|already signed|has expired/.test(failed.message)) {
      go("review");
      reload();
    }
    setError(plainError(failed.message, "That didn't go through. Try again."));
  }

  const paper = <QuotePaper q={{ ...q, lines }} signed={signed} onPick={signed ? undefined : (id, on) => setPicked((now) => { const next = new Set(now); if (on) next.add(id); else next.delete(id); return next; })} />;
  const pdf = (
    <Button variant="ghost" onClick={() => downloadPdf(token)}>
      <Download size={14} /> Download PDF
    </Button>
  );
  return (
    <main ref={top} className="flex h-dvh flex-col overflow-y-auto overscroll-contain bg-canvas">
      <div className="mx-auto w-full max-w-[680px] flex-1 space-y-4 px-3 py-4 sm:px-6 sm:py-10">
        {q.mine ? <Notice message="This is what your client sees. Only they can sign." /> : null}
        {signed ? (
          <>
            <Done q={q}>{pdf}</Done>
            {paper}
            {q.terms.trim() ? <Agreement terms={q.terms} /> : null}
          </>
        ) : step === "review" ? (
          <>
            {error ? <ErrorNote message={error} /> : null}
            {paper}
            <div className="flex flex-wrap justify-center gap-2 py-1">
              {pdf}
              <Button variant="plain" disabled={q.mine} onClick={() => setSaying(true)}>
                Say no
              </Button>
            </div>
          </>
        ) : (
          <>
            <button type="button" onClick={() => go("review")} className="flex min-h-8 items-center gap-1.5 text-muted hover:text-ink">
              <ArrowLeft size={14} /> Back to the quote
            </button>
            {q.terms.trim() ? <Agreement terms={q.terms} /> : null}
            <form onSubmit={sign} className="space-y-5 rounded-2xl bg-panel p-5 shadow-card sm:p-8">
              <div>
                <h1 className="text-[20px] font-semibold wrap-anywhere">Sign {q.title}</h1>
                <p className="mt-1.5 text-[14px] wrap-anywhere text-muted">{totals.join(" and ")}</p>
              </div>
              <Field label="Your full name">
                <Input aria-label="Your full name" autoComplete="name" maxLength={200} disabled={q.mine} className="!h-11 text-[16px]" value={name} onChange={(e) => { setName(e.target.value); setError(""); }} />
              </Field>
              <label className="flex cursor-pointer items-start gap-3 text-[14px]">
                <Checkbox className="mt-0.5" checked={agreed} disabled={q.mine} onChange={(on) => { setAgreed(on); setError(""); }} />
                <span className="min-w-0 flex-1">{q.agree}</span>
              </label>
              {error ? <ErrorNote message={error} /> : null}
              <Button type="submit" busy={busy} disabled={q.mine} className="w-full">
                Sign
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
              Continue to sign
            </Button>
          </div>
        </div>
      ) : null}
      {saying ? <SayNo q={q} token={token} onClose={() => setSaying(false)} onDone={reload} /> : null}
    </main>
  );
}

/** The one moment worth celebrating. */
function Done({ q, children }: { q: LiveQuote; children: React.ReactNode }) {
  return (
    <section className="flex flex-col items-center rounded-2xl bg-panel px-5 py-10 text-center shadow-card sm:px-8">
      <span className="rise flex size-12 items-center justify-center rounded-full bg-success-soft text-success">
        <svg aria-hidden viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.4} strokeLinecap="round" strokeLinejoin="round" className="draw-check size-6">
          <path d="M20 6 9 17l-5-5" />
        </svg>
      </span>
      <h1 className="rise mt-4 text-[24px] font-semibold [--d:60ms]">You&apos;re all set</h1>
      <p className="rise mt-2 max-w-sm text-[14px] wrap-anywhere text-muted [--d:110ms]">
        Signed by {q.signed_by} on {fmtDay(q.signed_on, { year: true })}. {q.agency} will be in touch about payment.
      </p>
      <div className="rise mt-5 [--d:170ms]">{children}</div>
    </section>
  );
}

const Agreement = ({ terms }: { terms: string }) => (
  <section aria-label="Service agreement" className="rounded-2xl bg-panel p-5 shadow-card sm:p-8">
    <h2 className="text-[16px] font-semibold">Service agreement</h2>
    <p className="mt-3 text-[14px] leading-relaxed whitespace-pre-wrap wrap-anywhere">{terms.trim()}</p>
  </section>
);

function SayNo({ q, token, onClose, onDone }: { q: LiveQuote; token: string; onClose: () => void; onDone: () => void }) {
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
    setError(plainError(failed.message, "That didn't go through. Try again."));
  }
  return (
    <Modal
      title="Say no to this quote?"
      onClose={onClose}
      submit
      locked={busy}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Go back
          </Button>
          <Button variant="danger" busy={busy} onClick={() => void send()}>
            Say no
          </Button>
        </>
      }
    >
      <Field label={`Tell ${q.agency} why, if you like`}>
        <TextArea aria-label="Reason" autoFocus rows={3} maxLength={1000} value={reason} onChange={(e) => setReason(e.target.value)} />
      </Field>
      {error ? <ErrorNote message={error} /> : null}
    </Modal>
  );
}
