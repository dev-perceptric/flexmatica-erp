"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { ArrowRight, Hourglass, Repeat } from "../Icons";
import { Modal } from "../Overlay";
import { Select, selectField } from "../Select";
import { fmtDay } from "@/lib/format";
import { Button, ErrorNote, Field, Loading, useApp, useLoad } from "../ui";
import { formatMoney } from "@/lib/books/money";
import { BOX, REPEATING, SHORT, stayWords, todayIn, type Line } from "@/lib/quotes";
import { rateWords } from "@/lib/rates";
import { firstCharge, percent, type Raise } from "@/lib/raises";
import { Cancel } from "./moneyBits";
import { attempt } from "./quoteBits";
import { MoneyInput } from "./QuoteLines";
import { FromField, lineKey, newPrice, NO_RAISE, partTotals, RaiseFields, running, type RunningPart } from "./raiseBits";

type Loaded = { currency: string; next_on: string; anchor: number; min_until: string | null; billing_parts: (RunningPart & { quotes: { min_months: number } | null })[] };

/** What a renewal from a day starts with: renew_start in db/063_money_care.sql. */
type Start = { from: string; parts: { quote_id: string; lines: Line[]; tax_bp: number; yearly_bp: number }[]; later: string | null };

/** A new quote with everything the client pays for now. Nothing changes until they sign it. */
export function RenewDialog({ id, name, onClose }: { id: string; name: string; onClose: () => void }) {
  const { sb, ws } = useApp();
  const rec = useLoad(async () => {
    const { data, error } = await sb.from("billing").select("currency, next_on, anchor, min_until, billing_parts(quote_id, lines, tax_bp, pending, ended_on, created_at, quotes(min_months))").eq("company_id", id).eq("workspace_id", ws.id).order("created_at", { referencedTable: "billing_parts" }).single();
    if (error) throw new Error(error.message);
    return data as unknown as Loaded;
  }, `renew:${id}`);
  if (rec.data) return <Form id={id} name={name} b={rec.data} onClose={onClose} />;
  return <Modal title={`Renew ${name}`} onClose={onClose} wide footer={<Cancel onClose={onClose} />}>{rec.error ? <ErrorNote message={rec.error} /> : <Loading />}</Modal>;
}

function Form({ id, name, b, onClose }: { id: string; name: string; b: Loaded; onClose: () => void }) {
  const { sb, ws } = useApp();
  const router = useRouter();
  const today = todayIn(ws.timezone);
  const live = running(b.billing_parts) as Loaded["billing_parts"];
  const [raise, setRaise] = useState<Raise>(NO_RAISE);
  const [own, setOwn] = useState<Record<string, number>>({});
  const [months, setMonths] = useState(live.at(-1)?.quotes?.min_months ?? 0);
  const [from, setFrom] = useState(firstCharge(b.next_on, b.min_until && b.min_until > b.next_on ? b.min_until : b.next_on, b.anchor));
  const [busy, setBusy] = useState(false);
  // The prices agreed for that day, so an increase the client approved stays.
  const start = useLoad(async () => {
    const { data, error } = await sb.rpc("renew_start", { p_company: id, p_from: from });
    if (error) throw new Error(error.message);
    return { ...(data as Omit<Start, "from">), from };
  }, `renew:${id}:${from}`);
  const parts = start.data?.parts ?? [];
  const agreed = parts.some((p) => p.lines.some((l) => live.find((x) => x.quote_id === p.quote_id)?.lines.find((x) => x.id === l.id)?.price !== l.price));
  const yearly = parts.map((p) => p.yearly_bp);
  const low = Math.min(...yearly);
  const money = (n: number) => formatMoney(n, b.currency);
  const next = parts.map((p) => ({ ...p, lines: p.lines.map((l) => ({ ...l, price: newPrice(l, lineKey(p.quote_id, l.id), raise, own) })) }));
  const [now, then] = [partTotals(parts), partTotals(next)];
  async function make() {
    if (busy) return;
    setBusy(true);
    const made = await attempt(() => sb.rpc("quote_renew", { p_company: id, p_months: months, p_from: from, p_prices: next.flatMap((p) => p.lines.map((l) => ({ quote: p.quote_id, line: l.id, price: l.price }))) }), "Couldn't create the renewal");
    if (made) return router.push(`/quotes/${made.data as string}`);
    setBusy(false);
  }
  return (
    <Modal title={`Renew ${name}`} onClose={onClose} wide submit locked={busy} footer={<><Cancel onClose={onClose} /><Button busy={busy} disabled={!then.length || from < today || start.data?.from !== from} onClick={() => void make()}><Repeat size={14} /> Create renewal</Button></>}>
      <RaiseFields value={raise} currency={b.currency} onChange={setRaise} />
      <div className="grid gap-x-4 gap-y-3 sm:grid-cols-2">
        <Field icon={<Hourglass />} label="New minimum term">
          <Select className={selectField} ariaLabel="New minimum term" value={months} onChange={setMonths} options={[0, 3, 6, 12].map((n) => ({ value: n, label: stayWords(n) }))} />
        </Field>
        <FromField label="First payment from" value={from} min={today} onChange={setFrom} />
      </div>
      {start.error ? <ErrorNote message={start.error} /> : null}
      {agreed ? <p className="text-muted">Approved price increase included</p> : null}
      {start.data?.later ? <p className="text-muted">The increase approved from {fmtDay(start.data.later, { year: true })} is not included, and the renewal replaces it</p> : null}
      {yearly.some((y) => y !== low) ? <p className="text-muted">The services have different yearly increases. The renewal has the lowest: {low ? percent(low) : "none"}</p> : null}
      <ul aria-label="Services" className="divide-y divide-line-light border-t border-line pt-1">
        {parts.flatMap((p, k) =>
          p.lines.map((l, i) => {
            const key = lineKey(p.quote_id, l.id);
            return (
              <li key={key} className="grid grid-cols-[minmax(0,1fr)_auto_112px] items-center gap-x-3 py-1.5">
                <span className={`min-w-0 font-medium wrap-anywhere ${l.rate ? "col-span-3" : ""}`}>{l.name}{l.qty > 1 ? <span className="font-normal text-muted"> × {l.qty}</span> : null}{l.rate ? <span className="block font-normal text-muted tabular-nums">{rateWords({ price: l.price, rate: l.rate }, b.currency)}</span> : null}</span>
                {l.rate ? null : <>
                <span className="text-muted tabular-nums">{money(l.price)}{SHORT[l.every]}</span>
                <span className="[&_input]:text-right"><MoneyInput label={`New price of ${l.name}`} value={next[k]!.lines[i]!.price} currency={b.currency} onChange={(v) => setOwn((was) => { const n = { ...was }; if (v === newPrice(l, key, raise, {})) delete n[key]; else n[key] = v; return n; })} /></span>
                </>}
              </li>
            );
          }),
        )}
      </ul>
      <div className="space-y-1 border-t border-line pt-3">
        {REPEATING.map((every) => {
          const [was, is] = [now, then].map((list) => list.find((t) => t.every === every)?.total ?? 0) as [number, number];
          return was || is ? (
            <p key={every} className="flex flex-wrap items-center justify-end gap-x-2 tabular-nums">
              <span className="mr-auto text-muted">{BOX[every].total}</span>
              {was !== is ? <><span className="text-muted">{money(was)}</span><ArrowRight size={13} className="text-faint" /></> : null}
              <span className="font-semibold">{money(is)}</span>
            </p>
          ) : null;
        })}
      </div>
    </Modal>
  );
}
