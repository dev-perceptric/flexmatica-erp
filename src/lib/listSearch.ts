// The search box on every list (Companies, People, Opportunities, Contracts and the rest): a row matches when every
// word typed is somewhere in its columns, in any order and any letter case. Pure, so it's tested on its own.

type Searchable<T> = { get: (row: T) => unknown; many?: (row: T) => unknown[] };

/** A row's words: every column's value, related values too, in lower case. */
export function rowText<T>(columns: Searchable<T>[], row: T): string {
  const parts: string[] = [];
  const add = (v: unknown) => {
    if (v == null || v === "") return;
    if (Array.isArray(v)) v.forEach(add);
    else if (typeof v === "object") parts.push(JSON.stringify(v));
    else parts.push(String(v));
  };
  for (const c of columns) {
    try {
      add(c.get(row));
      if (c.many) add(c.many(row));
    } catch {
      // A column that can't read this row adds nothing.
    }
  }
  return parts.join(" ").toLowerCase();
}

/** Rows with every word of `search` somewhere in their columns. No words keeps every row. */
export function searchRows<T>(rows: T[], columns: Searchable<T>[], search: string | undefined): T[] {
  const words = (search ?? "").toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return rows;
  return rows.filter((r) => {
    const t = rowText(columns, r);
    return words.every((w) => t.includes(w));
  });
}
