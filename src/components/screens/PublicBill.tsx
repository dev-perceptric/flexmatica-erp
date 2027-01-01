"use client";

import { useState } from "react";
import { useDb } from "../Db";
import { Calculator, Calendar, CalendarClock, CircleAlert, Clock, CreditCard, Dollar, Download, Lock, Package, Receipt, Refresh, Repeat, ThumbsUp, Trending, X } from "../Icons";
import { AgencyMark, Fact, saveFile, EVERY_ICON } from "../QuotePaper";
import { Badge, Button, Empty, ErrorNote, Field, IconButton, Input, Loading, Notice, TextArea, useLoad } from "../ui";
import { formatMoney } from "@/lib/books/money";
import { EVERY_LABEL, SHORT, sumWords } from "@/lib/quotes";
import { fmtDay } from "@/lib/format";
import { backWords, type OpenBill, type UsageAsk } from "@/lib/openBill";
import { plainError, withRetry } from "@/lib/retry";
import { BANK_WAIT, cardWords, MethodIcon, WayPicker } from "./payBits";
import { HEAD, PAPER } from "../SignForm";
import { SecureNote } from "./quotePay";
import { usePay } from "./usePay";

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
        {b.asks.map((u) => <Ask key={u.id} b={b} ask={u} token={token} reload={open.reload} />)}
        {b.change ? <Change key={b.change.id} b={b} change={b.change} token={token} reload={open.reload} /> : null}
        <article className="space-y-8 rounded-2xl bg-panel p-5 shadow-card sm:p-8">
          {b.services.length && b.status !== "ended" ? (
            <section aria-label="Services">
              <h2 className={HEAD}>
                <Package /> Services
              </h2>
              <ul className="mt-2 divide-y divide-line-light">
                {b.services.map((s, i) => (
                  <li key={i} className="flex flex-wrap items-baseline gap-x-4 py-2.5 text-[14px]">
                    <span className="min-w-0 flex-1 wrap-anywhere">
                      {s.name}
                      {s.qty > 1 ? <span className="text-muted"> × {s.qty}</span> : null}
                      {s.rule ? <span className="mt-0.5 block text-[13px] text-muted tabular-nums">{s.rule}</span> : null}
                    </span>
                    <span className="tabular-nums">{s.rule ? <span className="text-muted">From </span> : null}{money(s.price * s.qty)}<span className="text-muted">{SHORT[s.every ?? "month"]}</span></span>
                  </li>
                ))}
              </ul>
            </section>
          ) : null}
          {b.extras.length ? (
            <section aria-label="Upcoming charges">
              <h2 className={HEAD}>
                <CalendarClock /> Upcoming charges
              </h2>
              <ul className="mt-2 divide-y divide-line-light">
                {b.extras.map((u, i) => (
                  <li key={i} className="flex flex-wrap items-baseline gap-x-4 gap-y-1 py-2.5 text-[14px]">
                    <span className="min-w-0 flex-1 basis-56 wrap-anywhere">
                      {u.name}
                      <span className="mt-0.5 block text-[13px] text-muted tabular-nums">{u.days}. {u.note}</span>
                    </span>
                    <span className="tabular-nums max-sm:w-full sm:text-right">
                      {money(u.amount)}
                      <span className="text-[12px] text-muted max-sm:ml-1.5 sm:block">{fmtDay(u.on, { year: true })}</span>
                    </span>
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
                      {i.back ? <span className="block text-[12px] wrap-anywhere text-muted tabular-nums">{backWords(i.back, i.amount, b.currency, (d) => fmtDay(d, { year: true }))}</span> : null}
                    </span>
                    <span className="flex flex-wrap items-center justify-end gap-x-3 gap-y-1">
                      <span className="tabular-nums">{money(i.amount)}</span>
                      <Badge tone={i.back && i.back.amount >= i.back.of ? "gray" : i.status === "paid" ? "green" : i.status === "processing" ? "brand" : "amber"}>{i.back && i.back.amount >= i.back.of ? "Refunded" : i.status === "paid" ? "Paid" : i.status === "processing" ? "Processing" : "Payment due"}</Badge>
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

/** A change they already agreed to, by where it came from. */
const SOON = { increase: "Approved price change", renewal: "Renewal", yearly: "Yearly increase" } as const;

/** Their monthly payment and what it comes from. When something is owed, they pay it here. */
function Pay({ b, token, reload }: { b: OpenBill; token: string; reload: () => void }) {
  // The sentence they agree to shows once they want to change how they pay, or at once when something is owed.
  const [changing, setChanging] = useState(b.terms.owed > 0);
  const { ways } = b.terms;
  const [way, setWay] = useState((ways.find((w) => w.way === b.terms.last) ?? ways[0]!).way);
  const t = ways.find((w) => w.way === way) ?? ways[0]!;
  const owed = b.terms.owed;
  const money = (n: number) => formatMoney(n, b.currency);
  const { phase, busy, error, setError, submit } = usePay(`/api/bill/${token}`, b.terms.started && !b.mine, t, reload);
  const over = b.status === "ended" && !owed;
  // A month with only free services isn't a payment, so the first one with an amount is the next.
  const free = !b.next_amount && !b.ending ? b.repeats.filter((r) => r.on && r.amount).sort((x, y) => x.on!.localeCompare(y.on!))[0] : undefined;
  // What was announced for the same day comes on top.
  const withNext = b.extras.reduce((n, u) => n + (u.on === b.next_on ? u.amount : 0), 0);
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
        {b.status !== "ended" ? b.repeats.map((r, i) => (
          <Fact key={i} icon={EVERY_ICON[r.every]} label={r.every === "month" && b.services.some((s) => s.rule) ? "Monthly minimum" : `${EVERY_LABEL[r.every]} payment`}>
            <span className="tabular-nums">{money(r.amount)}</span>{r.every !== "month" && r.on && b.status === "active" ? ` on ${fmtDay(r.on, { year: true })}` : ""}
          </Fact>
        )) : null}
        {b.soon && b.soon.on > b.next_on ? (
          <Fact icon={<Trending />} label={SOON[b.soon.why]}>
            <span className="tabular-nums">{sumWords(b.soon.repeats.map((r) => ({ every: r.every, total: r.amount })), money)}</span> from {fmtDay(b.soon.on, { year: true })}
          </Fact>
        ) : null}
        {b.status === "active" ? (
          <Fact icon={<Calendar />} label={b.ending ? "Final payment" : "Next payment"}>
            {withNext || b.repeats.length > 1 ? <><span className="tabular-nums">{money(free && !withNext ? free.amount : b.next_amount + withNext)}</span> on </> : null}{fmtDay(free && !withNext ? free.on! : b.next_on, { year: true })}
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

/** A month above the agreed maximum, waiting for their yes. */
function Ask({ b, ask: u, token, reload }: { b: OpenBill; ask: UsageAsk; token: string; reload: () => void }) {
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
    const { error: failed } = await sb.rpc("usage_answer", { p_token: token, p_id: u.id, p_yes: yes, p_statement: yes ? u.statement : null, p_name: yes ? name : null });
    setBusy(null);
    if (failed) setError(plainError(failed.message, "Submission failed. Please try again."));
    if (!failed || /was updated/.test(failed.message)) reload();
  }
  return (
    <form
      aria-label={`Approval of ${u.name}`}
      onSubmit={(e) => {
        e.preventDefault();
        void answer(true);
      }}
      className={PAPER}
    >
      <h2 className={HEAD}>
        <Calculator /> Amount above the maximum
      </h2>
      <dl className="space-y-2 text-[14px]">
        <Fact icon={<Package />} label="Service">{u.name}</Fact>
        <Fact icon={<Calendar />} label="Period">{u.days}</Fact>
        <Fact icon={<Calculator />} label="Calculation"><span className="tabular-nums">{u.words}</span></Fact>
        <Fact icon={<Trending />} label="Agreed maximum"><span className="tabular-nums">{money(u.most)}</span></Fact>
        <Fact icon={<Receipt />} label="Already charged"><span className="tabular-nums">{money(u.least)}</span></Fact>
        <Fact icon={<Dollar />} label={u.tax_bp ? "Charge after approval, with tax" : "Charge after approval"}><span className="font-semibold tabular-nums">{money(u.total)}</span></Fact>
      </dl>
      <Field label="Full name">
        <Input aria-label="Full name" autoComplete="name" maxLength={200} disabled={b.mine} className="!h-11 text-[16px]" value={name} onChange={(e) => { setName(e.target.value); setError(""); }} />
      </Field>
      <p className="text-[13px] leading-relaxed wrap-anywhere text-muted">{u.statement} If declined, the agreed maximum is charged.</p>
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

/** A higher price, waiting for their yes. */
function Change({ b, change: c, token, reload }: { b: OpenBill; change: NonNullable<OpenBill["change"]>; token: string; reload: () => void }) {
  const sb = useDb();
  const [name, setName] = useState("");
  // Open once they decline. A reason is theirs to give.
  const [reason, setReason] = useState<string | null>(null);
  const [busy, setBusy] = useState<"yes" | "no" | null>(null);
  const [error, setError] = useState("");
  const money = (n: number) => formatMoney(n, b.currency);
  async function answer(yes: boolean) {
    if (busy) return;
    if (!yes && reason === null) return setReason("");
    if (yes && name.trim().length < 2) return setError("Full name required");
    setBusy(yes ? "yes" : "no");
    setError("");
    const { error: failed } = await sb.rpc("bill_answer", { p_token: token, p_change: c.id, p_yes: yes, p_statement: yes ? c.statement : null, p_name: yes ? name : null, p_reason: yes ? null : reason });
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
        {c.items.map((i, n) => (
          <Fact key={n} icon={<Package />} label={i.service}>
            <span className="tabular-nums">
              <s className="text-faint">{money(i.was * i.qty)}</s> {money(i.price * i.qty)}{SHORT[i.every ?? "month"]}
            </span>
          </Fact>
        ))}
        {c.repeats.map((r) => (
          <Fact key={r.every} icon={<Dollar />} label={`New ${EVERY_LABEL[r.every].toLowerCase()} total`}>
            <span className="font-semibold tabular-nums">{money(r.amount)}</span>{r.on && r.on !== c.on ? ` from ${fmtDay(r.on, { year: true })}` : ""}
          </Fact>
        ))}
        {(b.status === "active" || c.on > b.next_on) && c.repeats.some((r) => r.on === c.on) ? (
          <Fact icon={<Calendar />} label="Effective date">
            {fmtDay(c.on, { year: true })}
          </Fact>
        ) : null}
      </dl>
      <Field label="Full name">
        <Input aria-label="Full name" autoComplete="name" maxLength={200} disabled={b.mine} className="!h-11 text-[16px]" value={name} onChange={(e) => { setName(e.target.value); setError(""); }} />
      </Field>
      <p className="text-[13px] leading-relaxed wrap-anywhere text-muted">{c.statement}</p>
      {reason !== null ? (
        <Field label="Reason (optional)">
          <TextArea autoFocus aria-label="Reason" rows={3} maxLength={2000} disabled={b.mine} className="text-[16px]" value={reason} onChange={(e) => setReason(e.target.value)} />
        </Field>
      ) : null}
      {error ? <ErrorNote message={error} /> : null}
      <div className="flex flex-wrap gap-2">
        <Button type="submit" busy={busy === "yes"} disabled={b.mine || busy !== null} className="flex-1">
          <ThumbsUp size={14} /> Approve
        </Button>
        <Button variant="ghost" busy={busy === "no"} disabled={b.mine || busy !== null} onClick={() => void answer(false)}>
          <X size={14} /> {reason === null ? "Decline" : "Confirm decline"}
        </Button>
      </div>
    </form>
  );
}
