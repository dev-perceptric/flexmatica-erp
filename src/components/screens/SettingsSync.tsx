"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { DateMenu } from "../CellPicker";
import { Activity, Bank, Banknote, Calendar, Check, CircleAlert, CircleDashed, Coins, CreditCard, List, Package, Pause, Pencil, Percent, Play, Refresh, X } from "../Icons";
import { Select } from "../Select";
import { Badge, Button, ErrorNote, Loading, Notice, Property, quiet, Section, Stat, StatStrip, timeAgo, useApp, useLoad } from "../ui";
import { notify } from "../Undo";
import { formatMoney } from "@/lib/books/money";
import { NAMES, type Provider } from "@/lib/composio";
import { fmtDay } from "@/lib/format";
import { todayIn } from "@/lib/quotes";
import type { Options } from "@/lib/ledger";
import { rateWords, suggest, type Picks } from "@/lib/syncWords";

type Named = { id: string; name: string };
export type Books = { provider: Provider; company_id: string | null; company_name: string; currency: string; start_on: string; active: boolean; income: Named; taxes: Record<string, Named>; clearing: Named; fees: Named; bank: Named; manual: Named; leased_until: string | null; checked_at: string | null; off_by: number | null };
export type Ask = (step: string, more?: object) => Promise<{ error?: string; rates?: number[] } & Partial<Options>>;
const NEW = "new";
/** How long a run may take before its lease ends by itself. */
const LOOK_AGAIN = 2500;

/** Invoices and payments on their way to the agency's books: set up once, then watched. */
export function SyncSection({ on, ask }: { on: { provider: Provider; company_id: string | null; company_name: string | null; live: boolean }; ask: Ask }) {
  const { sb, ws } = useApp();
  const router = useRouter();
  const owner = ws.role === "owner";
  const [edit, setEdit] = useState(false);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const rec = useLoad(async () => {
    const count = (states: string[]) => sb.from("book_items").select("id", { count: "exact", head: true }).eq("workspace_id", ws.id).in("state", states);
    const [b, sent, waiting, failed] = await Promise.all([sb.from("books").select("provider, company_id, company_name, currency, start_on, active, income, taxes, clearing, fees, bank, manual, leased_until, checked_at, off_by").eq("workspace_id", ws.id).maybeSingle(), count(["sent"]), count(["waiting"]), count(["failed", "needs"])]);
    if (b.error) throw new Error(b.error.message);
    return { books: b.data as Books | null, sent: sent.count ?? 0, waiting: waiting.count ?? 0, failed: failed.count ?? 0, at: Date.now() };
  }, `${ws.id}:books:${on.company_name}`);
  const b = rec.data?.books;
  const running = !!b?.leased_until && Date.parse(b.leased_until) > (rec.data?.at ?? 0);
  const { reload } = rec;
  // The numbers follow a run while it lasts.
  useEffect(() => {
    if (!running) return;
    const t = setTimeout(reload, LOOK_AGAIN);
    return () => clearTimeout(t);
  }, [running, rec.data, reload]);

  async function run(step: string, more: object, said: string) {
    if (busy) return;
    setBusy(step);
    setError("");
    const r = await ask(step, more);
    setBusy("");
    if (r.error) return setError(r.error);
    notify(said);
    // The run has just begun.
    setTimeout(reload, 400);
  }
  const app = NAMES[on.provider];
  if (!rec.data) return <Section icon={<Refresh />} label="Sync">{rec.error ? <ErrorNote message={rec.error} /> : <Loading />}</Section>;
  const mine = !!b && b.provider === on.provider && (b.company_id || on.company_id ? b.company_id === on.company_id : b.company_name === on.company_name);
  const list = (view?: string) => router.push(`/settings/accounting/entries${view ? `?view=${view}` : ""}`);

  if (!mine || edit)
    return (
      <Section icon={<Refresh />} label={mine ? "Accounts" : "Sync"}>
        {b && !mine ? <div className="mt-2"><Notice message={`The current sync belongs to ${b.company_name}. A new one starts for ${on.company_name}.`} /></div> : null}
        {!owner ? (
          <p className="mt-2 text-muted">Not set up yet</p>
        ) : on.live ? (
          <Setup books={mine ? b : null} provider={on.provider} ask={ask} onClose={mine ? () => setEdit(false) : undefined} onSaved={() => { setEdit(false); setTimeout(reload, 400); }} />
        ) : null}
      </Section>
    );

  const taxes = Object.entries(b.taxes).filter(([bp]) => bp !== "0" || on.provider === "quickbooks");
  return (
    <>
      <Section
        icon={<Refresh />}
        label="Sync"
        actions={
          on.live ? (
            <>
              {owner ? (
                <Button variant="ghost" busy={busy === "switch"} disabled={!!busy} onClick={() => void run("switch", { active: !b.active }, b.active ? "Sync paused" : "Sync resumed")}>
                  {b.active ? <><Pause size={14} /> Pause</> : <><Play size={14} /> Resume</>}
                </Button>
              ) : null}
              {b.active ? (
                <Button variant="ghost" busy={busy === "send" || running} disabled={!!busy || running} onClick={() => void run("send", {}, "Sync started")}>
                  <Refresh size={14} /> {running ? "Syncing" : "Sync now"}
                </Button>
              ) : null}
            </>
          ) : null
        }
      >
        <StatStrip cols={3} className="mt-3 !grid-cols-3">
          <Stat label="Synced" value={rec.data.sent} onClick={() => list("synced")} />
          <Stat label="Pending" value={rec.data.waiting} onClick={() => list("pending")} />
          <Stat label="To review" value={rec.data.failed} tone={rec.data.failed ? "red" : undefined} onClick={() => list("review")} />
        </StatStrip>
        <div className="mt-3 space-y-0.5">
          <Property icon={<CircleDashed />} label="Status">
            <span className="px-2"><Badge tone={!on.live ? "amber" : b.active ? "green" : "gray"}>{!on.live ? "Stopped" : b.active ? "Active" : "Paused"}</Badge></span>
          </Property>
          <Property icon={<Calendar />} label="Start date">
            <span className="px-2 py-1.5">{fmtDay(b.start_on, { year: true })}</span>
          </Property>
          <Property icon={<Activity />} label="Balance check">
            <span className="flex flex-wrap items-center gap-2 px-2 py-1.5">
              {b.checked_at === null || b.off_by === null ? (
                <span className="text-faint">Pending</span>
              ) : (
                <>
                  <Badge tone={b.off_by ? "red" : "green"}>{b.off_by ? `Difference of ${formatMoney(Math.abs(b.off_by), b.currency)}` : "Matches Stripe"}</Badge>
                  <span className="text-muted">{timeAgo(b.checked_at)}</span>
                </>
              )}
            </span>
          </Property>
        </div>
        {b.off_by ? (
          <p className="mt-1 flex items-start gap-2 px-2 text-muted">
            <CircleAlert size={14} className="mt-0.5 shrink-0" /> {`${b.clearing.name} in ${app} holds ${formatMoney(Math.abs(b.off_by), b.currency)} ${b.off_by > 0 ? "more" : "less"} than the synced entries`}
          </p>
        ) : null}
        <div className="mt-3">
          <Button variant="ghost" onClick={() => list()}>
            <List size={14} /> View all entries
          </Button>
        </div>
        {error ? <div className="mt-2"><ErrorNote message={error} /></div> : null}
      </Section>
      <Section
        icon={<Bank />}
        label="Accounts"
        actions={owner && on.live ? <Button variant="ghost" onClick={() => setEdit(true)}><Pencil size={14} /> Edit</Button> : null}
      >
        <div className="mt-1 space-y-0.5">
          {[
            [<Package key="i" />, "Services", b.income.name],
            ...taxes.map(([bp, t]) => [<Percent key="i" />, bp === "0" ? "No tax" : `Tax ${rateWords(Number(bp))}`, t.name] as const),
            [<CreditCard key="i" />, "Stripe balance", b.clearing.name],
            [<Coins key="i" />, "Stripe fees", b.fees.name],
            [<Bank key="i" />, "Payouts", b.bank.name],
            [<Banknote key="i" />, "Manual payments", b.manual.name],
          ].map(([icon, label, name]) => (
            <Property key={label as string} icon={icon} label={label as string}>
              <span className="px-2 py-1.5 wrap-anywhere">{name}</span>
            </Property>
          ))}
        </div>
      </Section>
    </>
  );
}

/** Which account each kind of money goes to. The lists come from the agency's own books. */
function Setup({ books: b, provider, ask, onSaved, onClose }: { books: Books | null; provider: Provider; ask: Ask; onSaved: () => void; onClose?: () => void }) {
  const { ws } = useApp();
  // Read once, when it opens.
  const list = useLoad(async () => {
    const r = await ask("options");
    if (r.error || !r.banks) throw new Error(r.error ?? "Accounts unavailable. Please try again.");
    return r as Options & { rates: number[] };
  }, `${ws.id}:book-options`);
  const o = list.data;
  const [picks, setP] = useState<Picks | null>(null);
  const [start, setStart] = useState(() => b?.start_on ?? todayIn(ws.timezone));
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [tried, setTried] = useState(false);
  const at = useRef<HTMLButtonElement>(null);
  if (!o)
    return list.error ? (
      <div className="mt-2 space-y-2">
        <ErrorNote message={list.error} />
        <Button variant="ghost" onClick={list.reload}><Refresh size={14} /> Try again</Button>
      </div>
    ) : (
      <Loading />
    );
  const first = suggest(o, o.rates);
  const p: Picks = picks ?? (b ? { income: b.income.id, fees: b.fees.id, bank: b.bank.id, manual: b.manual.id, clearing: b.clearing.id, taxes: { ...first.taxes, ...Object.fromEntries(Object.entries(b.taxes).map(([k, v]) => [k, v.id])) } } : first);
  const wrong = o.currency !== ws.currency;
  const clash = p.clearing !== NEW && (p.clearing === p.bank || p.clearing === p.manual);
  const missing = [p.income, p.fees, p.bank, p.manual, p.clearing].some((x) => !x);
  async function save() {
    if (busy) return;
    setTried(true);
    if (missing || clash) return;
    setBusy(true);
    setError("");
    const r = await ask("save", { ...p, start_on: start });
    setBusy(false);
    if (r.error) return setError(r.error);
    notify(b ? "Accounts saved" : "Sync started");
    onSaved();
  }
  const row = (icon: React.ReactNode, label: string, value: string, options: Named[], set: (v: string) => void, why?: string) => (
    <Property key={label} icon={icon} label={label} error={tried && !value ? "Selection required" : why}>
      <Select className={quiet} ariaLabel={label} value={value} onChange={set} options={options.map((x) => ({ value: x.id, label: x.name }))} />
    </Property>
  );
  const banks = o.banks;
  const all = b && b.clearing.id && !banks.some((x) => x.id === b.clearing.id) ? [...banks, b.clearing] : banks;
  return (
    <>
      <div className="mt-1 space-y-0.5">
        <Property icon={<Calendar />} label="Start date">
          {b ? (
            <span className="px-2 py-1.5">{fmtDay(b.start_on, { year: true })}</span>
          ) : (
            <button ref={at} type="button" aria-label="Start date" aria-haspopup="dialog" aria-expanded={open} onClick={() => setOpen(true)} className={quiet}>
              {fmtDay(start, { year: true })}
            </button>
          )}
          {open ? <DateMenu anchor={at} label="Start date" value={start} onPick={(d) => { if (d) setStart(d.slice(0, 10)); setOpen(false); }} onClose={() => setOpen(false)} onTab={() => setOpen(false)} /> : null}
        </Property>
        {row(<Package />, "Services", p.income, o.income, (income) => setP({ ...p, income }))}
        {o.rates.map((bp) => (
          <Property key={bp} icon={<Percent />} label={bp ? `Tax ${rateWords(bp)}` : "No tax"}>
            <Select className={quiet} ariaLabel={bp ? `Tax ${rateWords(bp)}` : "No tax"} value={p.taxes[bp] ?? ""} onChange={(id) => setP({ ...p, taxes: { ...p.taxes, [bp]: id } })} options={o.taxes.map((x) => ({ value: x.id, label: x.name }))} />
          </Property>
        ))}
        {row(<CreditCard />, "Stripe balance", p.clearing, [...all, ...(all.some((x) => x.name === "Stripe") ? [] : [{ id: NEW, name: "New account: Stripe" }])], (clearing) => setP({ ...p, clearing }), clash ? "Must differ from the bank account" : undefined)}
        {row(<Coins />, "Stripe fees", p.fees, o.fees, (fees) => setP({ ...p, fees }))}
        {row(<Bank />, "Payouts", p.bank, banks, (bank) => setP({ ...p, bank, manual: p.manual === p.bank ? bank : p.manual }))}
        {row(<Banknote />, "Manual payments", p.manual, banks, (manual) => setP({ ...p, manual }))}
      </div>
      {wrong || error ? <div className="mt-2"><ErrorNote message={wrong ? `${NAMES[provider]} is in ${o.currency}, and this agency bills in ${ws.currency}` : error} /></div> : null}
      <div className="flex justify-end gap-2 pt-3">
        {onClose ? <Button variant="ghost" disabled={busy} onClick={onClose}><X size={14} /> Cancel</Button> : null}
        <Button busy={busy} disabled={wrong} onClick={() => void save()}>
          {b ? <><Check size={14} /> Save changes</> : <><Play size={14} /> Start sync</>}
        </Button>
      </div>
    </>
  );
}
