import { CalendarClock, CheckSquare, ListOrdered } from "./Icons";
import { formatMoney } from "@/lib/books/money";
import { planSums, waits, whenWords, type Plan } from "@/lib/plans";

/** Every payment of a plan with its day and amount, before any of it is paid. */
export function PlanList({ plan, total, currency, start, first, stopped = false }: { plan: Plan; total: number; currency: string; start: string; first?: string; stopped?: boolean }) {
  const sums = planSums(plan, total);
  return (
    <section aria-label="Payment plan">
      <h2 className="brand-icon flex items-center gap-2 border-b border-line pb-2.5 text-[13px] font-medium text-muted [&_svg]:size-4">
        <ListOrdered /> Payment plan{stopped ? ", ended" : ""}
      </h2>
      <ol className="divide-y divide-line-light">
        {plan.map((p, i) => (
          <li key={p.id} className="flex items-start gap-3 border-line-light py-3 text-[14px] last:border-b">
            <span className="min-w-0 flex-1">
              <span className="font-medium wrap-anywhere">{p.name.trim() || `Payment ${i + 1}`}</span>
              <span className="mt-0.5 flex items-center gap-1.5 text-[12px] text-muted">
                {waits(p) ? <CheckSquare size={13} /> : <CalendarClock size={13} />} {whenWords(p, start, first)}
              </span>
            </span>
            <span className="font-medium tabular-nums">{formatMoney(sums[i]!, currency)}</span>
          </li>
        ))}
      </ol>
    </section>
  );
}
