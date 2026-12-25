// Dates and numbers, one way everywhere. Screens call these instead of toLocaleString, toLocaleDateString or Intl
// directly (tests/ui-rules.test.ts fails if one does), so the person's Experience settings (date order, 12 or 24 hours,
// number separators, first day of the week) reach every screen. Words stay English: month and day names never change
// language beside US money in the next column. Without a setting it's US English, as it always was.

import { decimalsOf } from "./books/money.ts";

export type DateFormat = "system" | "month" | "day" | "year";
export type TimeFormat = "system" | "12h" | "24h";
export type NumberFormat = "system" | "comma" | "dot" | "space" | "apostrophe";
export type WeekStart = "system" | "monday" | "sunday" | "saturday";
export type FormatPrefs = { date: DateFormat; time: TimeFormat; number: NumberFormat; week: WeekStart };

/** What a person who never opened Experience sees: the app as it always was. */
export const DEFAULT_FORMAT: FormatPrefs = { date: "month", time: "12h", number: "comma", week: "monday" };

export const DATE_FORMATS: DateFormat[] = ["system", "month", "day", "year"];
export const TIME_FORMATS: TimeFormat[] = ["system", "12h", "24h"];
export const NUMBER_FORMATS: NumberFormat[] = ["system", "comma", "dot", "space", "apostrophe"];
export const WEEK_STARTS: WeekStart[] = ["system", "monday", "sunday", "saturday"];

/** Prefs as stored (any shape, maybe old), with anything unknown back to the default. */
export function cleanFormat(raw: Partial<Record<keyof FormatPrefs, unknown>> | null | undefined): FormatPrefs {
  const pick = <T extends string>(v: unknown, all: T[], d: T) => (all.includes(v as T) ? (v as T) : d);
  return {
    date: pick(raw?.date, DATE_FORMATS, DEFAULT_FORMAT.date),
    time: pick(raw?.time, TIME_FORMATS, DEFAULT_FORMAT.time),
    number: pick(raw?.number, NUMBER_FORMATS, DEFAULT_FORMAT.number),
    week: pick(raw?.week, WEEK_STARTS, DEFAULT_FORMAT.week),
  };
}

/** 0 Sunday, 1 Monday, 6 Saturday, like Date.getDay(). */
export type Weekday = 0 | 1 | 6;
export type ResolvedFormat = { order: "month" | "day" | "year"; hour12: boolean; group: string; decimal: string; weekStart: Weekday };

const SAMPLE = new Date(2025, 2, 4, 15, 5);

/** Which comes first in a short date where `locale` is spoken: "month" (US), "day" (UK) or "year" (Japan, Sweden). */
export function dateOrderOf(locale: string | undefined): ResolvedFormat["order"] {
  try {
    const first = new Intl.DateTimeFormat(locale, { year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(SAMPLE).find((p) => p.type === "year" || p.type === "month" || p.type === "day");
    return first?.type === "year" ? "year" : first?.type === "day" ? "day" : "month";
  } catch {
    return "month";
  }
}

/** Whether `locale` reads the clock in 12 hours. */
export function hour12Of(locale: string | undefined): boolean {
  try {
    const o = new Intl.DateTimeFormat(locale, { hour: "numeric" }).resolvedOptions();
    return o.hourCycle ? o.hourCycle === "h11" || o.hourCycle === "h12" : Boolean(o.hour12);
  } catch {
    return true;
  }
}

/** The thousands and decimal marks of `locale`. A space group becomes a no-break space, so a number never splits. */
export function separatorsOf(locale: string | undefined): { group: string; decimal: string } {
  try {
    const parts = new Intl.NumberFormat(locale, { useGrouping: true }).formatToParts(1234567.5);
    const group = parts.find((p) => p.type === "group")?.value ?? ",";
    const decimal = parts.find((p) => p.type === "decimal")?.value ?? ".";
    return { group: /\s/.test(group) ? " " : group, decimal };
  } catch {
    return { group: ",", decimal: "." };
  }
}

// Where the week starts on Sunday or Saturday; the rest of the world starts on Monday. Used when the browser can't say.
const SUNDAY = new Set(["US", "CA", "MX", "BR", "JP", "KR", "TW", "HK", "IL", "IN", "PH", "ZA", "AU", "SA", "PE", "CO", "VE", "GT", "PR", "DO", "TH", "ID", "KE", "PK", "SG"]);
const SATURDAY = new Set(["AE", "AF", "BH", "DJ", "DZ", "EG", "IQ", "IR", "JO", "KW", "LY", "OM", "QA", "SD", "SY"]);

/** The first day of the week where `locale` is spoken. */
export function weekStartOf(locale: string | undefined): Weekday {
  try {
    const l = new Intl.Locale(locale ?? "en-US") as Intl.Locale & { getWeekInfo?: () => { firstDay: number }; weekInfo?: { firstDay: number } };
    const first = l.getWeekInfo?.().firstDay ?? l.weekInfo?.firstDay;
    if (first === 7) return 0;
    if (first === 6) return 6;
    if (first === 1) return 1;
    const region = l.maximize().region ?? "";
    return SUNDAY.has(region) ? 0 : SATURDAY.has(region) ? 6 : 1;
  } catch {
    return 1;
  }
}

const SEPARATORS: Record<Exclude<NumberFormat, "system">, { group: string; decimal: string }> = {
  comma: { group: ",", decimal: "." },
  dot: { group: ".", decimal: "," },
  space: { group: " ", decimal: "," },
  apostrophe: { group: "’", decimal: "." },
};
const WEEK: Record<Exclude<WeekStart, "system">, Weekday> = { monday: 1, sunday: 0, saturday: 6 };

/** The settings turned into marks and orders, with "system" read from `locale` (the browser's language). */
export function resolveFormat(p: FormatPrefs, locale?: string): ResolvedFormat {
  return {
    order: p.date === "system" ? dateOrderOf(locale) : p.date,
    hour12: p.time === "system" ? hour12Of(locale) : p.time === "12h",
    ...(p.number === "system" ? separatorsOf(locale) : SEPARATORS[p.number]),
    weekStart: p.week === "system" ? weekStartOf(locale) : WEEK[p.week],
  };
}

const browserLocale = () => (typeof navigator !== "undefined" ? navigator.language : undefined);
let current: FormatPrefs = DEFAULT_FORMAT;
let resolved: ResolvedFormat = resolveFormat(DEFAULT_FORMAT, "en-US");

/** Use these settings from now on. The app calls it when the person's Experience settings load or change. */
export function setFormatPrefs(p: FormatPrefs, locale: string | undefined = browserLocale()) {
  current = p;
  resolved = resolveFormat(p, locale);
}
/** The settings in use. */
export const formatPrefs = () => current;
/** The first day of the week in use, 0 Sunday to 6 Saturday. */
export const firstDayOfWeek = (): Weekday => resolved.weekStart;
/** Whether a typed "4/3" means 4 March (day first) rather than April 3. */
export const dayFirst = () => resolved.order === "day";

// ---- Dates ----

type When = string | number | Date | null | undefined;
const asDate = (v: When) => (v == null || v === "" ? null : v instanceof Date ? v : new Date(v));
const pad = (n: number) => String(n).padStart(2, "0");

/** A date in the settings' order. Year first is always the whole "2025-03-04"; month and day names stay English. */
function fmt(v: When, o: Intl.DateTimeFormatOptions, empty = "—", r: ResolvedFormat = resolved) {
  const d = asDate(v);
  if (!d || Number.isNaN(d.getTime())) return empty;
  const opts: Intl.DateTimeFormatOptions = o.hour ? { ...o, hour12: r.hour12, ...(r.hour12 ? {} : { hour: "2-digit", minute: o.minute ?? "2-digit" }) } : o;
  if (r.order === "year" && o.day && o.month) {
    const day = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
    const wd = o.weekday ? `${d.toLocaleString("en-US", { weekday: o.weekday })}, ` : "";
    const time = o.hour ? `, ${d.toLocaleString("en-US", { hour: opts.hour, minute: opts.minute, hour12: r.hour12 })}` : "";
    return `${wd}${day}${time}`;
  }
  return d.toLocaleString(r.order === "day" ? "en-GB" : "en-US", opts);
}

/** "Mar 4", or "Mar 4, 2025" when it's not this year (or `year` is set). "4 Mar" day first, "2025-03-04" year first. */
export function fmtDate(v: When, opts: { year?: boolean; weekday?: "short" | "long"; month?: "short" | "long" } = {}) {
  const d = asDate(v);
  const year = opts.year ?? (d ? d.getFullYear() !== new Date().getFullYear() : false);
  return fmt(v, { month: opts.month ?? "short", day: "numeric", ...(year ? { year: "numeric" } : {}), ...(opts.weekday ? { weekday: opts.weekday } : {}) });
}

/** "3:05 PM", or "3 PM" on the hour; "15:05" and "15:00" in 24 hours. */
export function fmtTime(v: When) {
  const d = asDate(v);
  return fmt(v, { hour: "numeric", ...(d && d.getMinutes() === 0 && resolved.hour12 ? {} : { minute: "2-digit" }) });
}

/** "Tue, Mar 4, 3:05 PM". */
/** A calendar day ("2026-12-10") in the settings' order, read as that day wherever the browser is. */
export function fmtDay(day: string | null | undefined, opts: { year?: boolean } = {}) {
  if (!day) return "—";
  const [y, m, d] = day.slice(0, DAY_LEN).split("-").map(Number);
  return fmtDate(new Date(y, m - 1, d), opts);
}
const DAY_LEN = 10;

export function fmtDateTime(v: When, opts: { weekday?: boolean; year?: boolean } = {}) {
  return fmt(v, { ...(opts.weekday === false ? {} : { weekday: "short" }), month: "short", day: "numeric", ...(opts.year ? { year: "numeric" } : {}), hour: "numeric", minute: "2-digit" });
}

/** Any other date shape: fmtParts(d, { month: "long", year: "numeric" }) is "March 2025". */
export const fmtParts = (v: When, o: Intl.DateTimeFormatOptions) => fmt(v, o);

/** The week's day names from the first day in use: ["Mon", ... "Sun"], or "min" ["Mo", ...]. */
export function weekdayNames(style: "short" | "min" = "short", start: Weekday = resolved.weekStart): string[] {
  const names = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].map((n) => (style === "min" ? n.slice(0, 2) : n));
  return Array.from({ length: 7 }, (_, i) => names[(start + i) % 7]!);
}

// ---- Numbers ----

/** US marks swapped for the ones in use, in one pass so "," and "." never trade twice. */
const marks = (s: string, r: ResolvedFormat = resolved) => (r.group === "," && r.decimal === "." ? s : s.replace(/[,.]/g, (c) => (c === "," ? r.group : r.decimal)));

/** "12,480" ("12.480", "12 480" or "12’480" in the other number formats). */
export const fmtNum = (n: number | null | undefined, digits?: number) => marks((n ?? 0).toLocaleString("en-US", digits == null ? undefined : { maximumFractionDigits: digits }));

/** "$12,480", whole dollars unless `cents`. */
export const fmtMoney = (n: number | null | undefined, currency = "USD", cents = false) =>
  marks((n ?? 0).toLocaleString("en-US", { style: "currency", currency, maximumFractionDigits: cents ? 2 : 0, minimumFractionDigits: cents ? 2 : 0 }));

/** A short amount for tight spots like Pulse: "$12k", "€1.2M". */
export const fmtMoneyShort = (n: number | null | undefined, currency = "USD") =>
  marks((n ?? 0).toLocaleString("en-US", { style: "currency", currency, notation: "compact", maximumFractionDigits: 1 }));

/** A Books amount in minor units with its currency: 123450 USD → "$1,234.50" (docs/accounting-plan.md). */
export const fmtAmount = (minor: number | null | undefined, currency = "USD") => {
  const d = decimalsOf(currency);
  return marks(((minor ?? 0) / 10 ** d).toLocaleString("en-US", { style: "currency", currency: currency.toUpperCase(), minimumFractionDigits: d, maximumFractionDigits: d }));
};

/** For the Experience page's examples: a date, time or number as these settings would show it. */
export function sample(p: FormatPrefs, what: "date" | "time" | "number" | "week", locale: string | undefined = browserLocale()) {
  const r = resolveFormat(p, locale);
  if (what === "week") return ["Sunday", "Monday", "", "", "", "", "Saturday"][r.weekStart]!;
  if (what === "number") return marks((1234.56).toLocaleString("en-US", { maximumFractionDigits: 2 }), r);
  if (what === "time") return fmt(SAMPLE, { hour: "numeric", minute: "2-digit" }, "", r);
  return fmt(SAMPLE, { month: "short", day: "numeric", year: "numeric" }, "", r);
}
