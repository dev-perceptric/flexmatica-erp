import { Calendar, CircleDashed, Dollar } from "../Icons";
import type { Column } from "../ListTools";
import { Badge, type Tone } from "../ui";
import { formatMoney, fromMinor } from "@/lib/books/money";
import { box, statusOf, type Every, type Line, type Saved, type Status } from "@/lib/quotes";
import { STATUS } from "./quoteBits";
import { blank, day } from "./shared";

// The columns the Quotes, Proposals and Contracts tables share. A proposal and a contract are parts of a quote.

export type Sale = { id: string; status: Saved; lines: Line[]; tax_bp: number; expires_on: string | null; currency: string; paid_at: string | null; /** When the first of two people signed. */ half?: string | null };

export function moneyColumn<T extends Sale>(key: Every, label: string, currency: string, more: Partial<Column<T>> = {}): Column<T> {
  return {
    key,
    label,
    type: "currency",
    currency,
    icon: <Dollar size={13} />,
    get: (q) => Number(fromMinor(box(q.lines, key, q.tax_bp).total, q.currency)) || null,
    render: (q) => {
      const { total } = box(q.lines, key, q.tax_bp);
      return total ? <span className="tabular-nums">{formatMoney(total, q.currency)}{key === "month" ? "/mo" : ""}</span> : blank;
    },
    ...more,
  };
}

/** `signed` is what a signature means for this document. Then whether it's been paid is the quote's business, not the document's. */
export function statusColumn<T extends Sale>(today: string, signed?: string): Column<T> {
  const list = (Object.keys(STATUS) as Status[]).filter((s) => !signed || s !== "unpaid").map((s): [string, Tone] => [signed && s === "signed" ? signed : STATUS[s].label, STATUS[s].tone]);
  const of = (q: T): [string, Tone] => {
    const s = statusOf(q, today);
    return signed && q.status === "signed" ? [signed, STATUS.signed.tone] : [STATUS[s].label, STATUS[s].tone];
  };
  return {
    key: "status",
    label: "Status",
    type: "select",
    icon: <CircleDashed size={13} />,
    options: list.map(([label]) => label),
    tones: Object.fromEntries(list),
    get: (q) => of(q)[0],
    render: (q) => <Badge tone={of(q)[1]}>{of(q)[0]}</Badge>,
  };
}

export const dateColumn = <T,>(key: string, label: string, get: (row: T) => string | null, more: Partial<Column<T>> = {}): Column<T> => ({ key, label, type: "date", icon: <Calendar size={13} />, get, render: (r) => day(get(r)) ?? blank, ...more });
