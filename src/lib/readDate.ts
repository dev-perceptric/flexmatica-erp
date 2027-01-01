// The one place that reads a date a person typed or pasted, as Excel and Google Sheets write them. Pure, so it's tested.

import { dayFirst as settingsDayFirst } from "./format.ts";

const plain = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f.]/g, "").toLowerCase();
const ENGLISH = ["en-US"];
const named = new Map<string, string[][]>();
/** Every month's names, long and short, in English and in the browser's own language. */
function monthNames(locale: string | undefined): string[][] {
  const known = named.get(locale ?? "");
  if (known) return known;
  const names = Array.from({ length: 12 }, (_, m) => [...ENGLISH, locale].flatMap((l) => (["long", "short"] as const).flatMap((month) => {
    const d = new Date(Date.UTC(2025, m, 15));
    return [new Intl.DateTimeFormat(l, { month, timeZone: "UTC" }), new Intl.DateTimeFormat(l, { month, day: "numeric", timeZone: "UTC" })].map((f) => plain(f.formatToParts(d).find((p) => p.type === "month")?.value ?? ""));
  })));
  named.set(locale ?? "", names);
  return names;
}
/** "Mar", "March" or "Sept" as its month. Zero when it's none, or could be two. */
function monthOf(word: string, locale: string | undefined): number {
  const w = plain(word);
  const hits = w.length < 3 ? [] : monthNames(locale).flatMap((names, i) => (names.some((n) => n.length > 2 && !/\d/.test(n) && (n.startsWith(w) || (n.length > 2 && w === `${n}t`))) ? [i + 1] : []));
  return hits.length === 1 ? hits[0]! : 0;
}
const yearOf = (y: string) => (y.length === 4 ? Number(y) : y.length === 2 ? Number(y) + (Number(y) < 70 ? 2000 : 1900) : 0);
function dayOf(y: number, m: number, d: number): string | null {
  const at = new Date(Date.UTC(y, m - 1, d));
  return y >= 1900 && y <= 2200 && at.getUTCMonth() === m - 1 && at.getUTCDate() === d ? at.toISOString().slice(0, 10) : null;
}

const browser = () => (typeof navigator !== "undefined" ? navigator.language : undefined);

/**
 * "2026-03-14", "3/14/2026", "14.03.2026", "Mar 14, 2026" or "14 March 2026" as 2026-03-14. Null when it isn't clearly one day. Where
 * both numbers could be the month, the person's own date order decides (Settings, or the browser's). `locale` is for month names.
 */
export function readDay(text: string, ownDayFirst: boolean = settingsDayFirst(), locale: string | undefined = browser()): string | null {
  const s = text.normalize("NFKC").trim().replace(/\s+/g, " ");
  const iso = /^(\d{4})([-/.])(\d{1,2})\2(\d{1,2})$/.exec(s);
  if (iso) return dayOf(Number(iso[1]), Number(iso[3]), Number(iso[4]));
  const nums = /^(\d{1,2})([-/.]) ?(\d{1,2})\2 ?(\d{2}|\d{4})$/.exec(s);
  if (nums) {
    const [a, b, y] = [Number(nums[1]), Number(nums[3]), yearOf(nums[4]!)];
    // Dots are only used day first.
    const dayFirst = a > 12 || (b <= 12 && (nums[2] === "." || ownDayFirst));
    return dayFirst ? dayOf(y, b, a) : dayOf(y, a, b);
  }
  // A weekday in front says nothing new.
  const words = s.replace(/^\p{L}+\.?,? (?=(\d|\p{L}))/u, (w) => (monthOf(w.replace(/[., ]+$/, ""), locale) ? w : ""));
  const first = /^(\p{L}+)\.?[ -](\d{1,2})(?:st|nd|rd|th)?(?:, ?|[ -])(\d{4}|\d{2})$/u.exec(words);
  const last = /^(\d{1,2})(?:st|nd|rd|th|\.)?[ -](?:(?:of|de) )?(\p{L}+)\.?(?:, ?|[ -])(?:de )?(\d{4}|\d{2})$/u.exec(words);
  const [m, d, y] = first ? [first[1]!, first[2]!, first[3]!] : last ? [last[2]!, last[1]!, last[3]!] : ["", "", ""];
  const month = m ? monthOf(m, locale) : 0;
  return month ? dayOf(yearOf(y), month, Number(d)) : null;
}

const CLOCK = /^(.*?\d)(?:,? |T)(\d{1,2})(?::(\d{2}))?(?::\d{2}(?:\.\d+)?)? ?([ap])?\.?m?\.?$/i;
/** A date with a time, on the person's own clock. Without a time it's the start of that day. */
export function readMoment(text: string, ownDayFirst?: boolean, locale?: string): Date | null {
  const s = text.normalize("NFKC").trim().replace(/\s+/g, " ");
  if (/^\d{4}-\d{2}-\d{2}T.*(Z|[+-]\d{2}:?\d{2})$/i.test(s)) {
    const d = new Date(s);
    return Number.isFinite(d.getTime()) ? d : null;
  }
  const whole = readDay(s, ownDayFirst, locale);
  const c = whole ? null : CLOCK.exec(s);
  const day = whole ?? (c && (c[3] || c[4]) ? readDay(c[1]!, ownDayFirst, locale) : null);
  if (!day) return null;
  const min = Number(c?.[3] ?? 0);
  let h = Number(c?.[2] ?? 0);
  const half = c?.[4]?.toLowerCase();
  if (half ? h < 1 || h > 12 : h > 23) return null;
  if (min > 59) return null;
  if (half) h = (h % 12) + (half === "p" ? 12 : 0);
  return new Date(`${day}T${String(h).padStart(2, "0")}:${String(min).padStart(2, "0")}:00`);
}
