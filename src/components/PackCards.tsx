"use client";

import { Check } from "./Icons";
import { Badge } from "./ui";
import { formatMoney } from "@/lib/books/money";
import { PER, packFacts, type Line, type Pack } from "@/lib/quotes";

/** The packages side by side where there's room for it, else one under the other. The client picks one of them. */
export function PackCards({ packages, lines, currency, taxBp, value, onPick }: { packages: Pack[]; lines: Line[]; currency: string; taxBp: number; value: string | undefined; onPick?: (id: string) => void }) {
  const money = (n: number) => formatMoney(n, currency);
  const cols = packages.length === 2 ? "@min-[520px]:grid-cols-2" : packages.length === 3 ? "@min-[640px]:grid-cols-3" : "@min-[520px]:grid-cols-2 @min-[840px]:grid-cols-4";
  return (
    <div className="@container">
      <fieldset className={`grid gap-3 ${cols}`}>
        <legend className="sr-only">Package</legend>
        {packages.map((k, i) => {
          const { totals: [first, ...rest], room, saves, items } = packFacts(lines, k.id);
          const on = k.id === value;
          const name = k.name.trim() || `Package ${i + 1}`;
          const body = (
            <>
              <span className="flex items-start gap-3">
                <span className="flex min-w-0 flex-1 flex-wrap items-center gap-x-2 gap-y-1">
                  <span className="text-[15px] font-semibold wrap-anywhere">{name}</span>
                  {k.best ? <Badge tone="brand">Recommended</Badge> : null}
                </span>
                {onPick ? (
                  <>
                    <input type="radio" name="package" value={k.id} checked={on} aria-label={name} onChange={() => onPick(k.id)} className="absolute inset-0 cursor-pointer opacity-0" />
                    <span aria-hidden className={`mt-0.5 size-4 shrink-0 rounded-full transition-[box-shadow] duration-[var(--duration-instant)] ${on ? "shadow-[inset_0_0_0_5px_var(--b-primary,var(--color-signal-strong))]" : "shadow-[inset_0_0_0_1.5px_var(--color-line-strong)]"}`} />
                  </>
                ) : null}
              </span>
              <span className={k.text.trim() ? "mt-1.5 block leading-relaxed wrap-anywhere text-muted" : ""}>{k.text.trim()}</span>
              <span className="mt-4 block tabular-nums">
                <span className="text-[22px] leading-tight font-semibold wrap-anywhere">{room ? <span className="text-[14px] font-medium">From </span> : null}{money(first?.total ?? 0)}</span> <span className="text-muted">{PER[first?.every ?? "once"]}</span>
                {room ? <span className="mt-0.5 block text-muted">Up to {money(first!.total + room)} per month</span> : null}
                {rest.map((t) => <span key={t.every} className="mt-0.5 block text-muted">{money(t.total)} {PER[t.every]}</span>)}
                {saves ? <span className="mt-0.5 block font-medium text-success">Saves {money(saves)} per year</span> : null}
                {taxBp ? <span className="mt-0.5 block text-[12px] text-muted">Plus {taxBp / 100}% tax</span> : null}
              </span>
              <span role="list" className={items.length ? "mt-4 block space-y-1.5 border-t border-line-light pt-3.5" : ""}>
                {items.map((t, n) => (
                  <span key={n} role="listitem" className="brand-icon flex items-start gap-2 leading-snug">
                    <Check size={14} className="mt-0.5 shrink-0 text-signal" /> <span className="min-w-0 wrap-anywhere">{t}</span>
                  </span>
                ))}
              </span>
            </>
          );
          // The four parts share their rows with the cards beside it, so names, prices and services line up.
          const look = `relative row-span-4 grid grid-rows-subgrid gap-y-0 rounded-xl p-4 text-left transition-[box-shadow] duration-[var(--duration-fast)] ${on ? "shadow-[inset_0_0_0_2px_var(--b-primary,var(--color-signal-strong))]" : "shadow-[inset_0_0_0_1px_var(--color-line)]"}`;
          return onPick ? (
            <label key={k.id} className={`${look} cursor-pointer has-focus-visible:shadow-focus ${on ? "" : "hover:bg-hover"}`}>
              {body}
            </label>
          ) : (
            <div key={k.id} data-on={on || undefined} className={look}>
              {body}
            </div>
          );
        })}
      </fieldset>
    </div>
  );
}
