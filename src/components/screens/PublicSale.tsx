"use client";

import { useEffect, useState } from "react";
import { useDb } from "../Db";
import { Calendar, CalendarClock, CircleAlert, Clock, CreditCard, Dollar, Download, Hourglass, Lock, Receipt, Refresh, Repeat } from "../Icons";
import { AgencyMark, Fact, saveFile } from "../QuotePaper";
import { Badge, Button, Empty, ErrorNote, IconButton, Loading, Notice, useLoad } from "../ui";
import { formatMoney } from "@/lib/books/money";
import { fmtDay } from "@/lib/format";
import { METHODS } from "@/lib/openBill";
import { partName, REPEATS, type OpenSale } from "@/lib/sales";
import { withRetry } from "@/lib/retry";
import { BANK_WAIT, cardWords, MethodIcon, WayPicker } from "./payBits";
import { HEAD, PAPER, SecureNote } from "./PublicQuote";
import { SalePaper } from "./saleBits";
import { usePay } from "./usePay";

/** The client's page for one invoice: what's due and with what they pay, the services, and every payment of it. */
export function PublicSale({ token }: { token: string }) {
  const sb = useDb();
  const open = useLoad(async () => {
    const { data, error } = await withRetry(() => sb.rpc("sale_open", { p_token: token }));
    if (error) throw new Error(error.message);
    return { sale: data as OpenSale | null };
  }, `sale:${token}`);
  const s = open.data?.sale;
  // Email scanners open links too, so it counts as opened only once it has been on a real screen for a moment.
  const there = s?.status === "sent";
  useEffect(() => {
    if (!there) return;
    let t: ReturnType<typeof setTimeout> | undefined;
    const look = () => {
      clearTimeout(t);
      if (document.visibilityState === "visible") t = setTimeout(() => void sb.rpc("sale_seen", { p_token: token }).then(() => {}), 1000);
    };
    look();
    document.addEventListener("visibilitychange", look);
    return () => {
      clearTimeout(t);
      document.removeEventListener("visibilitychange", look);
    };
  }, [there, sb, token]);
  if (!open.data)
    return (
      <main className="min-h-dvh bg-canvas p-6">
        {open.error ? <Empty title="Connection problem" action={<Button onClick={open.reload}><Refresh size={14} /> Try again</Button>} /> : <div className="mx-auto max-w-[680px]"><Loading /></div>}
      </main>
    );
  if (!s || s.status === "void")
    return (
      <main className="min-h-dvh bg-panel">
        {s ? <div className="px-5 pt-6 sm:px-8"><AgencyMark name={s.agency} logo={s.logo} /></div> : null}
        <Empty figure="padlock" title={s ? "Invoice cancelled" : "Invalid link"}>
          {s ? `No payment is required. For any questions, please contact ${s.agency}.` : "Please check the address."}
        </Empty>
      </main>
    );
  const money = (n: number) => formatMoney(n, s.currency);
  return (
    <main className="h-dvh overflow-y-auto overscroll-contain bg-canvas">
      <div className="mx-auto w-full max-w-[680px] space-y-4 px-3 py-4 sm:px-6 sm:py-10">
        {s.mine ? <Notice message="Client view. Payment is limited to the client." /> : null}
        <Pay key={s.terms.ways[0]?.statement} s={s} token={token} reload={open.reload} />
        <SalePaper head={false} s={{ ...s, due_on: s.charges[0]?.due_on }}>
          {s.charges.length > 1 || s.charges.some((c) => c.status !== "due") ? (
            <section aria-label="Payments">
              <h2 className={HEAD}>
                <Receipt /> Payments
              </h2>
              <ul className="mt-2 divide-y divide-line-light">
                {s.charges.map((c) => (
                  <li key={`${c.number}:${c.part}`} className="flex items-center gap-x-3 py-2.5 text-[14px]">
                    <span className="min-w-0 flex-1">
                      {fmtDay(c.paid_on ?? c.due_on, { year: true })}
                      <span className="block text-[12px] wrap-anywhere text-muted tabular-nums">
                        {s.pay === "deposit" ? partName(s.pay, c.part) : `Invoice ${c.number}`}
                        {c.last4 ? `, ${cardWords(c)}` : c.method && c.status === "paid" ? `, ${METHODS[c.method]}` : ""}
                      </span>
                    </span>
                    <span className="flex flex-wrap items-center justify-end gap-x-3 gap-y-1">
                      <span className="tabular-nums">{money(c.amount)}</span>
                      <Badge tone={c.refunded ? "gray" : c.status === "paid" ? "green" : c.status === "processing" ? "brand" : "amber"}>{c.refunded ? "Refunded" : c.status === "paid" ? "Paid" : c.status === "processing" ? "Processing" : "Payment due"}</Badge>
                    </span>
                    <IconButton label={`PDF of ${s.pay === "deposit" ? partName(s.pay, c.part).toLowerCase() : "invoice"} ${c.number}`} onClick={() => saveFile(`/i/${c.token}`)}>
                      <Download size={16} />
                    </IconButton>
                  </li>
                ))}
              </ul>
            </section>
          ) : null}
        </SalePaper>
      </div>
    </main>
  );
}

function Pay({ s, token, reload }: { s: OpenSale; token: string; reload: () => void }) {
  const { due, keep, later, ways } = s.terms;
  // The sentence they agree to shows at once when something is due, or when they want to change how they pay.
  const [changing, setChanging] = useState(due > 0);
  const [way, setWay] = useState((ways.find((w) => w.way === s.terms.last) ?? ways[0]!).way);
  const t = ways.find((w) => w.way === way) ?? ways[0]!;
  const { phase, busy, error, setError, submit } = usePay(`/api/invoice/${token}`, s.terms.started && !s.mine, t, reload);
  const money = (n: number) => formatMoney(n, s.currency);
  const owed = s.charges.filter((c) => c.status === "due");
  const waiting = s.charges.filter((c) => c.status === "processing");
  const one = owed.length === 1 ? partName(s.pay, owed[0]!.part) : "Payment";
  const title = due ? `${one} due` : waiting.length ? "Payment processing" : later && !later.every ? "Deposit paid" : later ? "Payment received" : "Paid";
  return (
    <form onSubmit={submit} className={`brand-edge ${PAPER}`}>
      <div className="flex items-start justify-between gap-4">
        <AgencyMark name={s.agency} logo={s.logo} />
        <span className="shrink-0 pt-1 text-[14px] text-muted tabular-nums">Invoice {s.number}</span>
      </div>
      <div>
        <p className="text-[14px] wrap-anywhere text-muted">Billed to {s.client}</p>
        <h1 className="mt-1 text-[24px] leading-[1.2] font-semibold">{title}</h1>
      </div>
      {due && s.failure ? (
        <p className="flex items-start gap-2 text-[14px] text-danger">
          <CircleAlert size={16} className="mt-0.5" /> <span className="min-w-0 wrap-anywhere">{s.failure}</span>
        </p>
      ) : null}
      {waiting.length ? (
        <p role="status" className="flex items-start gap-2 text-[14px] text-body">
          <Clock size={16} className="mt-0.5 text-muted" /> <span className="min-w-0 wrap-anywhere">{BANK_WAIT}</span>
        </p>
      ) : null}
      <dl className="space-y-2 text-[14px]">
        {waiting.length ? (
          <>
            <Fact icon={<Dollar />} label="Processing">
              <span className="font-semibold tabular-nums">{money(waiting.reduce((n, c) => n + c.amount, 0))}</span>
            </Fact>
            {waiting[0]!.expected_on ? <Fact icon={<CalendarClock />} label="Expected confirmation">{fmtDay(waiting[0]!.expected_on, { year: true })}</Fact> : null}
          </>
        ) : null}
        {due ? (
          <>
            <Fact icon={<Dollar />} label="Amount due">
              <span className="font-semibold tabular-nums">{money(due)}</span>
            </Fact>
            <Fact icon={<Calendar />} label="Due date">{fmtDay(owed[0]!.due_on, { year: true })}</Fact>
          </>
        ) : null}
        {later ? (
          <Fact icon={later.every ? <Repeat /> : <Hourglass />} label={later.every ? `${REPEATS[later.every].label} payment` : "Balance"}>
            <span className="tabular-nums">{money(later.amount)}</span>, {later.on ? `${later.every ? "from " : ""}${fmtDay(later.on, { year: true })}` : "on completion"}
          </Fact>
        ) : null}
        {s.card && keep ? (
          <Fact icon={<MethodIcon kind={s.card.kind} />} label="Payment method">
            {cardWords(s.card)}
          </Fact>
        ) : null}
      </dl>
      {phase !== "rest" ? (
        <div role="status" className="space-y-3">
          {phase === "pending" ? <p className="text-[14px] text-muted">Payment confirmation pending. This page updates automatically.</p> : null}
          <Loading />
        </div>
      ) : !due && !(keep && s.card) ? null : !s.terms.ready ? (
        <p className="text-[14px] wrap-anywhere text-muted">Online payment is currently unavailable. Please contact {s.agency}.</p>
      ) : changing ? (
        <>
          <WayPicker ways={ways} value={t.way} disabled={busy || s.mine} onChange={(w) => { setWay(w); setError(""); }} />
          <p className="border-t border-line pt-5 text-[13px] leading-relaxed wrap-anywhere text-muted">{t.statement}</p>
          {error ? <ErrorNote message={error} /> : null}
          <Button type="submit" busy={busy} disabled={s.mine} className="w-full">
            <Lock size={14} /> {due ? `Pay ${money(due)}` : t.kind === "bank" ? "Continue to bank details" : "Continue to card details"}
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
