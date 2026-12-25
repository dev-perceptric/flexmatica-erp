"use client";

import { Badge, Checkbox } from "./ui";
import { formatMoney } from "@/lib/books/money";
import { fmtDay } from "@/lib/format";
import { box, startWords, stayWords, type Every, type Line, type Starts } from "@/lib/quotes";

export type Paper = {
  agency: string;
  logo: string | null;
  client: string;
  number: number;
  title: string;
  intro: string;
  lines: Line[];
  tax_bp: number;
  starts: Starts;
  min_months: number;
  expires_on: string;
  currency: string;
};

/** The quote as the client reads it. The editor's preview, the client's page and a signed quote all draw this. */
export function QuotePaper({ q, onPick, signed = false }: { q: Paper; onPick?: (id: string, on: boolean) => void; signed?: boolean }) {
  // Once it's signed, extras they left out aren't part of it.
  const lines = signed ? q.lines.filter((l) => !l.optional || l.picked) : q.lines;
  const monthly = lines.some((l) => l.every === "month");
  return (
    <article className="overflow-hidden rounded-2xl bg-panel shadow-card">
      <header className="flex items-start justify-between gap-4 px-5 pt-5 sm:px-8 sm:pt-8">
        <AgencyMark name={q.agency} logo={q.logo} />
        <span className="shrink-0 pt-1 text-muted tabular-nums">Quote {q.number}</span>
      </header>
      <div className="px-5 pt-6 pb-2 sm:px-8 sm:pt-8">
        <p className="wrap-anywhere text-muted">For {q.client}</p>
        <h1 className="mt-1 text-[24px] leading-[1.2] font-semibold wrap-anywhere">{q.title.trim() || <span className="text-faint">Title</span>}</h1>
        {q.intro.trim() ? <p className="mt-3 text-[14px] leading-relaxed whitespace-pre-wrap wrap-anywhere text-body">{q.intro.trim()}</p> : null}
      </div>
      <div className="space-y-4 px-5 py-4 sm:px-8">
        <LineBox title="Billed every month" every="month" lines={lines} q={q} onPick={onPick} signed={signed} />
        <LineBox title="Billed once" every="once" lines={lines} q={q} onPick={onPick} signed={signed} />
        {lines.length ? null : <p className="rounded-lg bg-canvas px-4 py-6 text-center text-faint">Services show here</p>}
      </div>
      <dl className="grid gap-x-6 gap-y-3 border-t border-line bg-canvas px-5 py-4 sm:grid-cols-3 sm:px-8">
        {monthly ? <Fact label="First monthly charge">{startWords(q.starts)}</Fact> : null}
        {monthly ? <Fact label="Shortest stay">{stayWords(q.min_months)}</Fact> : null}
        {signed ? null : <Fact label="Good until">{fmtDay(q.expires_on, { year: true })}</Fact>}
      </dl>
    </article>
  );
}

const Fact = ({ label, children }: { label: string; children: React.ReactNode }) => (
  <div className="min-w-0">
    <dt className="text-[12px] text-muted">{label}</dt>
    <dd className="mt-0.5 font-medium wrap-break-word">{children}</dd>
  </div>
);

export function AgencyMark({ name, logo }: { name: string; logo: string | null }) {
  return (
    <span className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-2">
      {/* A small data: picture from the agency's settings, so there is nothing for next/image to do. */}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      {logo ? <img src={logo} alt="" className="h-9 max-w-40 object-contain object-left" /> : null}
      <span className="min-w-0 text-[15px] font-semibold wrap-anywhere">{name}</span>
    </span>
  );
}

function LineBox({ title, every, lines, q, onPick, signed }: { title: string; every: Every; lines: Line[]; q: Paper; onPick?: (id: string, on: boolean) => void; signed: boolean }) {
  // What's always in comes first, then what the client can add.
  const mine = lines.filter((l) => l.every === every).sort((a, b) => Number(a.optional) - Number(b.optional));
  if (!mine.length) return null;
  const money = (n: number) => formatMoney(n, q.currency);
  const sum = box(lines, every, q.tax_bp);
  return (
    <section aria-label={title} className="overflow-hidden rounded-lg shadow-card">
      <h2 className="border-b border-line bg-canvas px-4 py-2.5 text-[13px] font-medium">{title}</h2>
      <ul>
        {mine.map((l) => {
          const words = (
            <>
              <span className="min-w-0 flex-1">
                <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
                  <span className="min-w-0 text-[14px] font-medium wrap-anywhere">{l.name.trim() || <span className="text-faint">Service</span>}</span>
                  {l.optional && !signed && !(onPick && l.picked) ? <Badge>Optional</Badge> : null}
                </span>
                {l.qty > 1 ? <span className="mt-0.5 block text-muted tabular-nums">{l.qty} × {money(l.price)}</span> : null}
                {l.description.trim() ? <span className="mt-1 block leading-relaxed whitespace-pre-wrap wrap-anywhere text-muted">{l.description.trim()}</span> : null}
              </span>
              <span className={`shrink-0 text-[14px] tabular-nums ${l.optional && !l.picked ? "text-muted" : "font-medium"}`}>{l.optional && !l.picked ? "+" : ""}{money(l.qty * l.price)}</span>
            </>
          );
          const row = "flex flex-wrap items-start gap-x-3 gap-y-1 border-b border-line-light px-4 py-3";
          return (
            <li key={l.id}>
              {l.optional && onPick ? (
                <label className={`${row} cursor-pointer transition-colors duration-[var(--duration-fast)] [@media(hover:hover)]:hover:bg-hover`}>
                  <Checkbox className="mt-1" label={`Add ${l.name}`} checked={l.picked} onChange={(on) => onPick(l.id, on)} />
                  {words}
                </label>
              ) : (
                <div className={row}>{words}</div>
              )}
            </li>
          );
        })}
      </ul>
      <div className="space-y-1 px-4 py-3 tabular-nums">
        {sum.tax ? (
          <>
            <Sum label="Subtotal" value={money(sum.subtotal)} />
            <Sum label={`Tax ${q.tax_bp / 100}%`} value={money(sum.tax)} />
          </>
        ) : null}
        <Sum strong label={every === "month" ? "Every month" : "Once"} value={money(sum.total)} />
      </div>
    </section>
  );
}

const Sum = ({ label, value, strong = false }: { label: string; value: string; strong?: boolean }) => (
  <p className={`flex flex-wrap justify-between gap-x-4 ${strong ? "text-[15px] font-semibold" : "text-muted"}`}>
    <span>{label}</span>
    <span className="ml-auto">{value}</span>
  </p>
);

/** Saves the quote behind a link as a PDF, without leaving the page. */
export function downloadPdf(token: string) {
  const a = document.createElement("a");
  a.href = `/q/${token}/pdf`;
  a.download = "";
  a.click();
}
