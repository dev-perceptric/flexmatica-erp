// The search box on every list (Companies, People, Opportunities, Contracts and the rest): a row matches when every
// word typed is somewhere in its columns, in any order and any letter case, with or without accents. A phone number is
// found however it's written. Pure, so it's tested on its own.

type Searchable<T> = { get: (row: T) => unknown; many?: (row: T) => unknown[] };

const fold = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
/** Only digits and what people put between them, and enough of them to be a phone number. */
const PHONE = /^\+?[\d\s().\/-]+$/;
const digits = (s: string) => s.replace(/\D/g, "");

/** Every value of a row's columns, related values too. */
function rowValues<T>(columns: Searchable<T>[], row: T): string[] {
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
  return parts;
}
/** A row's words, in lower case and without accents. */
export const rowText = <T>(columns: Searchable<T>[], row: T): string => fold(rowValues(columns, row).join(" "));

/** Rows with every word of `search` somewhere in their columns. No words keeps every row. */
export function searchRows<T>(rows: T[], columns: Searchable<T>[], search: string | undefined): T[] {
  const words = fold(search ?? "").split(/\s+/).filter(Boolean);
  if (!words.length) return rows;
  const typed = (search ?? "").trim();
  // Without the 0 or 00 that's only dialed: 020 7946 0018 is +44 20 7946 0018.
  const number = PHONE.test(typed) && digits(typed).length >= 5 ? digits(typed).replace(/^0{1,2}/, "") : "";
  return rows.filter((r) => {
    const values = rowValues(columns, r);
    const t = fold(values.join(" "));
    return words.every((w) => t.includes(w)) || (number !== "" && values.some((v) => v.split(",").some((one) => PHONE.test(one.trim()) && digits(one).length >= 7 && digits(one).includes(number))));
  });
}
