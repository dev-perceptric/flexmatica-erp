"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { useMail } from "../Db";
import { askConfirm } from "../Dialogs";
import { ArrowRight, Building, CircleAlert, Mail, Trending } from "../Icons";
import { allRows } from "../Records";
import { Badge, Button, Checkbox, CompanyLogo, Empty, ErrorNote, Loading, Page, Search, Section, useApp, useLoad } from "../ui";
import { notify } from "../Undo";
import { formatMoney } from "@/lib/books/money";
import { chunks } from "@/lib/bulk";
import { fmtDay } from "@/lib/format";
import { SHORT, sumWords, todayIn, worthOf, type Every } from "@/lib/quotes";
import { firstCharge, percent, soonYearly, type Raise } from "@/lib/raises";
import { attempt } from "./quoteBits";
import { MoneyInput } from "./QuoteLines";
import { FromField, lineKey, newPrice, NO_RAISE, partTotals, RaiseFields, running, type RunningPart } from "./raiseBits";

type Row = {
  company_id: string;
  status: "active" | "paused" | "ended";
  ending: boolean;
  monthly: number;
  currency: string;
  next_on: string;
  anchor: number;
  companies: { id: string; name: string };
  billing_parts: (RunningPart & { yearly_bp: number; raise_on: string | null })[];
  billing_changes: { state: string; applied_at: string | null }[];
};
const KEY = "increase:clients";

/** The clients picked on the Clients list, for the page that opens next. */
export function pickForIncrease(ids: string[]) {
  try {
    sessionStorage.setItem(KEY, JSON.stringify(ids));
  } catch {
    // Without it the page starts with every client.
  }
}
function picked(): Set<string> | null {
  try {
    const ids = JSON.parse(sessionStorage.getItem(KEY) ?? "null") as string[] | null;
    return ids?.length ? new Set(ids) : null;
  } catch {
    return null;
  }
}

/** How many the database takes at once. */
const GROUP = 500;
/** Why someone can't be asked now. The database says the same. */
const blocked = (r: Row) =>
  r.ending ? "Final payment already set" : r.billing_parts.some((p) => p.pending && !p.ended_on) ? "Renewal already signed" : r.billing_changes.some((c) => c.state === "open") ? "Price change already pending" : r.billing_changes.some((c) => c.state === "approved" && !c.applied_at) ? "Increase already approved" : running(r.billing_parts).every((p) => p.lines.every((l) => l.rate)) ? "Variable prices only" : null;
/** The first of next month. */
const monthStart = (today: string) => {
  const [y, m] = today.split("-").map(Number) as [number, number];
  return new Date(Date.UTC(y, m, 1)).toISOString().slice(0, 10);
};

/** New prices for many clients: how much, from when, and every price before anything is sent. */
export function NewIncrease() {
  const { sb, ws } = useApp();
  const router = useRouter();
  const rec = useLoad(
    () => allRows<Row>((a, b) => sb.from("billing").select("company_id, status, ending, monthly, currency, next_on, anchor, companies!inner(id, name), billing_parts(quote_id, lines, tax_bp, pending, ended_on, yearly_bp, raise_on), billing_changes(state, applied_at)").eq("workspace_id", ws.id).neq("status", "ended").order("company_id").range(a, b)),
    `${ws.id}:increase`,
  );
  const back = [{ label: "Clients", onClick: () => router.push("/clients") }, { label: "Price increases", onClick: () => router.push("/clients/increases") }];
  if (ws.role === "member" || !rec.data?.length)
    return (
      <Page icon={<Trending size={14} />} title="New price increase" crumbs={back}>
        {ws.role === "member" ? <Empty title="Owner or admin access required" /> : rec.error ? <ErrorNote message={rec.error} /> : rec.data ? <Empty figure="plot" title="No clients with recurring billing" /> : <Loading />}
      </Page>
    );
  return <Preview rows={[...rec.data].sort((a, b) => a.companies.name.localeCompare(b.companies.name))} crumbs={back} reload={rec.reload} />;
}

function Preview({ rows, crumbs, reload }: { rows: Row[]; crumbs: { label: string; onClick: () => void }[]; reload: () => void }) {
  const { sb, ws } = useApp();
  const router = useRouter();
  const emailed = useMail();
  const today = todayIn(ws.timezone);
  const [raise, setRaise] = useState<Raise>(NO_RAISE);
  const [from, setFrom] = useState(() => monthStart(today));
  // Those picked on the Clients list, else everyone who can be asked.
  const [asked] = useState<Set<string>>(() => {
    const ids = picked();
    return new Set(rows.filter((r) => !blocked(r) && (!ids || ids.has(r.company_id))).map((r) => r.company_id));
  });
  // Ticked or unticked by hand. Without that, a client whose yearly increase is close is left out.
  const [hand, setHand] = useState<Record<string, boolean>>({});
  const [later, setLater] = useState(true);
  const [own, setOwn] = useState<Record<string, number>>({});
  const [find, setFind] = useState("");
  const [busy, setBusy] = useState(false);
  // One id for each group of one press, so a second try after a lost answer can't ask anyone twice.
  const ids = useRef<{ id: string; rows: string }[]>([]);

  const all = rows.map((r) => {
    const day = firstCharge(r.next_on, from, r.anchor);
    const parts = (running(r.billing_parts) as Row["billing_parts"]).map((p) => ({ ...p, next: p.lines.map((l) => ({ ...l, price: newPrice(l, lineKey(p.quote_id, l.id), raise, own) })) }));
    const now = partTotals(parts);
    const then = partTotals(parts.map((p) => ({ lines: p.next, tax_bp: p.tax_bp })));
    const up = parts.reduce((n, p) => n + worthOf(p.next, p.tax_bp) - worthOf(p.lines, p.tax_bp), 0);
    const items = parts.flatMap((p) => p.next.flatMap((l, i) => (l.price > p.lines[i]!.price ? [{ quote: p.quote_id, line: l.id, was: p.lines[i]!.price, price: l.price }] : [])));
    return { r, parts, now, then, up, items, lower: parts.some((p) => p.next.some((l, i) => l.price < p.lines[i]!.price)), day, soon: soonYearly(parts, day) };
  });
  const open = all.filter((x) => !blocked(x.r));
  const shut = all.filter((x) => blocked(x.r));
  const on = new Set(open.filter((x) => hand[x.r.company_id] ?? (asked.has(x.r.company_id) && !x.soon)).map((x) => x.r.company_id));
  const chosen = open.filter((x) => on.has(x.r.company_id));
  const ready = chosen.filter((x) => x.items.length && !x.lower);
  const seen = open.filter((x) => x.r.companies.name.toLowerCase().includes(find.trim().toLowerCase()));
  const more = ready.filter((x) => x.r.currency === ws.currency).reduce((n, x) => n + x.up, 0);
  const every = seen.length > 0 && seen.every((x) => on.has(x.r.company_id));
  const set = (ids: string[], add: boolean) => setHand((was) => ({ ...was, ...Object.fromEntries(ids.map((i) => [i, add])) }));
  const clients = (n: number) => `${n} ${n === 1 ? "client" : "clients"}`;

  async function send() {
    if (busy || !ready.length || from < today) return;
    if (!(await askConfirm(`Request approval from ${clients(ready.length)}?`, { body: emailed ? "Each client receives an email. Current prices stay until a client approves." : "Current prices stay until a client approves.", ok: "Request approval" }))) return;
    setBusy(true);
    let made = 0;
    const left: { name: string; why: string }[] = [];
    // The database takes 500 at a time. A group that was sent before keeps its id, so it is only answered again.
    for (const rows of chunks(ready.map((x) => ({ company: x.r.company_id, items: x.items, later: later && !!x.soon })), GROUP)) {
      const key = JSON.stringify([from, rows]);
      let group = ids.current.find((g) => g.rows === key);
      if (!group) ids.current.push((group = { id: crypto.randomUUID(), rows: key }));
      const done = await attempt(() => sb.rpc("price_raise", { p_id: group.id, p_ws: ws.id, p_from: from, p_rows: rows }), made ? `Requested from ${clients(made)}. Couldn't send the rest` : "Couldn't send the requests");
      if (!done) return setBusy(false);
      const said = done.data as { made: number; left: typeof left };
      made += said.made;
      left.push(...said.left);
    }
    setBusy(false);
    if (left.length) notify(`Not included: ${left.slice(0, 3).map((x) => `${x.name} (${x.why.toLowerCase()})`).join(", ")}${left.length > 3 ? ` and ${left.length - 3} more` : ""}`);
    else notify(`Approval requested from ${clients(made)}`);
    if (made) return router.push("/clients/increases");
    ids.current = [];
    reload();
  }

  return (
    <Page icon={<Trending size={14} />} title="New price increase" crumbs={crumbs}>
      <div className="flex min-h-full flex-col">
      <div className="mx-auto w-full max-w-[920px] space-y-8 pb-16">
        <RaiseFields value={raise} currency={ws.currency} onChange={setRaise}>
          <FromField value={from} min={today} onChange={setFrom} />
        </RaiseFields>
        <Section icon={<Building />} label="Clients" count={open.length} actions={open.length > 8 ? <span className="w-44"><Search value={find} onChange={setFind} placeholder="Client name" label="Find a client" /></span> : null}>
          {seen.length ? (
            <>
              <div className="mt-1 flex min-h-9 items-center gap-3 border-b border-line text-muted">
                <Checkbox label={every ? "Exclude all" : "Include all"} checked={every} indeterminate={!every && seen.some((x) => on.has(x.r.company_id))} onChange={() => set(seen.map((x) => x.r.company_id), !every)} />
                <span className="flex-1">{chosen.length} of {open.length} included</span>
              </div>
              <ul className="divide-y divide-line-light">
                {seen.map((x) => (
                  <Client key={x.r.company_id} x={x} on={on.has(x.r.company_id)} onToggle={(v) => set([x.r.company_id], v)} raise={raise} setOwn={setOwn} />
                ))}
              </ul>
            </>
          ) : (
            <Empty compact title={find ? "No matching clients" : "No clients available"} />
          )}
        </Section>
        {chosen.some((x) => x.soon) ? (
          <label className="flex cursor-pointer items-start gap-3">
            <Checkbox label="Move their yearly increase" checked={later} onChange={setLater} />
            <span><span className="block font-medium">Move their yearly increase to a year after this one</span><span className="block text-muted">It counts once the client approves</span></span>
          </label>
        ) : null}
        {shut.length ? (
          <Section icon={<CircleAlert />} label="Not available" count={shut.length}>
            <ul className="mt-1 divide-y divide-line-light">
              {shut.map((x) => (
                <li key={x.r.company_id} className="flex min-h-11 flex-wrap items-center gap-x-3 gap-y-1 py-2">
                  <CompanyLogo name={x.r.companies.name} size={24} />
                  <Link href={`/clients/${x.r.company_id}/billing`} className="min-w-0 flex-1 basis-40 font-medium wrap-anywhere hover:underline">{x.r.companies.name}</Link>
                  <Badge>{blocked(x.r)}</Badge>
                </li>
              ))}
            </ul>
          </Section>
        ) : null}
      </div>
      {/* Stays in sight: what pressing the button will do. */}
      <div className="sticky -bottom-4 z-10 mt-auto -mx-(--gutter) -mb-4 border-t border-line bg-panel px-(--gutter) py-3 md:-bottom-6 md:-mb-6">
        <div className="mx-auto flex max-w-[920px] flex-wrap items-center gap-x-6 gap-y-2">
          <p aria-live="polite" className="min-w-0 flex-1 basis-28">
            <span className="font-medium">{clients(ready.length)}</span>
            {more ? <span className="text-success tabular-nums"> +{formatMoney(more, ws.currency)}/mo</span> : <span className="text-muted"> with a new price</span>}
          </p>
          <Button busy={busy} disabled={!ready.length || from < today} onClick={() => void send()}>
            <Mail size={14} /> Request approval
          </Button>
        </div>
      </div>
      </div>
    </Page>
  );
}

type Shown = { soon: { bp: number; on: string } | null; r: Row; parts: (RunningPart & { next: RunningPart["lines"] })[]; now: { every: Every; total: number }[]; then: { every: Every; total: number }[]; items: object[]; lower: boolean; day: string };
/** One client: what they pay, what they'd pay, and each service's new price. */
function Client({ x, on, onToggle, raise, setOwn }: { x: Shown; on: boolean; onToggle: (v: boolean) => void; raise: Raise; setOwn: React.Dispatch<React.SetStateAction<Record<string, number>>> }) {
  const money = (n: number) => formatMoney(n, x.r.currency);
  return (
    <li className={`py-2.5 transition-opacity duration-[var(--duration-fast)] ${on ? "" : "opacity-55"}`}>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <Checkbox label={`Include ${x.r.companies.name}`} checked={on} onChange={onToggle} />
        <CompanyLogo name={x.r.companies.name} size={24} />
        <span className="min-w-0 flex-1 basis-32">
          <span className="block font-medium wrap-anywhere">{x.r.companies.name}</span>
          <span className="block text-[12px] text-muted">{x.r.status === "paused" ? "Paused" : fmtDay(x.day, { year: true })}</span>
          {x.soon ? <span className="block text-[12px] text-warning">Yearly increase of {percent(x.soon.bp)} on {fmtDay(x.soon.on, { year: true })}</span> : null}
        </span>
        <span className={`flex items-center gap-1.5 tabular-nums max-sm:ml-16 max-sm:w-full ${x.now.length > 1 && on ? "max-sm:hidden" : ""}`}>
          {on && x.items.length ? (
            <>
              <span className="text-muted">{sumWords(x.now, money)}</span>
              <ArrowRight size={13} className="text-faint" />
            </>
          ) : null}
          <span className="font-medium">{sumWords(on ? x.then : x.now, money)}</span>
        </span>
      </div>
      {on ? (
        <ul className="mt-1 ml-16 space-y-1.5">
          {x.parts.flatMap((p) =>
            p.lines.map((l, i) => {
              // A variable price changes with a renewal.
              if (l.rate) return null;
              const key = lineKey(p.quote_id, l.id);
              const next = p.next[i]!.price;
              return (
                <li key={key} className="grid grid-cols-[minmax(0,1fr)_auto_112px] items-center gap-x-3 text-muted max-sm:grid-cols-[minmax(0,1fr)_112px]">
                  <span className="min-w-0 wrap-anywhere">
                    {l.name}
                    {l.qty > 1 ? ` × ${l.qty}` : ""}
                    <span className="block text-[12px] tabular-nums sm:hidden">{money(l.price)}{SHORT[l.every]}</span>
                  </span>
                  <span className="tabular-nums max-sm:hidden">{money(l.price)}{SHORT[l.every]}</span>
                  <span className={`[&_input]:text-right ${next > l.price ? "text-ink" : next < l.price ? "text-danger" : ""}`}>
                    <MoneyInput label={`New price of ${l.name}, ${x.r.companies.name}`} value={next} currency={x.r.currency} onChange={(v) => setOwn((was) => { const n = { ...was }; if (v === newPrice(l, key, raise, {})) delete n[key]; else n[key] = v; return n; })} />
                  </span>
                </li>
              );
            }),
          )}
          {x.lower ? <li className="flex items-center gap-1.5 pt-1 text-danger"><CircleAlert size={13} /> New price below the current one</li> : null}
        </ul>
      ) : null}
    </li>
  );
}
