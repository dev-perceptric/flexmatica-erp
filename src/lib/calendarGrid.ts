// The days a month calendar shows: whole weeks from the first day of the week (Monday unless the person picked
// another in Settings > Experience), covering every day of the month. Pure, for tests.

/** Weeks of days for a month (`m` is 0 to 11), each starting on `weekStart` (0 Sunday, 1 Monday, 6 Saturday). */
export function monthGrid(y: number, m: number, weekStart = 1): Date[][] {
  const first = new Date(y, m, 1);
  const start = new Date(y, m, 1 - ((first.getDay() - weekStart + 7) % 7));
  const last = new Date(y, m + 1, 0);
  const weeks: Date[][] = [];
  for (let d = start; d <= last || weeks.length === 0 || weeks[weeks.length - 1]!.length < 7; ) {
    if (!weeks.length || weeks[weeks.length - 1]!.length === 7) {
      if (d > last) break;
      weeks.push([]);
    }
    weeks[weeks.length - 1]!.push(d);
    d = new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1);
  }
  return weeks;
}

/** Whether a stored date ("2026-10-16" or a full time) falls on this day, in the viewer's time zone. */
export function sameDay(v: unknown, d: Date): boolean {
  if (v === null || v === undefined || v === "") return false;
  const s = String(v);
  const t = /^\d{4}-\d{2}-\d{2}$/.test(s) ? new Date(`${s}T00:00:00`) : new Date(s);
  return Number.isFinite(t.getTime()) && t.getFullYear() === d.getFullYear() && t.getMonth() === d.getMonth() && t.getDate() === d.getDate();
}

/** A day as "2026-11-07", in the viewer's time zone. */
export const isoDay = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

/** "2026-11-07" as a local date at noon, so moving by days never trips over a clock change. */
export function dayOf(s: string | null | undefined): Date | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(s ?? "");
  if (!m) return null;
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), 12);
  return d.getMonth() === Number(m[2]) - 1 ? d : null;
}

/** The day `n` days after `d`. */
export const addDays = (d: Date, n: number) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n, 12);

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
const real = (y: number, m: number, d: number) => {
  const t = new Date(y, m, d, 12);
  return t.getFullYear() === y && t.getMonth() === m && t.getDate() === d ? isoDay(t) : null;
};

/**
 * A day typed into a date picker, as "2026-11-07", or null when it isn't one. Takes "2026-11-12", "11/12",
 * "11/12/2027" (US order, or day first with `dayFirst`), "Nov 12", "12 November 2027", "today", "tomorrow" and "yesterday". Without a year it's this year.
 */
export function parseDay(text: string, today = new Date(), dayFirst = false): string | null {
  const s = text.trim().toLowerCase().replace(/,/g, " ").replace(/\s+/g, " ");
  if (!s) return null;
  const words: Record<string, number> = { today: 0, tomorrow: 1, yesterday: -1 };
  if (s in words) return isoDay(addDays(today, words[s]!));
  const y0 = today.getFullYear();
  const year = (v: string | undefined) => (v === undefined ? y0 : v.length === 2 ? 2000 + Number(v) : Number(v));
  let m = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(s);
  if (m) return real(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  m = /^(\d{1,2})[/.](\d{1,2})(?:[/.](\d{2}|\d{4}))?$/.exec(s);
  if (m) return dayFirst ? real(year(m[3]), Number(m[2]) - 1, Number(m[1])) : real(year(m[3]), Number(m[1]) - 1, Number(m[2]));
  const month = (w: string) => (w.length >= 3 ? MONTHS.findIndex((x) => w.startsWith(x)) : -1);
  m = /^([a-z]+)\.? (\d{1,2})(?:st|nd|rd|th)?(?: (\d{4}))?$/.exec(s);
  if (m && month(m[1]!) >= 0) return real(year(m[3]), month(m[1]!), Number(m[2]));
  m = /^(\d{1,2})(?:st|nd|rd|th)? ([a-z]+)\.?(?: (\d{4}))?$/.exec(s);
  if (m && month(m[2]!) >= 0) return real(year(m[3]), month(m[2]!), Number(m[1]));
  return null;
}
