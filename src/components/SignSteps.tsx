import { AgencyMark } from "./QuotePaper";
import { Check } from "./Icons";

const STEPS = ["Review", "Signature", "Payment"];
/** Without a payment of their own: the second person, and a document without a quote. */
export const UNPAID = STEPS.slice(0, 2);

/** The agency's name and how far along the client is, on top of a quote's page. */
export function SignSteps({ agency, logo, at, steps = STEPS }: { agency: string; logo: string | null; at: number; steps?: string[] }) {
  return (
    <header className="sticky top-0 z-10 border-b border-line bg-panel px-3 py-2.5 sm:px-6">
      <div className="mx-auto flex min-h-9 max-w-[1132px] flex-wrap items-center justify-between gap-x-6 gap-y-2">
        <AgencyMark name={agency} logo={logo} />
        <ol aria-label="Steps" className="flex items-center gap-2">
          {steps.map((s, i) => (
            <li key={s} aria-current={i === at ? "step" : undefined} className={`flex items-center gap-2 text-[13px] ${i === at ? "font-medium text-ink" : "text-muted"}`}>
              {i ? <span aria-hidden className="h-px w-3 bg-line-strong sm:w-6" /> : null}
              <span aria-hidden data-on={i <= at || undefined} className="step-dot flex size-5 items-center justify-center rounded-full text-[11px] font-semibold tabular-nums">{i < at ? <Check size={12} /> : i + 1}</span>
              <span className={i === at ? "" : "sr-only sm:not-sr-only"}>{s}</span>
            </li>
          ))}
        </ol>
      </div>
    </header>
  );
}
