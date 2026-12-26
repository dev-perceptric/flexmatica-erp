"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { HEAD, PAPER } from "../SignForm";
import { Calendar, CalendarClock, CheckSquare, CircleAlert, CreditCard, Dollar, Hourglass, ListOrdered, Lock, Package, Receipt, Repeat, ShieldCheck, Signature } from "../Icons";
import { Fact, saveFile, EVERY_ICON } from "../QuotePaper";
import { Badge, Button, ErrorNote, Loading, type Tone } from "../ui";
import { formatMoney } from "@/lib/books/money";
import { fmtDay } from "@/lib/format";
import type { LiveQuote, PayTerms } from "@/lib/openQuote";
import { plainError } from "@/lib/retry";
import { packOf, EVERY_LABEL } from "@/lib/quotes";
import { BANK_WAIT, cardWords, MethodIcon, WayPicker } from "./payBits";

// The payment step of a client's page, and what they see once it's done.

/** The sums and the day, the same before signing and before paying. */
export function Terms({ t, q, pack, picking = false }: { t: PayTerms; q: LiveQuote; pack?: string; /** The payment methods are listed below it. */ picking?: boolean }) {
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
      {t.repeats.map((r) => (
        <Fact key={r.every} icon={EVERY_ICON[r.every]} label={t.joins && r.every === "month" ? "New monthly total" : `${EVERY_LABEL[r.every]} payment`}>
          <span className="tabular-nums">{money(r.amount)}</span>{r.every !== "month" && r.on ? ` from ${fmtDay(r.on, { year: true })}` : ""}
        </Fact>
      ))}
      {t.first_on && t.repeats.some((r) => r.every === "month") ? (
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
export function Pay({ q, pay, token, reload }: { q: LiveQuote; pay: NonNullable<LiveQuote["pay"]>; token: string; reload: () => void }) {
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
      <CreditCard /> {q.move ? "Payment method" : "Payment"}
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
export function Done({ q, children }: { q: LiveQuote; children: React.ReactNode }) {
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
      <h1 className="rise mt-4 text-[24px] font-semibold [--d:60ms]">{waits ? "Payment submitted" : r?.amount && !owed ? "Payment complete" : q.move ? "Payment method saved" : "Signature complete"}</h1>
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
          <Fact icon={<Repeat />} label={r.plan ? "Next recurring payment" : "Next payment"}>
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
