/** Everything is sent as text, so no cent is lost. A percentage is a fraction: 0.25 is 25%. */
export type ValueKind = 'text' | 'money' | 'unitCost' | 'quantity' | 'percent' | 'day' | 'month'
export type Figure = { key: string; label: string; kind: ValueKind; value: string | null }
export type Column = { key: string; label: string; kind: ValueKind }
export type ReportRow = { id: string; href?: string; values: Record<string, string | null> }
export type Note = { text: string; link?: { href: string; label: string } }

export type Report = {
  currency: string
  /** The main numbers. They cover every row, also the ones that are not sent. */
  figures: Figure[]
  columns: Column[]
  rows: ReportRow[]
  /** How many rows there are. A page shows the first ones, the CSV file has all of them. */
  total: number
  /** What the numbers leave out, so nobody has to guess. */
  notes: Note[]
}

export type AttentionItem = { id: 'overdueInvoices' | 'billsDue' | 'lowStock' | 'approvals'; count: number; amount: string | null }
export type Attention = { currency: string | null; items: AttentionItem[] }
