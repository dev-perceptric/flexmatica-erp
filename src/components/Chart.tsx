"use client";

import { useId, useState } from "react";
import { ticks } from "@/lib/reports";

// The two charts of the reports: columns over time, stacked when there is more than one series, and bars for a ranking. Drawn with
// plain boxes, so they fit any width. Every value is also in the list under the chart.

/** In this order. Checked for color blindness next to each other, on white. */
export const CHART = { main: "bg-chart-1", blue: "bg-chart-2", orange: "bg-chart-3", violet: "bg-chart-4", red: "bg-chart-5", rest: "bg-chart-rest" };
export type Series = { name: string; color: string; /** Grows down from zero. */ below?: boolean };
export type Col = { key: string; label: string; title: string; values: number[]; /** More lines in the box, under the values. */ more?: [string, string][] };

function Legend({ series }: { series: Series[] }) {
  return (
    <ul className="flex flex-wrap gap-x-4 gap-y-1 text-[12px] text-muted">
      {series.map((s) => (
        <li key={s.name} className="flex items-center gap-1.5">
          <span className={`size-2.5 shrink-0 rounded-[3px] ${s.color}`} />
          {s.name}
        </li>
      ))}
    </ul>
  );
}

/** A stack of parts from zero outwards: a 2px gap between them, and round corners on the outer end only. */
function Stack({ parts, span, below }: { parts: { color: string; value: number }[]; span: number; below: boolean }) {
  const some = parts.filter((p) => p.value > 0);
  return (
    <div className={`flex h-full gap-0.5 ${below ? "flex-col" : "flex-col-reverse"}`}>
      {some.map((p, i) => (
        <span key={i} style={{ height: `${(p.value / span) * 100}%` }} className={`min-h-[3px] w-full shrink-0 ${p.color} ${i < some.length - 1 ? "" : below ? "rounded-b-[4px]" : "rounded-t-[4px]"}`} />
      ))}
    </div>
  );
}

export function Columns({ label, series, columns, format, axis, caps = false, beside = false }: { label: string; /** Next to each other in place of stacked, for series that count different things. */ beside?: boolean; series: Series[]; columns: Col[]; format: (n: number) => string; axis: (n: number) => string; /** The value on top of each column. For a few columns only. */ caps?: boolean }) {
  const [at, setAt] = useState<number | null>(null);
  const id = useId();
  const sum = (c: Col, below: boolean) => c.values.reduce((n, v, i) => n + (Boolean(series[i]!.below) === below ? v : 0), 0);
  const highs = columns.map((c) => (beside ? Math.max(0, ...c.values) : sum(c, false)));
  const lows = columns.map((c) => sum(c, true));
  const marks = ticks(-Math.max(0, ...lows), Math.max(0, ...highs));
  const low = marks[0]!;
  const high = marks.at(-1)! || 1;
  const span = high - low;
  const y = (n: number) => ((high - n) / span) * 100;
  // Names that would run into each other show every second one or fewer, by the room there is, counted back from the last one.
  const every = [6, 9, 15].map((fit) => Math.ceil(columns.length / fit));
  const shown = (i: number, n: number) => (columns.length - 1 - i) % n === 0;
  const col = at == null ? null : columns[at];
  const place = at == null ? 0 : (at + 0.5) / columns.length;
  const step = (n: number) => setAt((a) => Math.min(columns.length - 1, Math.max(0, a == null ? columns.length - 1 : a + n)));
  return (
    <figure className="space-y-3">
      {series.length > 1 ? <Legend series={series} /> : null}
      <div className="flex gap-2">
        <div aria-hidden className="relative h-52 w-11 shrink-0 text-right text-[11px] text-faint tabular-nums">
          {marks.map((m) => (
            <span key={m} style={{ top: `${y(m)}%` }} className="absolute right-0 -translate-y-1/2 whitespace-nowrap">
              {axis(m)}
            </span>
          ))}
        </div>
        <div className="min-w-0 flex-1">
          <div
            role="group"
            tabIndex={0}
            aria-label={label}
            aria-describedby={id}
            onKeyDown={(e) => {
              if (e.key === "ArrowRight" || e.key === "ArrowLeft") {
                e.preventDefault();
                step(e.key === "ArrowRight" ? 1 : -1);
              } else if (e.key === "Escape") setAt(null);
            }}
            onBlur={() => setAt(null)}
            onPointerLeave={(e) => e.pointerType === "mouse" && setAt(null)}
            className="relative h-52 rounded-sm outline-none focus-visible:shadow-[0_0_0_2px_var(--color-brand-halo)]"
          >
            {marks.map((m) => (
              <span key={m} aria-hidden style={{ top: `${y(m)}%` }} className={`absolute inset-x-0 h-px ${m === 0 ? "bg-line-strong" : "bg-line-light"}`} />
            ))}
            <div className="absolute inset-0 flex">
              {columns.map((c, i) => (
                <div key={c.key} data-col={c.key} onPointerEnter={() => setAt(i)} onPointerDown={() => setAt(i)} className={`relative min-w-0 flex-1 rounded-sm ${at === i ? "bg-hover" : ""}`}>
                  <div style={{ bottom: `${100 - y(0)}%`, height: `${y(0)}%` }} className="absolute left-1/2 w-[min(24px,64%)] -translate-x-1/2">
                    {beside ? <div className="flex h-full gap-0.5">{series.map((s, k) => <div key={s.name} className="min-w-0 flex-1"><Stack below={false} span={high} parts={[{ color: s.color, value: c.values[k]! }]} /></div>)}</div> : <Stack below={false} span={high} parts={series.map((s, k) => ({ color: s.color, value: s.below ? 0 : c.values[k]! }))} />}
                  </div>
                  {low < 0 ? (
                    <div style={{ top: `calc(${y(0)}% + 1px)`, height: `${100 - y(0)}%` }} className="absolute left-1/2 w-[min(24px,64%)] -translate-x-1/2">
                      <Stack below span={-low} parts={series.map((s, k) => ({ color: s.color, value: s.below ? c.values[k]! : 0 }))} />
                    </div>
                  ) : null}
                  {caps && highs[i] ? (
                    <span style={{ bottom: `calc(${100 - y(highs[i]!)}% + 4px)` }} className="absolute inset-x-0 text-center text-[12px] font-medium whitespace-nowrap text-ink tabular-nums max-md:text-[11px]">
                      {axis(highs[i]!)}
                    </span>
                  ) : null}
                </div>
              ))}
            </div>
            {col ? (
              <div
                // Beside its column, on the side with more room.
                style={place < 0.5 ? { left: `calc(${((at! + 1) / columns.length) * 100}% + 4px)` } : { right: `calc(${(1 - at! / columns.length) * 100}% + 4px)` }}
                className="pointer-events-none absolute top-0 z-20 w-max max-w-[240px] rounded-md bg-panel px-3 py-2 text-[12px] shadow-pop"
              >
                <p className="font-medium text-muted">{col.title}</p>
                <table className="mt-1">
                  <tbody>
                    {series.map((s, k) =>
                      series.length > 1 && !col.values[k] ? null : (
                        <tr key={s.name}>
                          <td className="pr-3 font-semibold text-ink tabular-nums">{format(s.below ? -col.values[k]! : col.values[k]!)}</td>
                          <td className="text-muted">
                            <span className="flex items-center gap-1.5">
                              {series.length > 1 ? <span className={`h-0.5 w-3 shrink-0 rounded-full ${s.color}`} /> : null}
                              {s.name}
                            </span>
                          </td>
                        </tr>
                      ),
                    )}
                    {col.more?.map(([name, value]) => (
                      <tr key={name}>
                        <td className="pr-3 font-medium text-ink tabular-nums">{value}</td>
                        <td className="text-muted">{name}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : null}
          </div>
          <div aria-hidden className="@container mt-1.5 flex text-[11px] text-faint">
            {columns.map((c, i) => (
              <span key={c.key} className={`flex min-w-0 flex-1 justify-center text-center ${at === i ? "text-ink" : ""} ${columns.length > 7 ? "whitespace-nowrap" : ""} ${shown(i, every[0]!) ? "" : "@max-md:invisible"} ${shown(i, every[1]!) ? "" : "@md:@max-3xl:invisible"} ${shown(i, every[2]!) ? "" : "@3xl:invisible"}`}>
                {c.label}
              </span>
            ))}
          </div>
        </div>
      </div>
      <figcaption id={id} aria-live="polite" className="sr-only">
        {col ? `${col.title}: ${series.map((s, k) => `${s.name} ${format(col.values[k]!)}`).join(", ")}` : `${columns.length} columns. Arrow keys move between them.`}
      </figcaption>
    </figure>
  );
}

export type Bar = { key: string; label: string; value: number; text: string; note?: string; onOpen?: () => void };

/** A ranking: a name, a bar and its number. `most` is the full width, like 1 for a share. */
export function Bars({ label, bars, most }: { label: string; bars: Bar[]; most?: number }) {
  const top = most ?? Math.max(1, ...bars.map((b) => b.value));
  return (
    <ul aria-label={label} className="-mx-2 grid grid-cols-[minmax(0,1fr)_max-content] gap-x-3 gap-y-1 md:grid-cols-[180px_minmax(0,1fr)_max-content]">
      {bars.map((b) => {
        const row = (
          <>
            <span className="min-w-0 truncate text-left text-[13px] max-md:col-span-2" title={b.label}>
              {b.label}
            </span>
            <span className="flex h-4 min-w-0 items-center rounded-r-[4px] bg-hover">
              <span style={{ width: `${Math.max(0, b.value / top) * 100}%` }} className={`h-full rounded-r-[4px] ${CHART.main} ${b.value > 0 ? "min-w-[3px]" : ""}`} />
            </span>
            <span className="text-right text-[13px] whitespace-nowrap tabular-nums">
              <span className="font-medium">{b.text}</span>
              {b.note ? <span className="ml-2 text-[12px] text-muted">{b.note}</span> : null}
            </span>
          </>
        );
        // Every row shares the columns of the list, so all bars have one scale.
        const look = "col-span-full grid grid-cols-subgrid items-center gap-y-1 rounded-md px-2 py-1.5";
        return (
          <li key={b.key} className="contents">
            {b.onOpen ? (
              <button type="button" onClick={b.onOpen} className={`${look} transition-colors hover:bg-hover`}>
                {row}
              </button>
            ) : (
              <div className={look}>{row}</div>
            )}
          </li>
        );
      })}
    </ul>
  );
}

export type LinePoint = { key: string; label: string; title: string; left: number | null; ideal: number };

/** What's left, day by day, next to an even pace. Two lines on one scale, each named where it ends or in the legend above. */
export function BurnDown({ label, name, points, format }: { label: string; /** What the solid line counts. */ name: string; points: LinePoint[]; format: (n: number) => string }) {
  const [at, setAt] = useState<number | null>(null);
  const id = useId();
  const marks = ticks(0, Math.max(1, ...points.map((p) => Math.max(p.left ?? 0, p.ideal))));
  const high = marks.at(-1)! || 1;
  const x = (i: number) => (i / Math.max(1, points.length - 1)) * 100;
  const y = (n: number) => (1 - n / high) * 100;
  const known = points.flatMap((p, i) => (p.left == null ? [] : [{ i, n: p.left }]));
  const step = Math.max(1, Math.ceil((points.length - 1) / 6));
  const p = at == null ? null : points[at];
  const move = (n: number) => setAt((a) => Math.min(points.length - 1, Math.max(0, a == null ? (known.at(-1)?.i ?? 0) : a + n)));
  const near = (e: React.PointerEvent<HTMLElement>) => { const b = e.currentTarget.getBoundingClientRect(); setAt(Math.min(points.length - 1, Math.max(0, Math.round(((e.clientX - b.left) / b.width) * (points.length - 1))))); };
  return (
    <figure className="space-y-3">
      <ul className="flex flex-wrap gap-x-4 gap-y-1 text-[12px] text-muted">
        <li className="flex items-center gap-1.5"><span className="h-0.5 w-4 rounded-full bg-chart-1" />{name}</li>
        <li className="flex items-center gap-1.5"><span className="w-4 border-t-2 border-dashed border-chart-rest" />Even pace</li>
      </ul>
      <div className="flex gap-2">
        <div aria-hidden className="relative h-52 w-9 shrink-0 text-right text-[11px] text-faint tabular-nums">
          {marks.map((m) => <span key={m} style={{ top: `${y(m)}%` }} className="absolute right-0 -translate-y-1/2 whitespace-nowrap">{m.toLocaleString("en-US")}</span>)}
        </div>
        <div className="min-w-0 flex-1 pr-2">
          <div
            role="group"
            tabIndex={0}
            aria-label={label}
            aria-describedby={id}
            onKeyDown={(e) => { if (e.key === "ArrowRight" || e.key === "ArrowLeft") { e.preventDefault(); move(e.key === "ArrowRight" ? 1 : -1); } else if (e.key === "Escape") setAt(null); }}
            onBlur={() => setAt(null)}
            onPointerMove={near}
            onPointerDown={near}
            onPointerLeave={(e) => e.pointerType === "mouse" && setAt(null)}
            className="relative h-52 rounded-sm outline-none focus-visible:shadow-[0_0_0_2px_var(--color-brand-halo)]"
          >
            {marks.map((m) => <span key={m} aria-hidden style={{ top: `${y(m)}%` }} className={`absolute inset-x-0 h-px ${m === 0 ? "bg-line-strong" : "bg-line-light"}`} />)}
            <svg aria-hidden viewBox="0 0 100 100" preserveAspectRatio="none" className="absolute inset-0 size-full overflow-visible" fill="none" strokeLinejoin="round" strokeLinecap="round">
              <polyline points={points.map((q, i) => `${x(i)},${y(q.ideal)}`).join(" ")} vectorEffect="non-scaling-stroke" strokeWidth={2} strokeDasharray="4 5" style={{ stroke: "var(--color-chart-rest)" }} />
              <polyline points={known.map((k) => `${x(k.i)},${y(k.n)}`).join(" ")} vectorEffect="non-scaling-stroke" strokeWidth={2} style={{ stroke: "var(--color-chart-1)" }} />
            </svg>
            {known.length ? <span aria-hidden style={{ left: `${x(known.at(-1)!.i)}%`, top: `${y(known.at(-1)!.n)}%` }} className="absolute size-2 -translate-1/2 rounded-full bg-chart-1 ring-2 ring-panel" /> : null}
            {p ? (
              <>
                <span aria-hidden style={{ left: `${x(at!)}%` }} className="pointer-events-none absolute inset-y-0 w-px bg-line-strong" />
                {p.left != null ? <span aria-hidden style={{ left: `${x(at!)}%`, top: `${y(p.left)}%` }} className="pointer-events-none absolute size-2.5 -translate-1/2 rounded-full bg-chart-1 ring-2 ring-panel" /> : null}
                <div style={x(at!) < 50 ? { left: `calc(${x(at!)}% + 8px)` } : { right: `calc(${100 - x(at!)}% + 8px)` }} className="pointer-events-none absolute top-0 z-20 w-max max-w-[240px] rounded-md bg-panel px-3 py-2 text-[12px] shadow-pop">
                  <p className="font-medium text-muted">{p.title}</p>
                  <table className="mt-1"><tbody>
                    {p.left != null ? <tr><td className="pr-3 font-semibold text-ink tabular-nums">{format(p.left)}</td><td className="text-muted">{name}</td></tr> : null}
                    <tr><td className="pr-3 font-medium text-ink tabular-nums">{format(p.ideal)}</td><td className="text-muted">Even pace</td></tr>
                  </tbody></table>
                </div>
              </>
            ) : null}
          </div>
          <div aria-hidden className="relative mt-1.5 h-4 text-[11px] text-faint">
            {points.map((q, i) => (i % step === 0 ? <span key={q.key} style={{ left: `${x(i)}%` }} className={`absolute whitespace-nowrap ${i === 0 ? "" : x(i) > 95 ? "-translate-x-full" : "-translate-x-1/2"} ${(i / step) % 2 ? "max-md:hidden" : ""}`}>{q.label}</span> : null))}
          </div>
        </div>
      </div>
      <figcaption id={id} aria-live="polite" className="sr-only">{p ? `${p.title}: ${p.left == null ? "" : `${name} ${format(p.left)}, `}even pace ${format(p.ideal)}` : `${points.length} days. Arrow keys move between them.`}</figcaption>
    </figure>
  );
}
