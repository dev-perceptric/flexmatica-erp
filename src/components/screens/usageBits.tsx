"use client";

import { useState } from "react";
import { useMail } from "../Db";
import { askConfirm } from "../Dialogs";
import { Bell, Calculator, CircleAlert, LinkIcon } from "../Icons";
import { Badge, Button, Input, Segmented, useApp, type Tone } from "../ui";
import { notify } from "../Undo";
import { formatMoney, fromMinor } from "@/lib/books/money";
import { fmtDay } from "@/lib/format";
import { leastIn, todayIn, type Rate } from "@/lib/quotes";
import { chargeDay, outcome, readCount, ruleOf, usageWords, withTax } from "@/lib/rates";
import { billLink } from "./payBits";
import { attempt, copyLink } from "./quoteBits";

/** One month of a variable price (public.usages). */
export type Usage = {
  id: string;
  company_id: string;
  name: string;
  rate: Rate;
  least: number;
  tax_bp: number;
  currency: string;
  from_on: string;
  to_on: string;
  count: number | null;
  amount: number | null;
  extra: number | null;
  state: "open" | "asked" | "told" | "charged" | "none";
  charge_on: string | null;
  entered_at: string | null;
  answer: "approved" | "declined" | null;
};
/** With whose it is and when they're charged next. */
export type OwnUsage = Usage & { companies: { id: string; name: string; billing: { status: "active" | "paused" | "ended"; next_on: string; token: string } }; invoices: { status: string } };
export const USAGE = "id, company_id, name, rate, least, tax_bp, currency, from_on, to_on, count, amount, extra, state, charge_on, entered_at, answer";
export const OWN_USAGE = `${USAGE}, companies!inner(id, name, billing!inner(status, next_on, token)), invoices!usages_invoice_id_fkey!inner(status)`;

const STATE: Record<Usage["state"], [string, Tone]> = { open: ["Amount required", "amber"], asked: ["Approval pending", "violet"], told: ["Scheduled", "sky"], charged: ["Charged", "green"], none: ["Covered by minimum", "gray"] };
export const usageState = (u: Pick<Usage, "state" | "to_on">, today: string): [string, Tone] => (u.state === "open" && u.to_on > today ? ["Current period", "gray"] : STATE[u.state]);
export const periodOf = (u: Pick<Usage, "from_on" | "to_on">) => `${fmtDay(u.from_on)} to ${fmtDay(u.to_on, { year: true })}`;
const plural = (n: number, one: string) => `${n} ${n === 1 ? one : `${one}s`}`;

type Typed = { text: string; ask: boolean };
/** What was typed for each month, what it comes to, and sending it. Kept by whoever shows the rows, so one button sends them all. */
export function useAmounts(rows: OwnUsage[], reload: () => void) {
  const { sb, ws } = useApp();
  const emailed = useMail();
  const today = todayIn(ws.timezone);
  const [typed, setTyped] = useState<Record<string, Typed>>({});
  const [left, setLeft] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const set = (id: string, part: Partial<Typed>) => {
    setTyped((was) => ({ ...was, [id]: { ...(was[id] ?? { text: "", ask: false }), ...part } }));
    setLeft((was) => { const { [id]: gone, ...rest } = was; void gone; return rest; });
  };
  const read = (u: OwnUsage) => {
    const count = readCount(u.rate, typed[u.id]?.text ?? "", u.currency);
    if (count === undefined || count === null) return { count, ask: false as const };
    const o = outcome(u.rate, u.least, count);
    const ask = o.over && Boolean(typed[u.id]?.ask);
    const extra = withTax(ask ? o.full - u.least : o.extra, u.tax_bp);
    return { ...o, count, ask, charge: extra < leastIn(u.currency) ? 0 : extra, day: chargeDay(u.companies.billing, u.to_on, today) };
  };
  const filled = rows.flatMap((u) => { const r = read(u); return typeof r.count === "number" ? [{ u, r: r as Extract<typeof r, { count: number }> }] : []; });
  const bad = rows.some((u) => read(u).count === null);
  const sum = filled.reduce((n, x) => n + (x.r.ask || x.u.currency !== ws.currency ? 0 : x.r.charge), 0);
  async function send() {
    if (busy || !filled.length || bad) return;
    const [charges, asks] = [filled.filter((x) => x.r.charge && !x.r.ask), filled.filter((x) => x.r.ask)];
    const clients = new Set(charges.map((x) => x.u.company_id)).size;
    const body = [charges.length ? (emailed ? `${plural(clients, "client")} will receive an email with the amount and the charge date.` : `${plural(clients, "client")} will be charged. Emails are off, so please inform them of the amount.`) : "", asks.length ? `${plural(asks.length, "amount")} will be sent for approval.` : "", "Confirmed amounts can't be changed."].filter(Boolean).join(" ");
    if (!(await askConfirm(`Confirm ${plural(filled.length, "amount")}?`, { body, ok: "Confirm" }))) return;
    setBusy(true);
    const done = await attempt(() => sb.rpc("usages_enter", { p_ws: ws.id, p_rows: filled.map((x) => ({ id: x.u.id, count: x.r.count, ask: x.r.ask })) }), "Couldn't confirm the amounts");
    setBusy(false);
    if (!done) return;
    const back = (done.data as { left: { id: string; why: string }[] }).left;
    const failed = Object.fromEntries(back.map((l) => [l.id, l.why]));
    setLeft(failed);
    setTyped((was) => Object.fromEntries(Object.entries(was).filter(([id]) => failed[id])));
    notify(back.length ? `${plural(back.length, "amount")} not confirmed` : `${plural(filled.length, "amount")} confirmed`);
    reload();
  }
  return { typed, set, read, left, filled, bad, sum, busy, send };
}
export type Amounts = ReturnType<typeof useAmounts>;

/** One month to fill in: the number on the left, what it comes to beside it. */
export function AmountRow({ u, a, name }: { u: OwnUsage; a: Amounts; /** Only where the client isn't already named. */ name?: boolean }) {
  const r = a.read(u);
  const money = (n: number) => formatMoney(n, u.currency);
  const paused = u.companies.billing.status === "paused";
  const label = u.rate.kind === "unit" ? "Quantity" : u.rate.kind === "share" ? u.rate.of : "Final amount";
  const why = a.left[u.id];
  const show = () => {
    // Shown the way it's read once they move on.
    if (typeof r.count === "number") a.set(u.id, { text: u.rate.kind === "unit" ? String(r.count) : formatMoney(r.count, u.currency) });
  };
  return (
    <li className="grid items-start gap-x-5 gap-y-2 py-3 sm:grid-cols-[minmax(0,1fr)_152px_minmax(0,276px)]">
      <div className="min-w-0">
        <p className="font-medium wrap-anywhere">{u.name}{name ? <span className="font-normal text-muted">, {u.companies.name}</span> : null}</p>
        <p className="text-[12px] text-muted">{periodOf(u)}</p>
        <p className="mt-0.5 text-[12px] wrap-anywhere text-muted tabular-nums">{u.rate.kind === "range" ? "" : `${ruleOf(u.rate, u.currency)}. `}{money(u.least)} to {money(u.rate.most)}</p>
      </div>
      <div className="min-w-0">
        <span className="mb-1 block text-[12px] text-muted first-letter:uppercase">{label}</span>
        <Input
          aria-label={`${label}, ${u.name}, ${u.companies.name}, ${periodOf(u)}`}
          inputMode="decimal"
          className="tabular-nums"
          disabled={paused || a.busy}
          placeholder={u.rate.kind === "unit" ? "0" : money(0)}
          aria-invalid={r.count === null || Boolean(why) || undefined}
          value={a.typed[u.id]?.text ?? ""}
          onFocus={() => typeof r.count === "number" && u.rate.kind !== "unit" && a.set(u.id, { text: fromMinor(r.count, u.currency) })}
          onBlur={show}
          onChange={(e) => a.set(u.id, { text: e.target.value })}
        />
      </div>
      <div className="min-w-0 sm:pt-[22px]" aria-live="polite">
        {paused ? (
          <Badge tone="amber">Billing paused</Badge>
        ) : why ? (
          <p className="flex items-start gap-1.5 text-danger"><CircleAlert size={14} className="mt-0.5" /> {why}</p>
        ) : r.count === null ? (
          <p className="text-danger">Number required</p>
        ) : typeof r.count === "number" && "full" in r ? (
          <div className="space-y-1.5">
            {r.over ? (
              <>
                <p className="flex items-start gap-1.5 wrap-anywhere text-warning"><CircleAlert size={14} className="mt-0.5" /> <span className="tabular-nums">{money(r.full)}, above the maximum of {money(u.rate.most)}</span></p>
                <Segmented value={r.ask ? "ask" : "most"} onChange={(v: "ask" | "most") => a.set(u.id, { ask: v === "ask" })} options={[{ value: "most", label: "Charge maximum" }, { value: "ask", label: "Request approval" }]} />
              </>
            ) : null}
            <p className="tabular-nums">
              {r.charge ? <><span className="font-medium">+{money(r.charge)}</span> <span className="text-muted">{r.ask ? "after approval" : `on ${fmtDay(r.day)}`}</span></> : <span className="text-muted">Covered by the minimum</span>}
            </p>
            {r.over ? null : <p className="text-[12px] text-muted tabular-nums">Total {money(r.counts)}{u.tax_bp && r.charge ? ", charge includes tax" : ""}</p>}
          </div>
        ) : null}
      </div>
    </li>
  );
}

/** What's behind the button, and the button. */
export function AmountBar({ a }: { a: Amounts }) {
  const { ws } = useApp();
  return (
    <div className="flex flex-wrap items-center gap-x-6 gap-y-2">
      <p aria-live="polite" className="min-w-0 flex-1 basis-28">
        <span className="font-medium">{plural(a.filled.length, "amount")}</span>
        {a.sum ? <span className="text-success tabular-nums"> +{formatMoney(a.sum, ws.currency)}</span> : <span className="text-muted"> entered</span>}
      </p>
      <Button busy={a.busy} disabled={!a.filled.length || a.bad} onClick={() => void a.send()}>
        <Calculator size={14} /> Confirm amounts
      </Button>
    </div>
  );
}

/** A number that's in: what it came to, where it stands, and what can still be done about it. */
export function UsageRow({ u, name, reload }: { u: Usage & { companies: { id: string; name: string; billing: { token: string } } }; name?: boolean; reload: () => void }) {
  const { sb, ws } = useApp();
  const emailed = useMail();
  const [busy, setBusy] = useState(false);
  const today = todayIn(ws.timezone);
  const money = (n: number) => formatMoney(n, u.currency);
  const [label, tone] = usageState(u, today);
  const charge = u.extra ? withTax(u.extra, u.tax_bp) : 0;
  async function remind() {
    setBusy(true);
    const ok = await attempt(() => sb.rpc("usage_remind", { p_id: u.id }), "Couldn't send the reminder");
    setBusy(false);
    if (ok) notify(ok.data ? "Reminder sent" : "Already emailed within the last day");
  }
  async function cap() {
    if (!(await askConfirm("Charge the agreed maximum?", { body: `The approval request ends. ${u.companies.name} is charged up to ${money(u.rate.most)} for this period.`, ok: "Charge maximum" }))) return;
    if (await attempt(() => sb.rpc("usage_cap", { p_id: u.id }))) notify("Agreed maximum scheduled");
    reload();
  }
  return (
    <li className="flex flex-wrap items-center gap-x-4 gap-y-1.5 py-2.5">
      <div className="min-w-0 flex-1 basis-60">
        <p className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <span className="font-medium wrap-anywhere">{u.name}{name ? <span className="font-normal text-muted">, {u.companies.name}</span> : null}</span>
          <Badge tone={tone}>{label}</Badge>
        </p>
        <p className="mt-0.5 text-[12px] wrap-anywhere text-muted tabular-nums">
          {periodOf(u)}{u.count === null ? "" : `. ${usageWords(u.rate, u.count, u.currency)}`}{u.answer === "approved" ? ". Approved by the client" : u.amount !== null && u.amount > u.rate.most ? `. Agreed maximum ${money(u.rate.most)}` : ""}
        </p>
      </div>
      {charge ? (
        <p className="tabular-nums max-sm:w-full sm:text-right">
          <span className="font-medium">+{money(charge)}</span>
          {u.charge_on ? <span className="text-[12px] text-muted max-sm:ml-1.5 sm:block">{u.state === "charged" ? "" : "on "}{fmtDay(u.charge_on, { year: true })}</span> : null}
        </p>
      ) : null}
      {u.state === "asked" && ws.role !== "member" ? (
        <span className="flex flex-wrap gap-x-1 max-sm:w-full">
          {emailed ? <Button variant="plain" busy={busy} onClick={() => void remind()}><Bell size={14} /> Send reminder</Button> : <Button variant="plain" onClick={() => void copyLink(billLink(u.companies.billing.token))}><LinkIcon size={14} /> Copy link</Button>}
          <Button variant="plain" onClick={() => void cap()}>Charge maximum</Button>
        </span>
      ) : null}
    </li>
  );
}
