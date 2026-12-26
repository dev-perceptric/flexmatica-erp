"use client";

import type { SupabaseClient } from "@supabase/supabase-js";
import { Calendar, CalendarClock, CheckSquare, Dollar, Hourglass, Repeat } from "../Icons";
import { AgencyMark, Fact, Lines } from "../QuotePaper";
import type { Tone, Workspace } from "../ui";
import { formatMoney } from "@/lib/books/money";
import { invoiceTitle, sidesOf, type Details } from "@/lib/parties";
import { fmtDay } from "@/lib/format";
import { newLine, type Line } from "@/lib/quotes";
import { type ChargeStatus, dueWords, REPEATS, saleState, saleSums, split, type SaleTerms } from "@/lib/sales";
import { INVOICE, invoiceState, type Invoice } from "./payBits";
import { attempt } from "./quoteBits";

/** An invoice the agency writes. Its charges are rows of their own, with the numbers, PDFs and payments. */
export type Sale = SaleTerms & {
  id: string;
  company_id: string;
  contact_id: string | null;
  status: "draft" | "sent" | "void";
  number: number | null;
  token: string;
  lines: Line[];
  note: string;
  tax_bp: number;
  currency: string;
  next_on: string | null;
  sent_at: string | null;
  viewed_at: string | null;
  completed_at: string | null;
  stopped_at: string | null;
  kind: "card" | "bank" | null;
  brand: string | null;
  last4: string | null;
  failed_on: string | null;
  retry_on: string | null;
  failure: string | null;
  needs_card: boolean;
  created_at: string;
};
export const SALE = "id, company_id, contact_id, status, number, token, lines, note, tax_bp, currency, due_days, pay, percent, balance, balance_on, repeat, next_on, sent_at, viewed_at, completed_at, stopped_at, kind, brand, last4, failed_on, retry_on, failure, needs_card, created_at";
export type SaleCharge = Omit<Invoice, "status"> & { status: ChargeStatus; part: 1 | 2 };
export const CHARGE = `${INVOICE}, part`;
export const saleLink = (token: string) => `${window.location.origin}/p/${token}`;

/** A new draft for a client, with the tax and due time of the agency's last one. `from` copies a whole invoice. */
export async function makeSale(sb: SupabaseClient, ws: Workspace, companyId: string, from?: Sale): Promise<string | null> {
  const [{ data: last }, { data: people }] = await Promise.all([
    sb.from("sales").select("tax_bp, due_days").eq("workspace_id", ws.id).order("created_at", { ascending: false }).limit(1),
    sb.from("contacts").select("id").eq("workspace_id", ws.id).eq("company_id", companyId).not("email", "is", null).order("created_at").limit(1),
  ]);
  // A balance's date is for one job, so a copy gets a new one.
  const copy = from ? { lines: from.lines.map((l, i) => newLine("once", { ...l, id: `l${i + 1}` })), note: from.note, tax_bp: from.tax_bp, due_days: from.due_days, pay: from.pay, percent: from.percent, balance: from.balance, repeat: from.repeat } : last?.[0];
  const made = await attempt(() => sb.from("sales").insert({ workspace_id: ws.id, company_id: companyId, contact_id: from?.contact_id ?? people?.[0]?.id ?? null, ...copy }).select("id").single(), "Couldn't create the invoice");
  return made ? (made.data as { id: string }).id : null;
}

/** Where one of its charges stands. A payment's own state, like a refund, wins over "Paid". */
export function chargeState(s: Pick<Sale, "failed_on">, c: Pick<SaleCharge, "status" | "due_on" | "payments" | "part">, pay: "full" | "deposit", today: string): readonly [string, Tone] {
  if (c.status !== "due") return invoiceState(c, false);
  const { label, tone } = saleState({ status: "sent", pay, repeat: null, stopped: true, failing: Boolean(s.failed_on) }, [{ status: "due", part: c.part, due_on: c.due_on }], today);
  return [label, tone];
}

type Paper = SaleTerms & { agency: string; logo: string | null; client: string; details?: Details | null; number: number | null; note: string; lines: Line[]; tax_bp: number; currency: string; /** Set once it's sent. */ due_on?: string; next_on?: string | null; stopped?: boolean };

/** The invoice as the client reads it: the editor's preview, the sent invoice, and the client's own page under the payment. */
export function SalePaper({ s, head = true, children }: { s: Paper; head?: boolean; children?: React.ReactNode }) {
  const { total, tax } = saleSums(s.lines, s.tax_bp);
  const { deposit, balance } = split(total, s.percent);
  const sides = sidesOf(s.details ?? undefined, s.agency, s.client);
  const money = (n: number) => <span className="tabular-nums">{formatMoney(n, s.currency)}</span>;
  const due = s.due_on ? fmtDay(s.due_on, { year: true }) : s.due_days ? `${dueWords(s.due_days)} after sending` : dueWords(0);
  return (
    <article className="brand-edge overflow-hidden rounded-2xl bg-panel shadow-card">
      {head ? (
        <header className="flex items-start justify-between gap-4 px-5 pt-5 sm:px-8 sm:pt-8">
          <AgencyMark name={s.agency} logo={s.logo} />
          <span className="shrink-0 pt-1 text-muted tabular-nums">{invoiceTitle(s.details ?? undefined, tax)} {s.number}</span>
        </header>
      ) : null}
      <div className="space-y-8 px-5 pt-6 pb-6 sm:px-8 sm:pt-8 sm:pb-8">
        {head || s.note.trim() ? (
          <div>
            {head ? (
              <>
                {sides ? null : <p className="wrap-anywhere text-muted">Billed to {s.client}</p>}
                <p className="brand-head mt-1 text-[24px] leading-[1.2] font-semibold tabular-nums">{formatMoney(total, s.currency)}</p>
              </>
            ) : null}
            {s.note.trim() ? <p className={`text-[14px] leading-relaxed whitespace-pre-wrap wrap-anywhere text-body ${head ? "mt-3" : ""}`}>{s.note.trim()}</p> : null}
          </div>
        ) : null}
        {sides ? (
          <dl className="grid gap-x-8 gap-y-4 sm:grid-cols-2">
            {sides.map((x) => (
              <div key={x.label} className="min-w-0 wrap-anywhere">
                <dt className="text-muted">{x.label}</dt>
                <dd className="mt-0.5">
                  <span className="block font-medium">{x.name}</span>
                  {x.lines.map((line, i) => (
                    <span key={i} className="block text-body">{line}</span>
                  ))}
                </dd>
              </div>
            ))}
          </dl>
        ) : null}
        {s.lines.length ? <Lines every="once" lines={s.lines} q={s} signed words={{ title: "Services", total: "Total" }} /> : null}
        <dl className="space-y-2">
          {s.pay === "full" ? <Fact icon={<Calendar />} label="Due date">{due}</Fact> : null}
          {s.pay === "deposit" ? (
            <>
              <Fact icon={<Dollar />} label={`Deposit, ${s.percent}%`}>{money(deposit)}</Fact>
              <Fact icon={<Calendar />} label="Deposit due">{due}</Fact>
              <Fact icon={<Hourglass />} label="Balance">{money(balance)}</Fact>
              <Fact icon={s.balance === "date" ? <CalendarClock /> : <CheckSquare />} label="Balance due">{s.balance === "date" ? (s.balance_on ? fmtDay(s.balance_on, { year: true }) : <span className="text-faint">Date</span>) : "On completion"}</Fact>
            </>
          ) : null}
          {s.repeat ? <Fact icon={<Repeat />} label="Repeat">{REPEATS[s.repeat].label}{s.stopped ? ", ended" : ""}</Fact> : null}
          {s.repeat && s.next_on && !s.stopped ? <Fact icon={<CalendarClock />} label="Next payment">{fmtDay(s.next_on, { year: true })}</Fact> : null}
        </dl>
        {children}
      </div>
    </article>
  );
}
