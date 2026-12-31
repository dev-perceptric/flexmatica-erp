"use client";

import { TAB_BAR } from "./ui";

// The record page: who or what the record is, what's next, its tabs with addresses
// and the open tab in the main column, and a right rail of fields.

/** Who or what a record is: its picture, name, state tag and one line under it, or a quiet line of facts. */
export function RecordHead({ visual, title, tag, sub, facts, children }: { visual?: React.ReactNode; title?: string; tag?: React.ReactNode; sub?: React.ReactNode; facts?: React.ReactNode[]; children?: React.ReactNode }) {
  const shown = (facts ?? []).filter(Boolean);
  return (
    <div className="flex items-start gap-3.5 px-(--gutter) pt-4 pb-2">
      {visual}
      <div className="min-w-0 flex-1">
        {title ? <div className="flex min-h-[26px] flex-wrap items-center gap-2">
          <h2 className="slab text-[30px] leading-[1.1] wrap-anywhere">{title}</h2>
          {tag}
        </div> : null}
        {sub ? <p className="mt-1 wrap-anywhere text-[13px] text-muted">{sub}</p> : null}
        {shown.length ? (
          <div className={`${title ? "mt-1.5" : ""} flex flex-wrap items-center gap-x-3.5 gap-y-1 text-[12px] text-muted [&_svg]:size-[13px] [&_svg]:shrink-0 [&_svg]:text-light`}>
            {shown.map((f, i) => (
              <span key={i} className="inline-flex min-w-0 items-center gap-1.5 wrap-anywhere">
                {f}
              </span>
            ))}
          </div>
        ) : null}
      </div>
      {children ? <div className="flex shrink-0 items-center gap-2">{children}</div> : null}
    </div>
  );
}

/** A square tile with the record's icon, for records without a logo or face. */
export function RecordIcon({ children }: { children: React.ReactNode }) {
  return <span className="flex size-11 shrink-0 items-center justify-center rounded-lg bg-panel text-muted shadow-chip [&_svg]:size-5">{children}</span>;
}

/** The head, what's next and the tabs across the page, then the open tab beside the right rail of fields. */
export function RecordLayout({ head, top, tabs, rail, children }: { head?: React.ReactNode; top?: React.ReactNode; tabs?: React.ReactNode; rail?: React.ReactNode; children: React.ReactNode }) {
  return (
    <div className="flex min-h-full w-full flex-col bg-panel">
      {head}
      {top}
      {tabs ? <div className={`border-b border-line ${TAB_BAR}`}>{tabs}</div> : null}
      <div className="flex w-full flex-1 flex-col lg:flex-row">
        <section className="min-w-0 flex-1">{children}</section>
        {rail ? <aside className="w-full shrink-0 border-t border-line-strong pb-4 lg:w-[360px] lg:border-t-0 lg:border-l lg:border-line">{rail}</aside> : null}
      </div>
    </div>
  );
}
