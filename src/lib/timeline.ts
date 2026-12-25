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
  | { kind: "quote"; key: string; at: string; item: QuoteDates; what: "sent" | "viewed" | "signed" | "declined" };
export type QuoteDates = { id: string; number: number; sent_at: string | null; viewed_at: string | null; signed_at: string | null; declined_at: string | null; decline_reason: string | null };
export type Paid = { id: string; amount: number; currency: string; paid_at: string; quotes: { number: number } | null };
export type TimelineMonth<R> = { key: string; label: string; rows: R[] };

export function buildTimeline<N extends { id: string; created_at: string }, D extends Named, P extends Named, T extends { id: string; done_at: string | null }>(c: { id: string; created_at: string; notes: N[]; deals: D[]; contacts: P[]; tasks: T[]; quotes: QuoteDates[]; payments: Paid[] }): TimelineMonth<TimelineRow<N, D, P, T>>[] {
  type Row = TimelineRow<N, D, P, T>;
  const rows: Row[] = [
    ...c.payments.map((item): Row => ({ kind: "payment", key: `m${item.id}`, at: item.paid_at, item })),
    ...c.notes.map((item): Row => ({ kind: "note", key: `n${item.id}`, at: item.created_at, item })),
    ...c.deals.map((item): Row => ({ kind: "deal", key: `d${item.id}`, at: item.created_at, item })),
    ...c.contacts.map((item): Row => ({ kind: "person", key: `p${item.id}`, at: item.created_at, item })),
    ...c.tasks.flatMap((item): Row[] => (item.done_at ? [{ kind: "task", key: `t${item.id}`, at: item.done_at, item }] : [])),
    ...c.quotes.flatMap((item): Row[] =>
      // Last step first, so steps saved at the same moment still read in order.
      ([["declined", item.declined_at], ["signed", item.signed_at], ["viewed", item.viewed_at], ["sent", item.sent_at]] as const).flatMap(([what, at]) => (at ? [{ kind: "quote" as const, key: `q${item.id}${what}`, at, item, what }] : [])),
    ),
    { kind: "client", key: `c${c.id}`, at: c.created_at },
  ];
  rows.sort((a, b) => Date.parse(b.at) - Date.parse(a.at));
  const months: TimelineMonth<Row>[] = [];
  for (const row of rows) {
    const d = new Date(row.at);
    const key = `${d.getFullYear()}-${d.getMonth() + 1}`;
    if (months.at(-1)?.key !== key) months.push({ key, label: fmtParts(d, { month: "long", year: "numeric" }), rows: [] });
    months.at(-1)!.rows.push(row);
  }
  return months;
}
