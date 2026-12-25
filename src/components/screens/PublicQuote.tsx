"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { useDb } from "../Db";
import { ArrowLeft, ArrowRight, Calendar, CreditCard, Dollar, Download, Hourglass, Lock, Receipt, Refresh, Repeat, ScrollText, ShieldCheck, Signature, X } from "../Icons";
import { Modal } from "../Overlay";
import { AgencyMark, downloadPdf, Fact, QuotePaper, saveFile } from "../QuotePaper";
import { Button, Checkbox, Empty, ErrorNote, Field, Input, Loading, Notice, TextArea, useAddressTab, useLoad } from "../ui";
import { formatMoney } from "@/lib/books/money";
import { fmtDay } from "@/lib/format";
import type { LiveQuote, OpenQuote, PayTerms } from "@/lib/openQuote";
import { plainError, withRetry } from "@/lib/retry";
import { box } from "@/lib/quotes";
import { cardWords } from "./payBits";

const STEPS = ["review", "sign", "pay"] as const;

/** What the client gets from the link: read the quote, add extras, sign it and pay, or decline it. */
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
  // What signing leads to with the extras they picked. The database works it out, so the page can't show other terms.
  const picks = [...picked].sort();
  const ahead = useLoad(async () => {
    if (signed || step !== "sign") return null;
    const { data, error: failed } = await withRetry(() => sb.rpc("pay_preview", { p_token: token, p_picked: picks }));
    if (failed) throw new Error(failed.message);
    return data as PayTerms | null;
  }, `${step}:${picks.join()}:${signed}`);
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
    const { error: failed } = await sb.rpc("quote_sign", { p_token: token, p_version: q.version, p_name: name, p_picked: picks, p_consent: ahead.data?.mode === "none" ? ahead.data.statement : null });
    setBusy(false);
    if (!failed) {
      go("pay");
      return reload();
    }
    if (/payment terms have changed/.test(failed.message)) ahead.reload();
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
        {q.mine ? <Notice message="Client view. Signature and payment are limited to the client." /> : null}
        {signed ? (
          <>
            {q.pay ? <Pay q={q} pay={q.pay} token={token} reload={reload} /> : <Done q={q}>{pdf}</Done>}
            {paper(q.terms.trim() ? <Agreement terms={q.terms} /> : null)}
          </>
        ) : step !== "sign" ? (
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
            <form onSubmit={sign} className={PAPER}>
              {q.terms.trim() ? (
                <div className="border-b border-line pb-6">
                  <Agreement terms={q.terms} />
                </div>
              ) : null}
              <div>
                <h1 className={HEAD}>
                  <Signature /> Signature
                </h1>
                <p className="mt-2 text-[14px] wrap-anywhere text-muted">{q.title}</p>
              </div>
              {ahead.data ? <Terms t={ahead.data} q={q} /> : ahead.error ? <ErrorNote message="Connection problem. Please try again." /> : <Loading />}
              <Field label="Full name">
                <Input aria-label="Full name" autoComplete="name" maxLength={200} disabled={q.mine} className="!h-11 text-[16px]" value={name} onChange={(e) => { setName(e.target.value); setError(""); }} />
              </Field>
              <label className="flex cursor-pointer items-start gap-3 text-[14px]">
                <Checkbox className="mt-0.5" checked={agreed} disabled={q.mine} onChange={(on) => { setAgreed(on); setError(""); }} />
                <span className="min-w-0 flex-1 wrap-anywhere">
                  {q.agree}
                  {ahead.data?.mode === "none" ? ` ${ahead.data.statement}` : ""}
                </span>
              </label>
              {error ? <ErrorNote message={error} /> : null}
              <Button type="submit" busy={busy} disabled={q.mine || !ahead.data} className="w-full">
                <Signature size={14} /> Sign quote
              </Button>
            </form>
          </>
        )}
      </div>
      {!signed && step !== "sign" ? (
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

/** The sums and the day, the same before signing and before paying. */
function Terms({ t, q }: { t: PayTerms; q: LiveQuote }) {
  const money = (n: number) => formatMoney(n, q.currency);
  return (
    <dl className="space-y-2 text-[14px]">
      <Fact icon={<Dollar />} label="Due today">
        <span className="font-semibold tabular-nums">{money(t.due)}</span>
      </Fact>
      {t.month ? (
        <Fact icon={<Repeat />} label={t.joins ? "New monthly total" : "Monthly payment"}>
          <span className="tabular-nums">{money(t.monthly)}</span>
        </Fact>
      ) : null}
      {t.first_on ? (
        <Fact icon={<Calendar />} label={t.joins ? "Effective date" : "First monthly payment"}>
          {fmtDay(t.first_on, { year: true })}
        </Fact>
      ) : null}
      {t.month && q.min_months ? (
        <Fact icon={<Hourglass />} label="Minimum term">
          {q.min_months} months
        </Fact>
      ) : null}
      {t.card ? (
        <Fact icon={<CreditCard />} label="Card">
          {cardWords(t.card)}
        </Fact>
      ) : null}
    </dl>
  );
}

type Answer = { state?: "paid" | "pending" | "open" | "go" | "declined"; url?: string; error?: string };
/** How long the page keeps asking whether the payment went through. */
export const ASK_EVERY = 2500;
export const PAPER = "space-y-5 rounded-2xl bg-panel p-5 shadow-card sm:p-8";
/** Asks our own server about a payment. Losing the connection is an answer too. */
export async function askPay(path: string, body: object): Promise<Answer> {
  try {
    const res = await fetch(path, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    return (await res.json()) as Answer;
  } catch {
    return { error: "Connection problem. Please try again." };
  }
}
/** The browser's Back button from Stripe can bring a page back exactly as it was left, still busy. */
export function useBack(run: () => void) {
  const latest = useRef(run);
  useEffect(() => {
    latest.current = run;
  });
  useEffect(() => {
    const back = (e: PageTransitionEvent) => {
      if (e.persisted) latest.current();
    };
    window.addEventListener("pageshow", back);
    return () => window.removeEventListener("pageshow", back);
  }, []);
}
export const SecureNote = () => (
  <p className="flex items-center justify-center gap-1.5 text-[12px] text-faint">
    <ShieldCheck size={14} /> Secure payment by Stripe
  </p>
);

/** The last step. The card goes in on Stripe's own page, and only Stripe's word makes it paid. */
function Pay({ q, pay, token, reload }: { q: LiveQuote; pay: NonNullable<LiveQuote["pay"]>; token: string; reload: () => void }) {
  const sb = useDb();
  // Someone with a saved card can choose another one, which changes the sentence they agree to.
  const [other, setOther] = useState<PayTerms | null>(null);
  // Back from Stripe, or a payment page still open somewhere: ask before offering to pay.
  const [phase, setPhase] = useState<"asking" | "pending" | "form">(pay.started && !q.mine ? "asking" : "form");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const t = other ?? pay;
  const ask = useCallback((body: object) => askPay(`/api/pay/${token}`, body), [token]);
  useEffect(() => {
    if (phase === "form") return;
    let timer: ReturnType<typeof setTimeout>;
    let live = true;
    const look = async () => {
      const a = await ask({ check: true });
      if (!live) return;
      if (a.state === "paid") return reload();
      if (a.state === "open") return setPhase("form");
      setPhase("pending");
      timer = setTimeout(() => void look(), ASK_EVERY);
    };
    void look();
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [phase, ask, reload]);
  useBack(() => {
    setBusy(false);
    setPhase("asking");
  });

  async function choose(newCard: boolean) {
    setError("");
    if (!newCard) return setOther(null);
    const { data, error: failed } = await sb.rpc("pay_choose", { p_token: token, p_new_card: true });
    if (failed) return setError("Connection problem. Please try again.");
    if (data) setOther(data as PayTerms);
  }
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setError("");
    const a = await ask({ statement: t.statement, newCard: Boolean(other) });
    if (a.state === "go" && a.url) return window.location.assign(a.url);
    setBusy(false);
    if (a.state === "paid") return reload();
    if (a.state === "pending") return setPhase("pending");
    setError(plainError(a.error, "Payment service unavailable. Please try again."));
    if (/terms have changed|period ended|unavailable/.test(a.error ?? "")) {
      setOther(null);
      reload();
    }
  }
  const head = (
    <h1 className={HEAD}>
      <CreditCard /> Payment
    </h1>
  );
  if (phase === "pending" || (phase === "asking" && !q.mine))
    return (
      <section role="status" className={PAPER}>
        {head}
        {phase === "pending" ? <p className="text-[14px] text-muted">Payment confirmation pending. This page updates automatically.</p> : null}
        <Loading />
      </section>
    );
  if (pay.late || !pay.ready)
    return (
      <section className={PAPER}>
        {head}
        <p className="text-[14px] wrap-anywhere text-muted">
          {pay.late ? "Payment period ended." : "Online payment is currently unavailable."} Please contact {q.agency}.
        </p>
      </section>
    );
  return (
    <form onSubmit={submit} className={PAPER}>
      {head}
      <Terms t={t} q={q} />
      {pay.card ? (
        <Button variant="ghost" onClick={() => void choose(!other)}>
          <CreditCard size={14} /> {other ? cardWords(pay.card) : "Other card"}
        </Button>
      ) : null}
      <p className="border-t border-line pt-5 text-[13px] leading-relaxed wrap-anywhere text-muted">{t.statement}</p>
      {error ? <ErrorNote message={error} /> : null}
      <Button type="submit" busy={busy} disabled={q.mine} className="w-full">
        <Lock size={14} /> {t.due ? `Pay ${formatMoney(t.due, q.currency)}` : "Save card"}
      </Button>
      <SecureNote />
    </form>
  );
}

/** The one moment worth celebrating. */
function Done({ q, children }: { q: LiveQuote; children: React.ReactNode }) {
  const router = useRouter();
  const r = q.receipt;
  return (
    <section className="flex flex-col items-center px-5 pt-4 pb-6 text-center sm:px-8">
      <span className="rise flex size-12 items-center justify-center rounded-full bg-success-soft text-success">
        <svg aria-hidden viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.4} strokeLinecap="round" strokeLinejoin="round" className="draw-check size-6">
          <path d="M20 6 9 17l-5-5" />
        </svg>
      </span>
      <h1 className="rise mt-4 text-[24px] font-semibold [--d:60ms]">{r?.amount ? "Payment complete" : "Signature complete"}</h1>
      <dl className="rise mt-5 w-full max-w-sm space-y-2 text-[14px] [--d:110ms]">
        {r?.amount ? (
          <Fact icon={<Dollar />} label="Amount paid">
            <span className="font-semibold tabular-nums">{formatMoney(r.amount, q.currency)}</span>
          </Fact>
        ) : null}
        {r?.last4 ? (
          <Fact icon={<CreditCard />} label="Card">
            {cardWords(r)}
          </Fact>
        ) : null}
        {r?.monthly && r.next_on ? (
          <Fact icon={<Repeat />} label="Next payment">
            <span className="tabular-nums">{formatMoney(r.monthly, q.currency)}</span> on {fmtDay(r.next_on, { year: true })}
          </Fact>
        ) : null}
        <Fact icon={<Signature />} label="Signature">
          {q.signed_by}, {fmtDay(q.signed_on, { year: true })}
        </Fact>
      </dl>
      <div className="rise mt-6 flex flex-wrap justify-center gap-2 [--d:170ms]">
        {r?.invoice ? (
          <Button variant="ghost" onClick={() => saveFile(`/i/${r.invoice}`)}>
            <Receipt size={14} /> Invoice
          </Button>
        ) : null}
        {children}
        {r?.bill ? (
          <Button variant="ghost" onClick={() => router.push(`/b/${r.bill}`)}>
            <CreditCard size={14} /> Billing page
          </Button>
        ) : null}
      </div>
    </section>
  );
}

export const HEAD = "flex items-center gap-2 text-[16px] font-semibold [&_svg]:size-4 [&_svg]:text-muted";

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
