import type { Cell } from "./cellNav.ts";
import { parseInput, type FieldConfig, type FieldType, type FieldValue } from "./fieldTypes.ts";

// Copy and paste between list cells, like a spreadsheet. Clipboard text is tab-separated, the way Google Sheets and
// Excel copy it, so cells move both ways between Flexmatica and a spreadsheet. Pure, so it's tested.

/** Rows of cells as tab-separated text. A cell with a tab, newline or quote is quoted. */
export function toTsv(grid: string[][]): string {
  const cell = (s: string) => (/[\t\n\r"]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s);
  return grid.map((r) => r.map(cell).join("\t")).join("\n");
}

/** Tab-separated text as rows of cells. Handles quoted cells with tabs or line breaks, and a trailing newline. */
export function parseTsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  const s = text.replace(/\r\n?/g, "\n");
  for (let i = 0; i < s.length; i++) {
    const ch = s[i]!;
    if (quoted) {
      if (ch === '"' && s[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (ch === '"') quoted = false;
      else cell += ch;
    } else if (ch === '"' && cell === "") quoted = true;
    else if (ch === "\t") {
      row.push(cell);
      cell = "";
    } else if (ch === "\n") {
      row.push(cell);
      rows.push(row);
      row = [];
      cell = "";
    } else cell += ch;
  }
  if (cell !== "" || row.length) {
    row.push(cell);
    rows.push(row);
  }
  return rows;
}

/** The rows and columns between two cells, in table order. */
export function cellRange(rows: string[], cols: string[], a: Cell, b: Cell): { rows: string[]; cols: string[] } {
  const r = [rows.indexOf(a.row), rows.indexOf(b.row)].sort((x, y) => x - y);
  const c = [cols.indexOf(a.col), cols.indexOf(b.col)].sort((x, y) => x - y);
  if (r[0]! < 0 || c[0]! < 0) return { rows: [], cols: [] };
  return { rows: rows.slice(r[0], r[1]! + 1), cols: cols.slice(c[0], c[1]! + 1) };
}

/**
 * Where pasted cells land. A block pastes from the top-left of the selection, cut at the table's edge. One copied
 * value pasted over a selection of several cells fills all of them.
 */
export function pastePlan(rows: string[], cols: string[], start: Cell, grid: string[][], range?: { rows: string[]; cols: string[] }): (Cell & { text: string })[] {
  if (!grid.length) return [];
  const single = grid.length === 1 && grid[0]!.length === 1;
  if (single && range && range.rows.length * range.cols.length > 1) return range.rows.flatMap((row) => range.cols.map((col) => ({ row, col, text: grid[0]![0]! })));
  const top = range?.rows.length ? range.rows[0]! : start.row;
  const left = range?.cols.length ? range.cols[0]! : start.col;
  const r0 = rows.indexOf(top);
  const c0 = cols.indexOf(left);
  if (r0 < 0 || c0 < 0) return [];
  const out: (Cell & { text: string })[] = [];
  grid.forEach((line, i) =>
    line.forEach((text, j) => {
      const row = rows[r0 + i];
      const col = cols[c0 + j];
      if (row && col) out.push({ row, col, text });
    }),
  );
  return out;
}

/** What other apps call the columns here, by the key a new record knows them by. The first one the list has is taken. */
const ALSO: Record<string, string[]> = {
  name: ["name"], "full name": ["name"], company: ["company", "name"], "company name": ["company", "name"], client: ["company", "name"], "client name": ["company", "name"], account: ["company", "name"], "account name": ["company", "name"], organization: ["company", "name"], organisation: ["company", "name"],
  website: ["domain"], domain: ["domain"], url: ["domain"], site: ["domain"], web: ["domain"], "web site": ["domain"], "website url": ["domain"], "company domain": ["domain"],
  email: ["email"], "e-mail": ["email"], "email address": ["email"], mail: ["email"], phone: ["phone"], "phone number": ["phone"], telephone: ["phone"], tel: ["phone"], mobile: ["phone"], "job title": ["title"], title: ["title"], role: ["title"], position: ["title"],
};
/**
 * Which column each pasted one is, when the first row is a header: two of its cells name columns, or it's one column
 * named like the record's name. Null when it's no header. A column nobody knows is -1.
 */
export function readHeader(grid: string[][], cols: { label: string; fresh: string | null; first?: boolean }[]): number[] | null {
  const head = grid[0]?.map((x) => x.trim().toLowerCase().replace(/[:*]$/, "").trim());
  if (!head || grid.length < 2) return null;
  const used = new Set<number>();
  const take = (i: number) => (i < 0 || used.has(i) ? -1 : (used.add(i), i));
  const at = head.map((x) => (x ? take(cols.findIndex((c) => c.label.toLowerCase() === x)) : -1));
  head.forEach((x, j) => {
    for (const key of at[j]! < 0 && Object.hasOwn(ALSO, x) ? ALSO[x]! : []) if (at[j]! < 0) at[j] = take(cols.findIndex((c) => c.fresh === key));
  });
  const known = at.filter((i) => i >= 0);
  return known.length > 1 || (head.length === 1 && known.length === 1 && cols[known[0]!]!.first) ? at : null;
}

export type PasteTarget = { type: FieldType; options?: string[]; people?: { value: string; label: string }[]; config?: FieldConfig | null; /** A column with rules of its own, like a website. */ read?: (text: string) => FieldValue | undefined };

/** Pasted text as a cell's value. Undefined means it doesn't fit, and that cell is left as it was. */
export function textToValue(t: PasteTarget, raw: string): FieldValue | undefined {
  const s = raw.trim();
  if (!s) return null;
  if (t.read) return t.read(s);
  const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();
  if (t.type === "select") return t.options?.find((o) => same(o, s));
  if (t.type === "multi_select") {
    const picked = s.split(/\s*[,;]\s*/).map((x) => t.options?.find((o) => same(o, x)));
    return picked.every(Boolean) ? (picked as string[]) : undefined;
  }
  if (t.type === "user") return t.people?.find((p) => same(p.label, s) || same(p.value, s))?.value;
  if (t.type === "text" || t.type === "long_text" || t.type === "rich_text" || t.type === "address") return s;
  return parseInput(t.type, s, t.config);
}

/** A cell's value as text for the clipboard. */
export function valueToText(v: unknown): string {
  if (v == null) return "";
  if (Array.isArray(v)) return v.map(valueToText).join(", ");
  if (typeof v === "boolean") return v ? "Yes" : "No";
  if (typeof v === "object") return JSON.stringify(v);
  // 12.345 alone could be twelve thousand somewhere else, so it goes out as 12.3450.
  if (typeof v === "number" && /^-?\d{1,3}\.\d{3}$/.test(String(v))) return `${v}0`;
  return String(v);
}

/** A cell that takes another cell's value, for fill down and the fill handle (the Sheet view, 197). */
export type FillMove = Cell & { from: Cell };
type Range = { rows: string[]; cols: string[] };

/**
 * Fill down (Ctrl+D), as spreadsheets do: in a selection of several rows each column takes its top cell's value;
 * with one row picked, each cell takes the one above it.
 */
export function fillDownPlan(rows: string[], range: Range): FillMove[] {
  const top = range.rows[0];
  if (!top) return [];
  if (range.rows.length > 1) return range.rows.slice(1).flatMap((row) => range.cols.map((col) => ({ row, col, from: { row: top, col } })));
  const above = rows[rows.indexOf(top) - 1];
  return above ? range.cols.map((col) => ({ row: top, col, from: { row: above, col } })) : [];
}

/** Dragging the fill handle from a selection down to a row: the selected rows repeat, in order, down to that row. */
export function fillPlan(rows: string[], range: Range, toRow: string): FillMove[] {
  const last = range.rows[range.rows.length - 1];
  const end = rows.indexOf(toRow);
  const from = last ? rows.indexOf(last) : -1;
  if (from < 0 || end <= from) return [];
  return rows.slice(from + 1, end + 1).flatMap((row, i) => {
    const source = range.rows[i % range.rows.length]!;
    return range.cols.map((col) => ({ row, col, from: { row: source, col } }));
  });
}
