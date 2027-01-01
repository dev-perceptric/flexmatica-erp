"use client";

import { useState } from "react";
import { useDb } from "../Db";
import { Banknote, Calendar, CalendarClock, CircleAlert, Clock, CreditCard, Dollar, Download, Hourglass, ListOrdered, Lock, Receipt, Repeat } from "../Icons";
import { AgencyMark, Fact, saveFile } from "../QuotePaper";
import { Badge, Button, Empty, ErrorNote, IconButton, Loading, Notice, useLoad, type Tone } from "../ui";
import { formatMoney } from "@/lib/books/money";
import { fmtDay } from "@/lib/format";
import { backWords, METHODS } from "@/lib/openBill";
import { partName } from "@/lib/plans";
import { REPEATS, type OpenSale } from "@/lib/sales";
import { withRetry } from "@/lib/retry";
import { BANK_WAIT, cardWords, Choices, MethodIcon, WayPicker } from "./payBits";
import { PAPER } from "../SignForm";
import { useSeen, Waiting } from "./publicBits";
import { SecureNote } from "./quotePay";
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
  useSeen(s?.status === "sent", () => void sb.rpc("sale_seen", { p_token: token }).then(() => {}));
  if (!open.data) return <Waiting error={open.error} reload={open.reload} />;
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
  // Every payment that was due, and those of the plan that are still to come, in the plan's order.
  const rows: { key: string; order: number; name: string; about: string; badge?: [string, Tone]; amount: number; token?: string; number?: number }[] = [
    ...s.charges.map((c, i) => ({
      key: `${c.number}:${c.part}`,
      order: s.plan.length ? c.part : i,
      name: s.plan.length ? partName(s.plan, c.part) : `Invoice ${c.number}`,
      about: `${fmtDay(c.paid_on ?? c.due_on, { year: true })}${c.last4 ? `, ${cardWords(c)}` : c.method && c.status === "paid" ? `, ${METHODS[c.method]}` : ""}${c.back ? `. ${backWords(c.back, c.amount, s.currency, (d) => fmtDay(d, { year: true }))}` : ""}`,
      badge: (c.refunded ? ["Refunded", "gray"] : c.status === "paid" ? ["Paid", "green"] : c.status === "processing" ? ["Processing", "brand"] : ["Payment due", "amber"]) as [string, Tone],
      amount: c.amount,
      token: c.token,
      number: c.number,
    })),
    ...s.terms.plan.map((p) => ({ key: `p${p.part}`, order: p.part, name: p.name, about: p.on ? fmtDay(p.on, { year: true }) : "On completion", amount: p.amount })),
  ].sort((a, b) => a.order - b.order);
  return (
    <main className="h-dvh overflow-y-auto overscroll-contain bg-canvas">
      <div className="mx-auto w-full max-w-[680px] space-y-4 px-3 py-4 sm:px-6 sm:py-10">
        {s.mine ? <Notice message="Client view. Payment is limited to the client." /> : null}
        <Pay key={s.terms.ways[0]?.statement} s={s} token={token} reload={open.reload} />
        <SalePaper head={false} s={{ ...s, due_on: s.charges[0]?.due_on }}>
          {s.plan.length || s.charges.length > 1 || s.charges.some((c) => c.status !== "due") ? (
            <section aria-label="Payments">
              <h2 className="brand-icon flex items-center gap-2 border-b border-line pb-2.5 text-[13px] font-medium text-muted [&_svg]:size-4">
                {s.plan.length ? <ListOrdered /> : <Receipt />} {s.plan.length ? "Payment plan" : "Payments"}
              </h2>
              <ul className="divide-y divide-line-light">
                {rows.map((c) => (
                  <li key={c.key} className="flex items-center gap-x-3 py-3 text-[14px]">
                    <span className="min-w-0 flex-1">
                      <span className="font-medium wrap-anywhere">{c.name}</span>
                      <span className="mt-0.5 block text-[12px] wrap-anywhere text-muted tabular-nums">{c.about}</span>
                    </span>
                    <span className="flex flex-wrap items-center justify-end gap-x-3 gap-y-1">
                      {c.badge ? <Badge tone={c.badge[1]}>{c.badge[0]}</Badge> : null}
                      <span className="tabular-nums">{money(c.amount)}</span>
                    </span>
                    {c.token ? (
                      <IconButton label={`PDF of ${s.plan.length ? c.name.toLowerCase() : "invoice"} ${c.number}`} onClick={() => saveFile(`/i/${c.token}`)}>
                        <Download size={16} />
                      </IconButton>
                    ) : (
                      <span className="w-8" />
                    )}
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
  const { keep, later, plan } = s.terms;
  // Paying the whole plan at once is another amount and another sentence. The rest of the form is the same.
  const [all, setAll] = useState(false);
  const early = all && s.terms.early;
  const { due, ways } = early || s.terms;
  // The sentence they agree to shows at once when something is due, or when they want to change how they pay.
  const [changing, setChanging] = useState(s.terms.due > 0);
  const [way, setWay] = useState((ways.find((w) => w.way === s.terms.last) ?? ways[0]!).way);
  const t = { ...(ways.find((w) => w.way === way) ?? ways[0]!), early: Boolean(early) };
  const { phase, busy, error, setError, submit } = usePay(`/api/invoice/${token}`, s.terms.started && !s.mine, t, reload);
  const money = (n: number) => formatMoney(n, s.currency);
  const owed = s.charges.filter((c) => c.status === "due");
  const waiting = s.charges.filter((c) => c.status === "processing");
  const one = owed.length === 1 ? partName(s.plan, owed[0]!.part) : "Payment";
  const next = plan.find((p) => p.on) ?? plan[0];
  const title = s.terms.due ? `${one} due` : waiting.length ? "Payment processing" : later || plan.length ? "Payment received" : "Paid";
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
        {s.terms.due ? (
          <>
            <Fact icon={<Dollar />} label="Amount due">
              <span className="font-semibold tabular-nums">{money(s.terms.due)}</span>
            </Fact>
            <Fact icon={<Calendar />} label="Due date">{fmtDay(owed[0]!.due_on, { year: true })}</Fact>
          </>
        ) : null}
        {later ? (
          <Fact icon={<Repeat />} label={`${REPEATS[later.every].label} payment`}>
            <span className="tabular-nums">{money(later.amount)}</span>, from {fmtDay(later.on, { year: true })}
          </Fact>
        ) : null}
        {next ? (
          <Fact icon={<Hourglass />} label="Next payment">
            <span className="tabular-nums">{money(next.amount)}</span>, {next.on ? fmtDay(next.on, { year: true }) : "on completion"}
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
      ) : !due && !(keep && s.card) && !s.terms.early ? null : !s.terms.ready ? (
        <p className="text-[14px] wrap-anywhere text-muted">Online payment is currently unavailable. Please contact {s.agency}.</p>
      ) : changing ? (
        <>
          {s.terms.early && s.terms.due ? <Choices label="Amount" name="pay-amount" value={all ? "all" : "due"} disabled={busy || s.mine} onChange={(v) => { setAll(v === "all"); setError(""); }} options={[{ value: "due", icon: <Calendar size={18} className="text-muted" />, title: money(s.terms.due), sub: one === "Payment" ? "Amount due" : one }, { value: "all", icon: <Banknote size={18} className="text-muted" />, title: money(s.terms.early.due), sub: "Full balance" }]} /> : null}
          <WayPicker ways={ways} value={t.way} disabled={busy || s.mine} onChange={(w) => { setWay(w); setError(""); }} />
          <p className="border-t border-line pt-5 text-[13px] leading-relaxed wrap-anywhere text-muted">{t.statement}</p>
          {error ? <ErrorNote message={error} /> : null}
          <Button type="submit" busy={busy} disabled={s.mine} className="w-full">
            <Lock size={14} /> {due ? `Pay ${money(due)}` : t.kind === "bank" ? "Continue to bank details" : "Continue to card details"}
          </Button>
          {s.terms.due ? null : (
            <Button variant="ghost" className="w-full" onClick={() => { setAll(false); setChanging(false); setError(""); }}>
              Cancel
            </Button>
          )}
          <SecureNote />
        </>
      ) : (
        <div className="flex flex-wrap gap-2">
          {s.card ? (
            <Button variant="ghost" onClick={() => { setAll(false); setChanging(true); }}>
              <CreditCard size={14} /> Change payment method
            </Button>
          ) : null}
          {s.terms.early && !waiting.length ? (
            <Button variant="ghost" onClick={() => { setAll(true); setChanging(true); }}>
              <Banknote size={14} /> Pay full balance
            </Button>
          ) : null}
        </div>
      )}
    </form>
  );
}
