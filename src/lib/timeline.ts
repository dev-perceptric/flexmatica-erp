import { fmtParts } from "./format.ts";

// What happened with a client, newest first and by month, from the records themselves: nothing extra is stored.

type Named = { id: string; name: string; created_at: string };
export type TimelineRow<N, D, P, T> =
  | { kind: "client"; key: string; at: string }
  | { kind: "note"; key: string; at: string; item: N }
  | { kind: "deal"; key: string; at: string; item: D }
  | { kind: "person"; key: string; at: string; item: P }
  | { kind: "task"; key: string; at: string; item: T }
  | { kind: "payment"; key: string; at: string; item: Paid }
  | { kind: "meeting"; key: string; at: string; item: MeetingDates; what: "booked" | "held" | "cancelled" }
  | { kind: "invoice"; key: string; at: string; item: SaleDates; what: "sent" | "viewed" }
  | { kind: "form"; key: string; at: string; item: { id: string; name: string }; what: "sent" | "submitted" }
  | { kind: "contract"; key: string; at: string; item: ContractDates; what: "sent" | "viewed" | "signed" | "declined" }
  | { kind: "quote"; key: string; at: string; item: QuoteDates; what: "sent" | "viewed" | "signed" | "declined" };
export type QuoteDates = { id: string; number: number; /** "day" when it's the page of a client who was moved in. */ starts?: string; sent_at: string | null; viewed_at: string | null; signed_at: string | null; declined_at: string | null; decline_reason: string | null };
export type ContractDates = Omit<QuoteDates, "number" | "starts"> & { name: string };
export type SaleDates = { id: string; number: number | null; sent_at: string | null; viewed_at: string | null };
export type MeetingDates = { id: string; title: string; name: string; start_at: string; end_at: string; status: "booked" | "cancelled"; no_show: boolean; created_at: string; cancelled_at: string | null };
export type FormDates = { sent: { id: string; name: string; sent_at: string }[]; submitted: { id: string; name: string; created_at: string }[] };
export type Paid = { id: string; state?: "processing" | "paid" | "failed" | "returned"; kind?: "card" | "bank" | null; amount: number; currency: string; paid_at: string; invoices: { number: number }[] };
export type TimelineMonth<R> = { key: string; label: string; rows: R[] };

export function buildTimeline<N extends { id: string; created_at: string }, D extends Named, P extends Named, T extends { id: string; done_at: string | null }>(c: { id: string; created_at: string; notes: N[]; deals: D[]; contacts: P[]; tasks: T[]; quotes: QuoteDates[]; payments: Paid[]; sales?: SaleDates[]; agreements?: ContractDates[]; forms?: FormDates; meetings: MeetingDates[] }, now = Date.now()): TimelineMonth<TimelineRow<N, D, P, T>>[] {
  type Row = TimelineRow<N, D, P, T>;
  const rows: Row[] = [
    ...c.payments.map((item): Row => ({ kind: "payment", key: `m${item.id}`, at: item.paid_at, item })),
    ...c.notes.map((item): Row => ({ kind: "note", key: `n${item.id}`, at: item.created_at, item })),
    ...c.deals.map((item): Row => ({ kind: "deal", key: `d${item.id}`, at: item.created_at, item })),
    ...c.contacts.map((item): Row => ({ kind: "person", key: `p${item.id}`, at: item.created_at, item })),
    ...c.tasks.flatMap((item): Row[] => (item.done_at ? [{ kind: "task", key: `t${item.id}`, at: item.done_at, item }] : [])),
    ...c.meetings.flatMap((item): Row[] => {
      const row = (what: "booked" | "held" | "cancelled", at: string): Row => ({ kind: "meeting", key: `g${item.id}${what}`, at, item, what });
      return [...(item.cancelled_at ? [row("cancelled", item.cancelled_at)] : Date.parse(item.end_at) <= now ? [row("held", item.end_at)] : []), row("booked", item.created_at)];
    }),
    ...c.quotes.flatMap((item): Row[] =>
      // Last step first, so steps saved at the same moment still read in order.
      ([["declined", item.declined_at], ["signed", item.signed_at], ["viewed", item.viewed_at], ["sent", item.sent_at]] as const).flatMap(([what, at]) => (at ? [{ kind: "quote" as const, key: `q${item.id}${what}`, at, item, what }] : [])),
    ),
    ...(c.agreements ?? []).flatMap((item): Row[] =>
      ([["declined", item.declined_at], ["signed", item.signed_at], ["viewed", item.viewed_at], ["sent", item.sent_at]] as const).flatMap(([what, at]) => (at ? [{ kind: "contract" as const, key: `a${item.id}${what}`, at, item, what }] : [])),
    ),
    ...(c.sales ?? []).flatMap((item): Row[] => ([["viewed", item.viewed_at], ["sent", item.sent_at]] as const).flatMap(([what, at]) => (at ? [{ kind: "invoice" as const, key: `i${item.id}${what}`, at, item, what }] : []))),
    ...(c.forms?.submitted ?? []).map((item): Row => ({ kind: "form", key: `f${item.id}submitted`, at: item.created_at, item, what: "submitted" })),
    ...(c.forms?.sent ?? []).map((item): Row => ({ kind: "form", key: `f${item.id}sent`, at: item.sent_at, item, what: "sent" })),
    { kind: "client", key: `c${c.id}`, at: c.created_at },
  ];
  // Stripe's times are whole seconds, so a payment counts as the end of its second: after the signature it came from.
  const time = (r: Row) => Date.parse(r.at) + (r.kind === "payment" && Date.parse(r.at) % 1000 === 0 ? 999 : 0);
  rows.sort((a, b) => time(b) - time(a));
  const months: TimelineMonth<Row>[] = [];
  for (const row of rows) {
    const d = new Date(row.at);
    const key = `${d.getFullYear()}-${d.getMonth() + 1}`;
    if (months.at(-1)?.key !== key) months.push({ key, label: fmtParts(d, { month: "long", year: "numeric" }), rows: [] });
    months.at(-1)!.rows.push(row);
  }
  return months;
}
