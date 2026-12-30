"use client";

import { Bars, CHART, Columns, type Series } from "../Chart";
import { Badge, Empty } from "../ui";
import { fmtDay, fmtNum } from "@/lib/format";
import { KINDS } from "@/lib/projects";
import { timeText } from "@/lib/time";
import { amount, type Listed, type Shown } from "@/lib/work";

// What a widget of a dashboard shows: on the page, behind a link and on paper.

const COLORS = [CHART.blue, CHART.teal, CHART.orange, CHART.amber, CHART.red, CHART.rest];
export const seriesOf = (names: string[]): Series[] => names.map((name, i) => ({ name, color: name === "The rest" ? CHART.rest : COLORS[i]! }));

/** The grid's columns follow the room it has, so paper and phones fit too. */
export const GRID = "grid grid-cols-1 gap-3 @xl:grid-cols-2 @4xl:grid-cols-4";
export const WIDTH = { 1: "", 2: "@xl:col-span-2", 3: "@xl:col-span-2 @4xl:col-span-3", 4: "@xl:col-span-2 @4xl:col-span-4" };

const Rest = ({ n, what = "more" }: { n: number; what?: string }) => (n ? <p className="mt-2 text-[12px] text-muted">{fmtNum(n)} {what}</p> : null);
const Nothing = ({ children }: { children: string }) => <p className="py-6 text-center text-[13px] text-muted">{children}</p>;

export function WidgetView({ w, onTask }: { w: Shown; onTask?: (id: string) => void }) {
  return <><Inside w={w} onTask={onTask} />{w.lost ? <p className="mt-2 text-[12px] text-warning">Something this filters on is deleted, or not open to you.</p> : null}</>;
}
function Inside({ w, onTask }: { w: Shown; onTask?: (id: string) => void }) {
  switch (w.kind) {
    case "number": return <><p className="text-[28px] leading-tight font-semibold tabular-nums wrap-anywhere">{w.value}</p><p className="mt-1 text-[12px] text-muted">{w.sub}</p></>;
    case "over": {
      if (w.empty) return <Empty compact figure="plot" title="Nothing in this period" />;
      // Time is stored in minutes, and an axis in hours has round numbers.
      const hours = w.measure === "logged";
      // Tasks are counted whole, so no mark in between.
      const whole = w.columns.every((c) => c.values.every(Number.isInteger));
      const text = (n: number) => (hours ? timeText(n * 60) : amount(w.measure, n));
      return <Columns label={w.title} beside={w.flow} series={seriesOf(w.series)} format={text} axis={(n) => (hours ? `${fmtNum(n, 1)} h` : whole && !Number.isInteger(n) ? "" : fmtNum(n, 1))} columns={hours ? w.columns.map((c) => ({ ...c, values: c.values.map((v) => v / 60) })) : w.columns} />;
    }
    case "ranking": return w.rows.length ? <div className="@container"><Bars label={w.title} bars={w.rows.map((r, i) => ({ key: String(i), label: r.label, value: r.value, text: r.text }))} /><Rest n={w.rest} /></div> : <Nothing>Nothing to rank yet</Nothing>;
    case "progress": return w.rows.length ? (
      <>
        <ul className="space-y-3">
          {w.rows.map((r, i) => (
            <li key={i} className="text-[13px]">
              <span className="flex justify-between gap-3"><span className="min-w-0 truncate" title={r.label}>{r.label}</span><span className="text-muted tabular-nums">{fmtNum(r.done)} of {fmtNum(r.all)}</span></span>
              <span aria-hidden className="mt-1 block h-1.5 overflow-hidden rounded-full bg-hover"><span className={`block h-full rounded-full ${CHART.blue}`} style={{ width: `${(r.done / r.all) * 100}%` }} /></span>
            </li>
          ))}
        </ul>
        <Rest n={w.rest} />
      </>
    ) : <Nothing>No tasks yet</Nothing>;
    case "table": return w.rows.length ? (
      <>
        <div className="-mx-1 overflow-x-auto">
          <table className="w-full text-[13px]">
            <thead><tr className="text-[12px] text-muted"><th className="px-1 py-1 text-left font-medium">{w.by}</th>{w.heads.map((h) => <th key={h} className="px-2 py-1 text-right font-medium">{h}</th>)}</tr></thead>
            <tbody>{w.rows.map((r, i) => <tr key={i} className="border-t border-line-light"><th scope="row" className="px-1 py-1.5 text-left font-normal wrap-anywhere">{r.label}</th>{r.cells.map((c, k) => <td key={k} className="px-2 py-1.5 text-right whitespace-nowrap tabular-nums">{c}</td>)}</tr>)}</tbody>
          </table>
        </div>
        <Rest n={w.rest} />
      </>
    ) : <Nothing>Nothing to count yet</Nothing>;
    case "tasks": return w.rows.length ? <><ul>{w.rows.map((t) => <Task key={t.id} t={t} onOpen={onTask} />)}</ul><Rest n={w.rest} what="more tasks" /></> : <Nothing>No tasks here</Nothing>;
    case "text": return <p className="text-[14px] leading-relaxed whitespace-pre-wrap wrap-anywhere">{w.text}</p>;
  }
}

function Task({ t, onOpen }: { t: Listed; onOpen?: (id: string) => void }) {
  return (
    <li className="flex flex-wrap items-center gap-x-3 gap-y-0.5 border-b border-line-light py-1.5 text-[13px] last:border-0">
      <span className="min-w-0 flex-1 basis-40">
        {onOpen ? <button type="button" onClick={() => onOpen(t.id)} className="text-left wrap-anywhere hover:underline">{t.title}</button> : <span className="wrap-anywhere">{t.title}</span>}
        <span className="block text-[12px] text-muted wrap-anywhere">{[t.project, t.who].filter(Boolean).join(", ")}</span>
      </span>
      <Badge tone={KINDS.find((k) => k.value === t.kind)?.tone ?? "gray"}>{t.state}</Badge>
      {t.done || t.due ? <span className={`text-[12px] whitespace-nowrap ${t.late ? "text-danger" : "text-muted"}`}>{t.done ? `Done ${fmtDay(t.done)}` : `Due ${fmtDay(t.due)}`}</span> : null}
    </li>
  );
}

/** A dashboard as it's read: behind a link and on paper. */
export function Board({ widgets }: { widgets: Shown[] }) {
  return (
    <div className="@container">
      <div className={GRID}>
        {widgets.map((w) => (
          <section key={w.id} aria-label={w.title || "Text"} className={`min-w-0 rounded-lg bg-panel p-4 shadow-card ${WIDTH[w.wide]}`}>
            {w.title ? <h2 className="mb-3 text-[13px] font-medium wrap-anywhere">{w.title}</h2> : null}
            <WidgetView w={w} />
          </section>
        ))}
      </div>
    </div>
  );
}
