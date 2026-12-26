"use client";

import { useEffect, useState } from "react";
import { useDb } from "../Db";
import { Calendar, CalendarClock, CircleAlert, Clock, CreditCard, Dollar, Download, Lock, Package, Receipt, Refresh, Repeat, ThumbsUp, X } from "../Icons";
import { AgencyMark, Fact, saveFile } from "../QuotePaper";
import { Badge, Button, Empty, ErrorNote, Field, IconButton, Input, Loading, Notice, useLoad } from "../ui";
import { formatMoney } from "@/lib/books/money";
import { fmtDay } from "@/lib/format";
import type { OpenBill } from "@/lib/openBill";
import { plainError, withRetry } from "@/lib/retry";
import { BANK_WAIT, cardWords, MethodIcon, WayPicker } from "./payBits";
import { ASK_EVERY, askPay, HEAD, PAPER, SecureNote, useBack } from "./PublicQuote";

/** The client's own page: what they pay each month and with what, their invoices, and anything waiting for them. */
export function PublicBill({ token }: { token: string }) {
  const sb = useDb();
  const open = useLoad(async () => {
    const { data, error } = await withRetry(() => sb.rpc("bill_open", { p_token: token }));
    if (error) throw new Error(error.message);
    return { bill: data as OpenBill | null };
  }, `bill:${token}`);
  if (!open.data)
    return (
      <main className="min-h-dvh bg-canvas p-6">
        {open.error ? <Empty title="Connection problem" action={<Button onClick={open.reload}><Refresh size={14} /> Try again</Button>} /> : <div className="mx-auto max-w-[680px]"><Loading /></div>}
      </main>
    );
  const b = open.data.bill;
  if (!b)
    return (
      <main className="min-h-dvh bg-panel">
        <Empty figure="padlock" title="Invalid link">
          Please check the address.
        </Empty>
      </main>
    );
  const money = (n: number) => formatMoney(n, b.currency);
  return (
    <main className="h-dvh overflow-y-auto overscroll-contain bg-canvas">
      <div className="mx-auto w-full max-w-[680px] space-y-4 px-3 py-4 sm:px-6 sm:py-10">
        {b.mine ? <Notice message="Client view. Payment and approval are limited to the client." /> : null}
        <Pay key={b.terms.statement} b={b} token={token} reload={open.reload} />
        {b.change ? <Change key={b.change.id} b={b} change={b.change} token={token} reload={open.reload} /> : null}
        <article className="space-y-8 rounded-2xl bg-panel p-5 shadow-card sm:p-8">
          {b.services.length && b.status !== "ended" ? (
            <section aria-label="Monthly services">
              <h2 className={HEAD}>
                <Package /> Monthly services
              </h2>
              <ul className="mt-2 divide-y divide-line-light">
                {b.services.map((s, i) => (
                  <li key={i} className="flex flex-wrap items-baseline gap-x-4 py-2.5 text-[14px]">
                    <span className="min-w-0 flex-1 wrap-anywhere">
                      {s.name}
                      {s.qty > 1 ? <span className="text-muted"> × {s.qty}</span> : null}
                    </span>
                    <span className="tabular-nums">{money(s.price * s.qty)}</span>
                  </li>
                ))}
              </ul>
            </section>
          ) : null}
          <section aria-label="Invoices">
            <h2 className={HEAD}>
              <Receipt /> Invoices
            </h2>
            {b.invoices.length ? (
              <ul className="mt-2 divide-y divide-line-light">
                {b.invoices.map((i) => (
                  <li key={i.number} className="flex items-center gap-x-3 py-2.5 text-[14px]">
                    <span className="min-w-0 flex-1">
                      {fmtDay(i.on, { year: true })}
                      <span className="block text-[12px] text-muted tabular-nums">Invoice {i.number}</span>
                    </span>
                    <span className="flex flex-wrap items-center justify-end gap-x-3 gap-y-1">
                      <span className="tabular-nums">{money(i.amount)}</span>
                      <Badge tone={i.status === "paid" ? "green" : i.status === "processing" ? "brand" : "amber"}>{i.status === "paid" ? "Paid" : i.status === "processing" ? "Processing" : "Payment due"}</Badge>
                    </span>
                    <IconButton label={`PDF of invoice ${i.number}`} onClick={() => saveFile(`/i/${i.token}`)}>
                      <Download size={16} />
                    </IconButton>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="mt-2 text-[14px] text-muted">No invoices yet</p>
            )}
          </section>
        </article>
      </div>
    </main>
  );
}

/** Their monthly payment and what it comes from. When something is owed, they pay it here. */
function Pay({ b, token, reload }: { b: OpenBill; token: string; reload: () => void }) {
  const [phase, setPhase] = useState<"asking" | "pending" | "rest">(b.terms.started && !b.mine ? "asking" : "rest");
  // The sentence they agree to shows once they want to change how they pay, or at once when something is owed.
  const [changing, setChanging] = useState(b.terms.owed > 0);
  const { ways } = b.terms;
  const [way, setWay] = useState((ways.find((w) => w.way === b.terms.last) ?? ways[0]!).way);
  const t = ways.find((w) => w.way === way) ?? ways[0]!;
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const owed = b.terms.owed;
  const money = (n: number) => formatMoney(n, b.currency);
  const path = `/api/bill/${token}`;
  useEffect(() => {
    if (phase === "rest") return;
    let timer: ReturnType<typeof setTimeout>;
    let live = true;
    const look = async () => {
      const a = await askPay(path, { check: true });
      if (!live) return;
      if (a.state === "paid" || a.state === "processing") {
        setPhase("rest");
        return reload();
      }
      if (a.state === "open") return setPhase("rest");
      setPhase("pending");
      timer = setTimeout(() => void look(), ASK_EVERY);
    };
    void look();
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [phase, path, reload]);
  useBack(() => {
    setBusy(false);
    setPhase("asking");
  });
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setError("");
    const a = await askPay(path, { statement: t.statement, way: t.way });
    if (a.state === "go" && a.url) return window.location.assign(a.url);
    setBusy(false);
    if (a.state === "paid" || a.state === "processing") return reload();
    if (a.state === "pending") return setPhase("pending");
    setError(plainError(a.error, "Payment service unavailable. Please try again."));
    if (/terms have changed/.test(a.error ?? "")) reload();
  }
  const over = b.status === "ended" && !owed;
  return (
    <form onSubmit={submit} className={`brand-edge ${PAPER}`}>
      <AgencyMark name={b.agency} logo={b.logo} />
      <div>
        <p className="text-[14px] wrap-anywhere text-muted">{b.client}</p>
        <h1 className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-[24px] leading-[1.2] font-semibold">
          {owed ? "Payment due" : "Billing"} {b.status === "active" && !owed ? null : owed ? null : <Badge tone={b.status === "paused" ? "amber" : "gray"}>{b.status === "paused" ? "Paused" : "Ended"}</Badge>}
        </h1>
      </div>
      {owed && b.failure ? (
        <p className="flex items-start gap-2 text-[14px] text-danger">
          <CircleAlert size={16} className="mt-0.5" /> <span className="min-w-0 wrap-anywhere">{b.failure}</span>
        </p>
      ) : null}
      {b.processing ? (
        <p role="status" className="flex items-start gap-2 text-[14px] text-body">
          <Clock size={16} className="mt-0.5 text-muted" /> <span className="min-w-0 wrap-anywhere">{BANK_WAIT}</span>
        </p>
      ) : null}
      <dl className="space-y-2 text-[14px]">
        {b.processing ? (
          <>
            <Fact icon={<Dollar />} label="Processing">
              <span className="font-semibold tabular-nums">{money(b.processing.amount)}</span>
            </Fact>
            <Fact icon={<CalendarClock />} label="Expected confirmation">
              {fmtDay(b.processing.expected_on, { year: true })}
            </Fact>
          </>
        ) : null}
        {owed ? (
          <Fact icon={<Dollar />} label="Amount due">
            <span className="font-semibold tabular-nums">{money(owed)}</span>
          </Fact>
        ) : null}
        {b.status !== "ended" ? (
          <Fact icon={<Repeat />} label="Monthly payment">
            <span className="tabular-nums">{money(b.monthly)}</span>
          </Fact>
        ) : null}
        {b.status === "active" ? (
          <Fact icon={<Calendar />} label={b.ending ? "Final payment" : "Next payment"}>
            {fmtDay(b.next_on, { year: true })}
          </Fact>
        ) : null}
        {b.card ? (
          <Fact icon={<MethodIcon kind={b.card.kind} />} label="Payment method">
            {cardWords(b.card)}
          </Fact>
        ) : null}
      </dl>
      {phase === "pending" || phase === "asking" ? (
        <div role="status" className="space-y-3">
          {phase === "pending" ? <p className="text-[14px] text-muted">Payment confirmation pending. This page updates automatically.</p> : null}
          <Loading />
        </div>
      ) : over ? null : !b.terms.ready ? (
        <p className="text-[14px] wrap-anywhere text-muted">Online payment is currently unavailable. Please contact {b.agency}.</p>
      ) : changing ? (
        <>
          <WayPicker ways={ways} value={t.way} disabled={busy || b.mine} onChange={(w) => { setWay(w); setError(""); }} />
          <p className="border-t border-line pt-5 text-[13px] leading-relaxed wrap-anywhere text-muted">{t.statement}</p>
          {error ? <ErrorNote message={error} /> : null}
          <Button type="submit" busy={busy} disabled={b.mine} className="w-full">
            <Lock size={14} /> {owed ? `Pay ${money(owed)}` : t.kind === "bank" ? "Continue to bank details" : "Continue to card details"}
          </Button>
          <SecureNote />
        </>
      ) : (
        <Button variant="ghost" onClick={() => setChanging(true)}>
          <CreditCard size={14} /> Change payment method
        </Button>
      )}
    </form>
  );
}

/** A higher price, waiting for their yes. */
function Change({ b, change: c, token, reload }: { b: OpenBill; change: NonNullable<OpenBill["change"]>; token: string; reload: () => void }) {
  const sb = useDb();
  const [name, setName] = useState("");
  const [busy, setBusy] = useState<"yes" | "no" | null>(null);
  const [error, setError] = useState("");
  const money = (n: number) => formatMoney(n, b.currency);
  async function answer(yes: boolean) {
    if (busy) return;
    if (yes && name.trim().length < 2) return setError("Full name required");
    setBusy(yes ? "yes" : "no");
    setError("");
    const { error: failed } = await sb.rpc("bill_answer", { p_token: token, p_change: c.id, p_yes: yes, p_statement: yes ? c.statement : null, p_name: yes ? name : null });
    setBusy(null);
    if (failed) setError(plainError(failed.message, "Submission failed. Please try again."));
    if (!failed || /was updated/.test(failed.message)) reload();
  }
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        void answer(true);
      }}
      className={PAPER}
    >
      <h2 className={HEAD}>
        <Repeat /> Price change
      </h2>
      <dl className="space-y-2 text-[14px]">
        <Fact icon={<Package />} label={c.service}>
          <span className="tabular-nums">
            <s className="text-faint">{money(c.was * c.qty)}</s> {money(c.price * c.qty)}
          </span>
        </Fact>
        <Fact icon={<Dollar />} label="New monthly total">
          <span className="font-semibold tabular-nums">{money(c.monthly)}</span>
        </Fact>
      </dl>
      <Field label="Full name">
        <Input aria-label="Full name" autoComplete="name" maxLength={200} disabled={b.mine} className="!h-11 text-[16px]" value={name} onChange={(e) => { setName(e.target.value); setError(""); }} />
      </Field>
      <p className="text-[13px] leading-relaxed wrap-anywhere text-muted">{c.statement}</p>
      {error ? <ErrorNote message={error} /> : null}
      <div className="flex flex-wrap gap-2">
        <Button type="submit" busy={busy === "yes"} disabled={b.mine || busy !== null} className="flex-1">
          <ThumbsUp size={14} /> Approve
        </Button>
        <Button variant="ghost" busy={busy === "no"} disabled={b.mine || busy !== null} onClick={() => void answer(false)}>
          <X size={14} /> Decline
        </Button>
      </div>
    </form>
  );
}
