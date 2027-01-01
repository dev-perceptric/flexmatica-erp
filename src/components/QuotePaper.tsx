"use client";

import { CalendarCheck, CalendarClock, Hourglass, Package, Receipt, Repeat, Trending, CalendarDays, CalendarSync } from "./Icons";
import { PackCards } from "./PackCards";
import { PlanList } from "./PlanList";
import { Badge, Checkbox } from "./ui";
import { formatMoney } from "@/lib/books/money";
import { fmtDay } from "@/lib/format";
import type { Plan } from "@/lib/plans";
import { percent } from "@/lib/raises";
import { exampleOf, rateWords } from "@/lib/rates";
import { BOX, box, counts, offerOf, packOf, priceWords, rateProblem, roomOf, startWords, stayWords, taxesOf, type Every, type Line, type Pack, type Rate, type Starts, EVERIES } from "@/lib/quotes";

export type Paper = {
  agency: string;
  logo: string | null;
  client: string;
  number: number;
  title: string;
  intro: string;
  lines: Line[];
  packages: Pack[];
  /** How the one-time work is paid. Empty when that is at once. */
  plan?: Plan;
  tax_bp: number;
  starts: Starts;
  min_months: number;
  /** Hundredths of a percent, or 0. */
  yearly_bp?: number;
  /** A renewal: when it takes the place of what they pay for now. */
  renews?: { on: string | null } | null;
  expires_on: string;
  currency: string;
};

/** The quote as the client reads it. The editor's preview, the client's page and a signed quote all draw this. */
export function QuotePaper({ q, onPick, onPack, signed = false, children }: { q: Paper; onPick?: (id: string, on: boolean) => void; onPack?: (id: string) => void; signed?: boolean; children?: React.ReactNode }) {
  // Once it's signed, extras they left out aren't part of it.
  const pack = packOf(q.lines, q.packages);
  const offer = q.packages.length ? offerOf(q.lines, pack?.id) : q.lines;
  const lines = signed ? offer.filter(counts) : offer;
  const repeats = lines.some((l) => l.every !== "once");
  const once = box(lines, "once", q.tax_bp).total;
  return (
    <article className="brand-edge overflow-hidden rounded-2xl bg-panel shadow-card">
      <header className="flex items-start justify-between gap-4 px-5 pt-5 sm:px-8 sm:pt-8">
        <AgencyMark name={q.agency} logo={q.logo} />
        <span className="shrink-0 pt-1 text-muted tabular-nums">Quote {q.number}</span>
      </header>
      <div className="px-5 pt-6 pb-2 sm:px-8 sm:pt-8">
        <p className="wrap-anywhere text-muted">Prepared for {q.client}</p>
        <h1 className="mt-1 text-[24px] leading-[1.2] font-semibold wrap-anywhere">{q.title.trim() || <span className="text-faint">Quote title</span>}</h1>
        {q.intro.trim() ? <p className="mt-3 text-[14px] leading-relaxed whitespace-pre-wrap wrap-anywhere text-body">{q.intro.trim()}</p> : null}
      </div>
      <div className="space-y-8 px-5 pt-5 pb-6 sm:px-8 sm:pb-8">
        {q.packages.length && !signed ? <PackCards packages={q.packages} lines={q.lines} currency={q.currency} taxBp={q.tax_bp} value={pack?.id} onPick={onPack} /> : null}
        {EVERIES.map((every) => <Lines key={every} every={every} lines={lines} q={q} onPick={onPick} signed={signed} />)}
        {q.plan?.length && once ? <PlanList plan={q.plan} total={once} currency={q.currency} start="At signing" /> : null}
        {repeats || !signed || pack ? (
          <dl className="space-y-2">
            {pack ? <Fact icon={<Package />} label="Package">{pack.name}</Fact> : null}
            {repeats ? <Fact icon={<CalendarCheck />} label={q.renews ? "Replaces current services" : "Billing start"}>{q.renews ? (q.renews.on ? `From ${fmtDay(q.renews.on, { year: true })}` : "With the next payment") : startWords(q.starts)}</Fact> : null}
            {repeats ? <Fact icon={<Hourglass />} label="Minimum term">{stayWords(q.min_months)}</Fact> : null}
            {repeats && q.yearly_bp ? <Fact icon={<Trending />} label="Yearly increase">{percent(q.yearly_bp)}</Fact> : null}
            {signed ? null : <Fact icon={<CalendarClock />} label="Expiry date">{fmtDay(q.expires_on, { year: true })}</Fact>}
          </dl>
        ) : null}
        {children}
      </div>
    </article>
  );
}

/** Months come back often, quarters and years are days on a calendar, and one-time work is a bill. */
export const EVERY_ICON: Record<Every, React.ReactNode> = { month: <Repeat size={16} />, quarter: <CalendarDays size={16} />, year: <CalendarSync size={16} />, once: <Receipt size={16} /> };

/** One line of terms: an icon and its name, and the value on the right. */
export const Fact = ({ icon, label, children }: { icon: React.ReactNode; label: string; children: React.ReactNode }) => (
  <div className="flex items-start gap-x-2">
    <dt className="flex shrink-0 items-center gap-2 text-muted [&_svg]:size-4 [&_svg]:text-faint">
      {icon} {label}
    </dt>
    <dd className="min-w-0 flex-1 text-right text-balance wrap-break-word">{children}</dd>
  </div>
);

/** `dark` puts the logo on white, so one drawn for a light page can be seen on a dark one. */
export function AgencyMark({ name, logo, dark = false }: { name: string; logo: string | null; dark?: boolean }) {
  return (
    <span className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-2">
      {/* A small data: picture from the agency's settings, so there is nothing for next/image to do. */}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      {logo ? <img src={logo} alt="" className={`h-9 max-w-40 object-contain ${dark ? "rounded-md bg-white p-1.5" : "object-left"}`} /> : null}
      <span className={logo ? "brand-name min-w-0 text-[15px] font-semibold wrap-anywhere" : "brand-head min-w-0 text-[15px] font-semibold wrap-anywhere"}>{name}</span>
    </span>
  );
}

/** The services billed one way and what they come to. An invoice has one list only, with its own two `words`. */
export function Lines({ every, lines, q, onPick, signed, words = BOX[every] }: { every: Every; lines: Line[]; q: Pick<Paper, "currency" | "tax_bp">; onPick?: (id: string, on: boolean) => void; signed: boolean; words?: { title: string; total: string } }) {
  // What's always in comes first, then what the client can add.
  const mine = lines.filter((l) => l.every === every).sort((a, b) => Number(a.optional) - Number(b.optional));
  if (!mine.length) return null;
  const money = (n: number) => formatMoney(n, q.currency);
  const sum = box(lines, every, q.tax_bp);
  const room = every === "month" ? roomOf(lines, q.tax_bp) : 0;
  return (
    <section aria-label={words.title}>
      <h2 className="brand-icon flex items-center gap-2 border-b border-line pb-2.5 text-[13px] font-medium text-muted [&_svg]:size-4">
        {EVERY_ICON[every]} {words.title}
      </h2>
      <ul>
        {mine.map((l) => {
          const body = (
            <>
              <span className="min-w-0 flex-1">
                <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
                  <span className="min-w-0 text-[14px] font-medium wrap-anywhere">{l.name.trim() || <span className="text-faint">Service</span>}</span>
                  {l.optional && !signed && !(onPick && l.picked) ? <Badge>Optional</Badge> : null}
                </span>
                {l.qty > 1 ? <span className="mt-0.5 block text-muted tabular-nums">{l.price ? `${l.qty} × ${money(l.price)}` : `Quantity: ${l.qty}`}</span> : null}
                {l.rate ? <RateLines line={{ price: l.price, rate: l.rate }} currency={q.currency} /> : null}
                {l.description.trim() ? <span className="mt-1 block leading-relaxed whitespace-pre-wrap wrap-anywhere text-muted">{l.description.trim()}</span> : null}
              </span>
              <span className={`shrink-0 text-[14px] tabular-nums ${l.optional && !l.picked ? "text-muted" : "font-medium"}`}>{l.optional && !l.picked && (l.price || l.rate) ? "+" : ""}{l.rate ? "From " : ""}{priceWords(l, money)}</span>
            </>
          );
          const row = "flex flex-wrap items-start gap-x-3 gap-y-1 border-b border-line-light py-3";
          return (
            <li key={l.id}>
              {l.optional && onPick ? (
                <label className={`${row} cursor-pointer`}>
                  <Checkbox className="mt-1" label={`Add ${l.name}`} checked={l.picked} onChange={(on) => onPick(l.id, on)} />
                  {body}
                </label>
              ) : (
                <div className={row}>{body}</div>
              )}
            </li>
          );
        })}
      </ul>
      <div className="space-y-1 pt-3 tabular-nums">
        {sum.tax ? (
          <>
            <Sum label="Subtotal" value={money(sum.subtotal)} />
            {taxesOf(lines, every, q.tax_bp).map((t) => <Sum key={t.bp} label={`Tax ${t.bp / 100}%`} value={money(t.tax)} />)}
          </>
        ) : null}
        <Sum strong label={room ? "Monthly minimum" : words.total} value={money(sum.total)} />
        {room ? <Sum label="Monthly maximum" value={money(sum.total + room)} /> : null}
      </div>
    </section>
  );
}

/** A variable price: its rule and limits, and what a month with a number in between comes to. */
export function RateLines({ line, currency }: { line: Pick<Line, "price"> & { rate: Rate }; currency: string }) {
  // Still being written.
  if (rateProblem({ name: "", ...line })) return <span className="mt-0.5 block text-faint">Variable price</span>;
  const example = exampleOf(line, currency);
  return (
    <>
      <span className="mt-0.5 block leading-relaxed wrap-anywhere text-body tabular-nums">{rateWords(line, currency)}</span>
      {example ? <span className="block text-[12px] leading-relaxed wrap-anywhere text-muted tabular-nums">Example: {example}</span> : null}
    </>
  );
}

const Sum = ({ label, value, strong = false }: { label: string; value: string; strong?: boolean }) => (
  <p className={`flex flex-wrap justify-between gap-x-4 ${strong ? "text-[15px] font-semibold" : "text-muted"}`}>
    <span>{label}</span>
    <span className="ml-auto">{value}</span>
  </p>
);

/** Saves the quote behind a link as a PDF. */
export const downloadPdf = (token: string, pick = "") => saveFile(`/q/${token}/pdf${pick ? `?pick=${encodeURIComponent(pick)}` : ""}`);

/** Downloads a file of ours without leaving the page. */
export function saveFile(path: string) {
  const a = document.createElement("a");
  a.href = path;
  a.download = "";
  a.click();
}
