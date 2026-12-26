"use client";

import { CalendarCheck, CircleAlert, Unlink } from "./Icons";
import { AgencyMark, Fact, Lines } from "./QuotePaper";
import { formatMoney } from "@/lib/books/money";
import { fmtDay } from "@/lib/format";
import type { Move } from "@/lib/openQuote";
import { box, type Line } from "@/lib/quotes";

export type MoveFacts = { agency: string; logo: string | null; client: string; lines: Line[]; tax_bp: number; currency: string };
/** What the client has to do about the payment they make today. Nothing, when the agency ends it. */
export const stopWords = (m: Move, agency: string) => `Please cancel your current payment to ${agency} before ${fmtDay(m.on, { year: true })}.`;

/** What a client who already pays the agency sees: the same services and price, and when the next payment is. */
export function MovePaper({ q, move, signed = false, children }: { q: MoveFacts; move: Move; signed?: boolean; children?: React.ReactNode }) {
  const total = box(q.lines, "month", q.tax_bp).total;
  return (
    <article className="brand-edge overflow-hidden rounded-2xl bg-panel shadow-card">
      <header className="px-5 pt-5 sm:px-8 sm:pt-8">
        <AgencyMark name={q.agency} logo={q.logo} />
      </header>
      <div className="px-5 pt-6 pb-2 sm:px-8 sm:pt-8">
        <p className="wrap-anywhere text-muted">For {q.client}</p>
        <h1 className="mt-1 text-[24px] leading-[1.2] font-semibold text-balance wrap-anywhere tabular-nums">{signed ? "Monthly services" : `You already pay ${formatMoney(total, q.currency)} a month`}</h1>
        {signed ? null : <p className="mt-3 text-[14px] leading-relaxed text-pretty text-body">Your services and price stay the same. Please confirm them and add a payment method for the next payment.</p>}
      </div>
      <div className="space-y-8 px-5 pt-5 pb-6 sm:px-8 sm:pb-8">
        <Lines every="month" lines={q.lines} q={q} signed={signed} />
        <dl className="space-y-2">
          <Fact icon={<CalendarCheck />} label={signed ? "First payment" : "Next payment"}>
            <span className="font-medium">{fmtDay(move.on, { year: true })}</span>
          </Fact>
          <Fact icon={<Unlink />} label="Current payment">{move.stop === "agency" ? `${q.agency} will end it` : "Please cancel it"}</Fact>
        </dl>
        {move.stop === "client" ? <StopNote move={move} agency={q.agency} /> : null}
        {children}
      </div>
    </article>
  );
}

export const StopNote = ({ move, agency }: { move: Move; agency: string }) => (
  <p className="flex items-start gap-2 rounded-lg bg-warning-soft px-3.5 py-3 text-[14px] text-left text-body">
    <CircleAlert size={16} className="mt-0.5 shrink-0 text-warning" /> <span className="min-w-0 text-pretty wrap-anywhere">{stopWords(move, agency)}</span>
  </p>
);
