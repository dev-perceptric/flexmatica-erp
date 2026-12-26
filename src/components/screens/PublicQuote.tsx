"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { useDb } from "../Db";
import { SignSteps } from "../SignSteps";
import { ArrowLeft, ArrowRight, Calendar, CalendarClock, CircleAlert, CreditCard, Dollar, Download, Hourglass, Lock, Receipt, Refresh, Repeat, ShieldCheck, Signature, X } from "../Icons";
import { ContractView } from "../ContractView";
import { Modal } from "../Overlay";
import { SlideStack } from "../ProposalEditor";
import { SignatureBox, type Marks, type SignatureHandle } from "../SignatureBox";
import { AgencyMark, downloadPdf, Fact, QuotePaper, saveFile } from "../QuotePaper";
import { Button, Checkbox, Empty, ErrorNote, Field, Input, Loading, Notice, TextArea, useAddressTab, useLoad } from "../ui";
import { formatMoney } from "@/lib/books/money";
import { fmtDay } from "@/lib/format";
import { KINDS, typed } from "@/lib/contracts/place";
import type { ContractPreview, LiveQuote, OpenQuote, PayTerms } from "@/lib/openQuote";
import { plainError, withRetry } from "@/lib/retry";
import { box } from "@/lib/quotes";
import { BANK_WAIT, cardWords, MethodIcon, WayPicker } from "./payBits";

const MID = "mx-auto max-w-[680px]";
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
  const [marks, setMarks] = useState<Marks | null>(null);
  const [filled, setFilled] = useState<Record<string, string>>({});
  /** A field clicked in the contract leads to the box it's filled in. */
  const ask = (what: string) => {
    const at = form.current?.querySelector<HTMLElement>(what === "name" || (what === "signature" && name.trim().length < 2) ? '[aria-label="Full name"]' : what === "signature" ? "[data-signature]" : `[data-ask="${what}"] input, [data-ask="${what}"] button`);
    at?.scrollIntoView({ block: "center", behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
    at?.focus({ preventScroll: true });
  };
  const signature = useRef<SignatureHandle>(null);
  const form = useRef<HTMLFormElement>(null);
  const [agreed, setAgreed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const top = useRef<HTMLElement>(null);
  const signed = q.state === "signed";
  // What signing leads to with the extras they picked. The database works it out, so the page can't show other terms.
  const picks = [...picked].sort();
  const ahead = useLoad(async () => {
    if (signed || step !== "sign") return null;
    const [pay, deal] = await Promise.all([withRetry(() => sb.rpc("pay_preview", { p_token: token, p_picked: picks })), withRetry(() => sb.rpc("contract_preview", { p_token: token, p_picked: picks }))]);
    const failed = pay.error ?? deal.error;
    if (failed) throw new Error(failed.message);
    return pay.data && deal.data ? { pay: pay.data as PayTerms, deal: deal.data as ContractPreview } : null;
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

  // What the contract asks the client to write, besides the name, the date and the signature.
  const asks = (q.contract?.fields ?? []).filter(typed).sort((a, b) => a.page - b.page || a.y - b.y || a.x - b.x);
  const fill = (id: string, value: string) => {
    setFilled((now) => ({ ...now, [id]: value }));
    setError("");
  };
  async function sign(e: React.FormEvent) {
    e.preventDefault();
    if (busy) return;
    const open = asks.find((f) => f.required && !filled[f.id]?.trim());
    if (open) {
      form.current?.querySelector<HTMLElement>(`[data-ask="${open.id}"] input`)?.focus();
      return setError(`${open.label || KINDS[open.kind].label} required`);
    }
    if (name.trim().length < 2) return setError("Full name required");
    if (!agreed) return setError("Agreement required");
    setBusy(true);
    setError("");
    const mine = await signature.current?.make();
    if (!mine) {
      setBusy(false);
      return setError("Signature required");
    }
    const { error: failed } = await sb.rpc("quote_sign", { p_token: token, p_version: q.version, p_name: name, p_picked: picks, p_consent: ahead.data?.pay.mode === "none" ? ahead.data.pay.statement : null, p_key: ahead.data?.deal.key, p_mark: mine.mark, p_initials: mine.initials, p_fields: filled });
    setBusy(false);
    if (!failed) {
      go("pay");
      return reload();
    }
    if (/payment terms have changed|contract has changed/.test(failed.message)) {
      ahead.reload();
      return setError(plainError(failed.message));
    }
    // Someone else signed it, or it changed while they were reading: show how it is now.
    if (/has changed|already signed|has expired/.test(failed.message)) {
      go("review");
      setNote(plainError(failed.message));
      return reload();
    }
    setError(plainError(failed.message, "Submission failed. Please try again."));
  }

  const paper = (extra?: React.ReactNode) => <QuotePaper q={{ ...q, lines }} signed={signed} onPick={signed ? undefined : (id, on) => setPicked((now) => { const next = new Set(now); if (on) next.add(id); else next.delete(id); return next; })}>{extra}</QuotePaper>;
  const slides = <SlideStack slides={q.proposal} d={{ agency: q.agency, logo: q.logo, client: q.client, title: q.title, date: fmtDay(q.sent_on, { year: true }), lines, taxBp: q.tax_bp, currency: q.currency }} />;
  const load = async () => (await withRetry(() => sb.rpc("contract_file", { p_token: token }))).data as string | null;
  const deal = q.contract ? { ...q.contract, values: ahead.data?.deal.values ?? q.contract.values, filled: signed ? q.contract.filled : filled } : null;
  const contract = deal ? <ContractView c={deal} terms={ahead.data?.deal.terms ?? q.terms} me={signed ? { name: q.signed_by ?? "", mark: q.mark, initials: q.initials } : { name, mark: marks?.mark ?? null, initials: marks?.initials ?? null }} signed={signed} load={load} agency={q.agency} logo={q.logo} onAsk={signed || q.mine ? undefined : ask} /> : null;
  // Slides and contracts take the room there is; the price stays a readable column.
  const wide = signed ? Boolean(contract) || q.proposal.length > 0 : step === "sign" ? Boolean(contract) : q.proposal.length > 0;
  const width = !wide ? "max-w-[680px]" : step === "sign" && !signed ? "max-w-[1180px]" : "max-w-[960px]";
  const pdf = (
    <Button variant="ghost" onClick={() => downloadPdf(token)}>
      <Download size={14} /> Download PDF
    </Button>
  );
  return (
    <main ref={top} className="flex h-dvh flex-col overflow-y-auto overscroll-contain bg-canvas">
      {signed && !q.pay ? null : <SignSteps agency={q.agency} logo={q.logo} at={signed ? 2 : step === "sign" ? 1 : 0} />}
      <div className={`mx-auto w-full ${width} flex-1 space-y-4 px-3 py-4 sm:px-6 sm:py-10`}>
        {q.mine ? <Notice message="Client view. Signature and payment are limited to the client." /> : null}
        {signed ? (
          <>
            <div className={MID}>{q.pay ? <Pay q={q} pay={q.pay} token={token} reload={reload} /> : <Done q={q}>{pdf}</Done>}</div>
            {slides}
            <div className={MID}>{paper()}</div>
            {contract}
          </>
        ) : step !== "sign" ? (
          <>
            {note ? <ErrorNote message={note} /> : null}
            {slides}
            <div className={MID}>{paper()}</div>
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
            <div className={contract ? "grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_380px]" : ""}>
            {contract}
            <form ref={form} onSubmit={sign} className={`${PAPER} ${contract ? "lg:sticky lg:top-20 sm:p-6" : ""}`}>
              <div>
                <h1 className={HEAD}>
                  <Signature /> Signature
                </h1>
                <p className="mt-2 text-[14px] wrap-anywhere text-muted">{q.title}</p>
              </div>
              {ahead.data ? <Terms t={ahead.data.pay} q={q} /> : ahead.error ? <ErrorNote message="Connection problem. Please try again." /> : <Loading />}
              {asks.map((f) => {
                const label = f.label || KINDS[f.kind].label;
                return (
                  <div key={f.id} data-ask={f.id}>
                    {f.kind === "checkbox" ? (
                      <label className="flex cursor-pointer items-start gap-3 text-[14px]">
                        <Checkbox className="mt-0.5" label={label} checked={filled[f.id] === "true"} disabled={q.mine} onChange={(on) => fill(f.id, on ? "true" : "")} />
                        <span className="min-w-0 flex-1 wrap-anywhere">{label}{f.required ? "" : " (optional)"}</span>
                      </label>
                    ) : (
                      <Field label={`${label}${f.required ? "" : " (optional)"}`}>
                        <Input aria-label={label} maxLength={500} disabled={q.mine} className="!h-11 text-[16px]" value={filled[f.id] ?? ""} onChange={(e) => fill(f.id, e.target.value)} />
                      </Field>
                    )}
                  </div>
                );
              })}
              <Field label="Full name">
                <Input aria-label="Full name" autoComplete="name" maxLength={200} disabled={q.mine} className="!h-11 text-[16px]" value={name} onChange={(e) => { setName(e.target.value); setError(""); }} />
              </Field>
              <div data-signature tabIndex={-1} className="scroll-m-20 rounded-md outline-offset-4">
              <SignatureBox ref={signature} name={name} disabled={q.mine} onChange={(m) => { setMarks(m); if (m) setError(""); }} />
              </div>
              <label className="flex cursor-pointer items-start gap-3 text-[14px]">
                <Checkbox className="mt-0.5" checked={agreed} disabled={q.mine} onChange={(on) => { setAgreed(on); setError(""); }} />
                <span className="min-w-0 flex-1 wrap-anywhere">
                  {q.agree}
                  {ahead.data?.pay.mode === "none" ? ` ${ahead.data.pay.statement}` : ""}
                </span>
              </label>
              {error ? <ErrorNote message={error} /> : null}
              <Button type="submit" busy={busy} disabled={q.mine || !ahead.data} className="w-full">
                <Signature size={14} /> Sign quote
              </Button>
            </form>
            </div>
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
function Terms({ t, q, picking = false }: { t: PayTerms; q: LiveQuote; /** The payment methods are listed below it. */ picking?: boolean }) {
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
      {t.card && !picking ? (
        <Fact icon={<MethodIcon kind={t.kind} />} label="Payment method">
          {cardWords(t.card)}
        </Fact>
      ) : null}
    </dl>
  );
}

type Answer = { state?: "paid" | "processing" | "pending" | "open" | "go" | "declined"; url?: string; error?: string };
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

/** The last step. The card or bank account goes in on Stripe's own page, and only Stripe's word makes it paid. */
function Pay({ q, pay, token, reload }: { q: LiveQuote; pay: NonNullable<LiveQuote["pay"]>; token: string; reload: () => void }) {
  // Each way to pay has its own sentence to agree to.
  const [way, setWay] = useState((pay.ways.find((w) => w.way === pay.last) ?? pay.ways[0]!).way);
  // Back from Stripe, or a payment page still open somewhere: ask before offering to pay.
  const [phase, setPhase] = useState<"asking" | "pending" | "form">(pay.started && !q.mine ? "asking" : "form");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const t = { ...pay, ...(pay.ways.find((w) => w.way === way) ?? pay.ways[0]!) };
  const ask = useCallback((body: object) => askPay(`/api/pay/${token}`, body), [token]);
  useEffect(() => {
    if (phase === "form") return;
    let timer: ReturnType<typeof setTimeout>;
    let live = true;
    const look = async () => {
      const a = await ask({ check: true });
      if (!live) return;
      if (a.state === "paid" || a.state === "processing") return reload();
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

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setError("");
    const a = await ask({ statement: t.statement, way: t.way });
    if (a.state === "go" && a.url) return window.location.assign(a.url);
    setBusy(false);
    if (a.state === "paid" || a.state === "processing") return reload();
    if (a.state === "pending") return setPhase("pending");
    setError(plainError(a.error, "Payment service unavailable. Please try again."));
    if (/terms have changed|period ended|unavailable/.test(a.error ?? "")) reload();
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
      {pay.failure ? (
        <p className="flex items-start gap-2 text-[14px] text-danger">
          <CircleAlert size={16} className="mt-0.5" /> <span className="min-w-0 wrap-anywhere">{pay.failure}</span>
        </p>
      ) : null}
      <Terms t={t} q={q} picking={pay.ways.length > 1} />
      <WayPicker ways={pay.ways} value={t.way} disabled={busy} onChange={(w) => { setWay(w); setError(""); }} />
      <p className="border-t border-line pt-5 text-[13px] leading-relaxed wrap-anywhere text-muted">{t.statement}</p>
      {error ? <ErrorNote message={error} /> : null}
      <Button type="submit" busy={busy} disabled={q.mine} className="w-full">
        <Lock size={14} /> {t.due ? `Pay ${formatMoney(t.due, q.currency)}` : t.kind === "bank" ? "Save bank account" : "Save card"}
      </Button>
      <SecureNote />
    </form>
  );
}

/** The one moment worth celebrating. */
function Done({ q, children }: { q: LiveQuote; children: React.ReactNode }) {
  const router = useRouter();
  const r = q.receipt;
  const waits = r?.state === "processing";
  // A bank refused it after all. The billing page takes the payment now.
  const owed = r?.state === "unpaid";
  return (
    <section className="flex flex-col items-center px-5 pt-4 pb-6 text-center sm:px-8">
      <span className="rise flex size-12 items-center justify-center rounded-full bg-success-soft text-success">
        <svg aria-hidden viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.4} strokeLinecap="round" strokeLinejoin="round" className="draw-check size-6">
          <path d="M20 6 9 17l-5-5" />
        </svg>
      </span>
      <h1 className="rise mt-4 text-[24px] font-semibold [--d:60ms]">{waits ? "Payment submitted" : r?.amount && !owed ? "Payment complete" : "Signature complete"}</h1>
      {waits ? <p className="rise mt-2 max-w-sm text-[14px] text-muted [--d:85ms]">{BANK_WAIT}</p> : null}
      {owed ? <p className="rise mt-2 flex max-w-sm items-center gap-1.5 text-[14px] text-danger [--d:85ms]"><CircleAlert size={16} /> Bank payment unsuccessful</p> : null}
      <dl className="rise mt-5 w-full max-w-sm space-y-2 text-[14px] [--d:110ms]">
        {r?.amount ? (
          <Fact icon={<Dollar />} label={owed ? "Amount due" : waits ? "Amount" : "Amount paid"}>
            <span className="font-semibold tabular-nums">{formatMoney(r.amount, q.currency)}</span>
          </Fact>
        ) : null}
        {r?.last4 && !owed ? (
          <Fact icon={<MethodIcon kind={r.kind} />} label="Payment method">
            {cardWords(r)}
          </Fact>
        ) : null}
        {r?.expected_on ? (
          <Fact icon={<CalendarClock />} label="Expected confirmation">
            {fmtDay(r.expected_on, { year: true })}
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
          <Button variant={owed ? "primary" : "ghost"} onClick={() => router.push(`/b/${r.bill}`)}>
            <CreditCard size={14} /> {owed ? "Pay now" : "Billing page"}
          </Button>
        ) : null}
      </div>
    </section>
  );
}

export const HEAD = "flex items-center gap-2 text-[16px] font-semibold [&_svg]:size-4 [&_svg]:text-muted";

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
