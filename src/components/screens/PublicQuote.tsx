"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { useDb } from "../Db";
import { goToField, HEAD, NOTHING, PAPER, SignForm, type Signed, type Typing } from "../SignForm";
import { SignSteps, UNPAID } from "../SignSteps";
import { ArrowLeft, ArrowRight, Calendar, CalendarClock, CheckSquare, CircleAlert, CreditCard, Dollar, Download, Hourglass, ListOrdered, Lock, Package, Receipt, Repeat, ShieldCheck, Signature, X } from "../Icons";
import { ContractView } from "../ContractView";
import { SlideStack } from "../ProposalEditor";
import { downloadPdf, Fact, QuotePaper, saveFile } from "../QuotePaper";
import { Badge, Button, ErrorNote, Loading, Notice, useAddressTab, useLoad, type Tone } from "../ui";
import { formatMoney } from "@/lib/books/money";
import { fmtDay } from "@/lib/format";
import { sideOf, type ContractPreview, type LiveQuote, type OpenQuote, type PayTerms } from "@/lib/openQuote";
import { plainError, withRetry } from "@/lib/retry";
import { box, packOf, withPack } from "@/lib/quotes";
import { Closed, Decline, useSeen, Waiting } from "./publicBits";
import { BANK_WAIT, cardWords, MethodIcon, WayPicker } from "./payBits";

const MID = "mx-auto max-w-[680px]";
/** Packages stand side by side, so they get more room. */
const WIDE = "mx-auto max-w-[912px]";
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

  useSeen(q?.state === "open" && q.turn === "first", () => void sb.rpc("quote_seen", { p_token: token }).then(() => {}));
  if (!open.data) return <Waiting error={open.error} reload={open.reload} />;
  if (live) return <Live key={`${live.version}:${live.state}:${live.turn}`} q={live} token={token} reload={open.reload} note={note} setNote={setNote} />;
  return <Closed noun="quote" of={q} />;
}

function Live({ q, token, reload, note, setNote }: { q: LiveQuote; token: string; reload: () => void; note: string; setNote: (s: string) => void }) {
  const sb = useDb();
  const [step, setStep] = useAddressTab(`/q/${token}`, STEPS, "review");
  const [picked, setPicked] = useState(() => new Set(q.lines.filter((l) => l.picked && !l.package).map((l) => l.id)));
  const [pack, setPack] = useState(() => packOf(q.lines, q.packages)?.id);
  const [declining, setDeclining] = useState(false);
  const [typing, setTyping] = useState<Typing>(NOTHING);
  const top = useRef<HTMLElement>(null);
  const sheet = useRef<HTMLDivElement>(null);
  const signed = q.state === "signed";
  const second = q.as === "second";
  // Signed by the first person, and still waiting for the second.
  const waits = !signed && !second && q.turn === "second";
  // What signing leads to with the extras they picked. The database works it out, so the page can't show other terms.
  const picks = [...picked, ...(pack ? [pack] : [])].sort();
  const ahead = useLoad(async () => {
    if (signed || step !== "sign") return null;
    const [pay, deal] = await Promise.all([second ? null : withRetry(() => sb.rpc("pay_preview", { p_token: token, p_picked: picks })), withRetry(() => sb.rpc("contract_preview", { p_token: token, p_picked: picks }))]);
    const failed = pay?.error ?? deal.error;
    if (failed) throw new Error(failed.message);
    return (second || pay?.data) && deal.data ? { pay: (pay?.data ?? null) as PayTerms | null, deal: deal.data as ContractPreview } : null;
  }, `${step}:${picks.join()}:${signed}`);
  const lines = withPack(q.lines, pack).map((l) => (l.optional && !l.package ? { ...l, picked: picked.has(l.id) } : l));
  const chosen = packOf(lines, q.packages)?.name;
  const money = (n: number) => formatMoney(n, q.currency);
  const [month, once] = [box(lines, "month", q.tax_bp).total, box(lines, "once", q.tax_bp).total];
  const totals = [month ? `${money(month)} per month` : "", once ? `${money(once)} one-time${q.plan.length ? ` in ${q.plan.length} payments` : ""}` : ""].filter(Boolean);
  const go = (to: (typeof STEPS)[number]) => {
    setNote("");
    setStep(to);
    top.current?.scrollTo({ top: 0 });
  };

  async function sign(mine: Signed) {
    const none = ahead.data?.pay?.mode === "none" ? ahead.data.pay.statement : null;
    const { error: failed } = await sb.rpc("quote_sign", { p_token: token, p_version: q.version, p_name: mine.name, p_picked: picks, p_consent: none, p_key: ahead.data?.deal.key, p_mark: mine.mark, p_initials: mine.initials, p_fields: mine.fields });
    if (!failed) {
      go(second || q.second ? "review" : "pay");
      reload();
      return null;
    }
    if (/payment terms have changed|contract has changed/.test(failed.message)) {
      ahead.reload();
      return plainError(failed.message);
    }
    // Someone else signed it, or it changed while they were reading: show how it is now.
    if (/has changed|already signed|has expired/.test(failed.message)) {
      go("review");
      setNote(plainError(failed.message));
      reload();
      return null;
    }
    return plainError(failed.message, "Submission failed. Please try again.");
  }

  // From the first signature on, what they picked is what it is.
  const fixed = q.turn !== "first";
  const paper = () => <QuotePaper q={{ ...q, lines }} signed={fixed} onPack={fixed ? undefined : setPack} onPick={fixed ? undefined : (id, on) => setPicked((now) => { const next = new Set(now); if (on) next.add(id); else next.delete(id); return next; })} />;
  const slides = <SlideStack slides={q.proposal} d={{ agency: q.agency, logo: q.logo, client: q.client, title: q.title, date: fmtDay(q.sent_on, { year: true }), lines, packages: q.packages, taxBp: q.tax_bp, currency: q.currency }} />;
  const load = async () => (await withRetry(() => sb.rpc("contract_file", { p_token: token }))).data as string | null;
  const deal = q.contract ? { ...q.contract, values: ahead.data?.deal.values ?? q.contract.values, filled: { ...q.contract.filled, ...typing.filled } } : null;
  const first = { name: q.signed_by ?? "", mark: q.mark, initials: q.initials };
  const contract = deal ? (
    <ContractView
      c={deal}
      terms={ahead.data?.deal.terms ?? q.terms}
      me={fixed ? first : typing.me}
      second={q.second && (second && !signed ? { ...q.second, ...typing.me, on: typing.me.mark ? q.today : null } : q.second)}
      side={fixed ? "second" : "client"}
      signed={signed}
      load={load}
      agency={q.agency}
      logo={q.logo}
      onAsk={signed || q.mine || step !== "sign" ? undefined : (what) => goToField(sheet.current, what, typing.me.name.trim().length > 1)}
    />
  ) : null;
  // Slides and contracts take the room there is; the price stays a readable column.
  const done = signed || waits;
  const wide = done ? Boolean(contract) || q.proposal.length > 0 : step === "sign" ? Boolean(contract) : q.proposal.length > 0 || q.packages.length > 0;
  const width = !wide ? "max-w-[680px]" : step === "sign" && !done ? "max-w-[1180px]" : "max-w-[960px]";
  const pdf = (
    <Button variant="ghost" onClick={() => downloadPdf(token)}>
      <Download size={14} /> Download PDF
    </Button>
  );
  return (
    <main ref={top} className="flex h-dvh flex-col overflow-y-auto overscroll-contain bg-canvas">
      {done && !q.pay ? null : <SignSteps agency={q.agency} logo={q.logo} at={signed ? 2 : step === "sign" ? 1 : 0} steps={second ? UNPAID : undefined} />}
      <div className={`mx-auto w-full ${width} flex-1 space-y-4 px-3 py-4 sm:px-6 sm:py-10`}>
        {q.mine ? <Notice message="Client view. Signature and payment are limited to the client." /> : null}
        {done ? (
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
            <div className={q.packages.length ? WIDE : MID}>{paper()}</div>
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
            <div ref={sheet} className={contract ? "grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_380px]" : ""}>
              {contract}
              <SignForm
                fields={q.contract?.fields ?? []}
                side={sideOf(q)}
                agree={ahead.data?.pay?.mode === "none" ? `${q.agree} ${ahead.data.pay.statement}` : q.agree}
                label="Sign quote"
                disabled={q.mine}
                ready={Boolean(ahead.data)}
                beside={Boolean(contract)}
                value={typing}
                onChange={setTyping}
                send={sign}
              >
                <div>
                  <h1 className={HEAD}>
                    <Signature /> Signature
                  </h1>
                  <p className="mt-2 text-[14px] wrap-anywhere text-muted">{q.title}</p>
                </div>
                {ahead.error ? <ErrorNote message="Connection problem. Please try again." /> : !ahead.data ? <Loading /> : ahead.data.pay ? <Terms t={ahead.data.pay} q={q} pack={chosen} /> : <SignedBefore by={q.signed_by} on={q.signed_on} pack={chosen} />}
              </SignForm>
            </div>
          </>
        )}
      </div>
      {!done && step !== "sign" ? (
        <div className="sticky bottom-0 border-t border-line bg-panel px-4 pt-3 pb-[max(12px,env(safe-area-inset-bottom))]">
          <div className={`mx-auto flex flex-wrap ${q.packages.length ? "max-w-[848px]" : "max-w-[632px]"} items-center gap-x-4 gap-y-2`}>
            <p aria-live="polite" className="min-w-0 flex-1 basis-40 leading-snug tabular-nums">
              {chosen ? <span className="block text-[13px] text-muted">{chosen}</span> : null}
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
      {declining ? <Decline noun="quote" agency={q.agency} onClose={() => setDeclining(false)} send={async (reason) => {
        const { error } = await sb.rpc("quote_decline", { p_token: token, p_version: q.version, p_reason: reason });
        if (error) return plainError(error.message, "Submission failed. Please try again.");
        reload();
        return null;
      }} /> : null}
    </main>
  );
}

/** The sums and the day, the same before signing and before paying. */
function Terms({ t, q, pack, picking = false }: { t: PayTerms; q: LiveQuote; pack?: string; /** The payment methods are listed below it. */ picking?: boolean }) {
  const money = (n: number) => formatMoney(n, q.currency);
  return (
    <dl className="space-y-2 text-[14px]">
      {pack ? <Fact icon={<Package />} label="Package">{pack}</Fact> : null}
      <Fact icon={<Dollar />} label="Due today">
        <span className="font-semibold tabular-nums">{money(t.due)}</span>
      </Fact>
      {t.plan.map((p) => (
        <Fact key={p.part} icon={p.on ? <CalendarClock /> : <CheckSquare />} label={p.name}>
          <span className="tabular-nums">{money(p.amount)}</span> {p.on ? `on ${fmtDay(p.on, { year: true })}` : "on completion"}
        </Fact>
      ))}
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
      <Terms t={t} q={q} pack={packOf(q.lines, q.packages)?.name} picking={pay.ways.length > 1} />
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
          <Fact icon={<Repeat />} label={r.plan ? "Next monthly payment" : "Next payment"}>
            <span className="tabular-nums">{formatMoney(r.monthly, q.currency)}</span> on {fmtDay(r.next_on, { year: true })}
          </Fact>
        ) : null}
        <Signatures q={q} />
      </dl>
      {r?.plan ? <Plan of={r.plan} currency={q.currency} /> : null}
      <div className="rise mt-6 flex flex-wrap justify-center gap-2 [--d:170ms]">
        {r?.invoice ? (
          <Button variant="ghost" onClick={() => saveFile(`/i/${r.invoice}`)}>
            <Receipt size={14} /> Invoice
          </Button>
        ) : null}
        {children}
        {r?.bill ? (
          <Button variant={r.owed === "bill" ? "primary" : "ghost"} onClick={() => router.push(`/b/${r.bill}`)}>
            <CreditCard size={14} /> {r.owed === "bill" ? "Pay now" : "Billing page"}
          </Button>
        ) : null}
        {r?.sale ? (
          <Button variant={r.owed === "sale" ? "primary" : "ghost"} onClick={() => router.push(`/p/${r.sale}`)}>
            <ListOrdered size={14} /> {r.owed === "sale" ? "Pay now" : "Payment plan"}
          </Button>
        ) : null}
      </div>
    </section>
  );
}

const PART: Record<"due" | "processing" | "paid" | "cancelled", [string, Tone]> = { due: ["Payment due", "amber"], processing: ["Processing", "brand"], paid: ["Paid", "green"], cancelled: ["Cancelled", "gray"] };
/** Every payment of the plan and where it stands. */
const Plan = ({ of, currency }: { of: NonNullable<NonNullable<LiveQuote["receipt"]>["plan"]>; currency: string }) => (
  <section aria-label="Payment plan" className="rise mt-6 w-full max-w-sm text-left [--d:140ms]">
    <h2 className="flex items-center gap-2 border-b border-line pb-2.5 text-[13px] font-medium text-muted [&_svg]:size-4">
      <ListOrdered /> Payment plan
    </h2>
    <ol className="divide-y divide-line-light">
      {of.map((p) => (
        <li key={p.part} className="flex items-start gap-3 py-2.5 text-[14px]">
          <span className="min-w-0 flex-1">
            <span className="wrap-anywhere">{p.name}</span>
            <span className="mt-0.5 block text-[12px] text-muted">{p.on ? fmtDay(p.on, { year: true }) : "On completion"}</span>
          </span>
          {p.state === "coming" ? null : <Badge tone={PART[p.state][1]}>{PART[p.state][0]}</Badge>}
          <span className="font-medium tabular-nums">{formatMoney(p.amount, currency)}</span>
        </li>
      ))}
    </ol>
  </section>
);

/** Both signatures, or the first and who's next. */
export const Signatures = ({ q }: { q: Pick<LiveQuote, "signed_by" | "signed_on" | "second"> }) => (
  <>
    <Fact icon={<Signature />} label={q.second ? "First signature" : "Signature"}>
      {q.signed_by}, {fmtDay(q.signed_on, { year: true })}
    </Fact>
    {q.second ? (
      <Fact icon={<Signature />} label="Second signature">
        {q.second.on ? `${q.second.name}, ${fmtDay(q.second.on, { year: true })}` : `Pending${q.second.person ? `, ${q.second.person}` : ""}`}
      </Fact>
    ) : null}
  </>
);

/** What the second person sees above their own signature. */
export const SignedBefore = ({ by, on, pack }: { by: string | null; on: string | null; pack?: string }) => (
  <dl className="space-y-2 text-[14px]">
    {pack ? <Fact icon={<Package />} label="Package">{pack}</Fact> : null}
    <Fact icon={<Signature />} label="First signature">
      {by}, {fmtDay(on, { year: true })}
    </Fact>
  </dl>
);
