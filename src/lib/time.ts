// Logged time: how it's typed and shown, the periods of a report, and its sums. Pure, for tests.
import { addDays } from "./quotes.ts";

export type Entry = { id: string; project_id: string; task_id: string | null; title: string; user_id: string | null; person: string; day: string; minutes: number; note: string; billable: boolean; created_at: string; edited_at: string | null };
export const ENTRY = "id, project_id, task_id, title, user_id, person, day, minutes, note, billable, created_at, edited_at";
/** A person's time on a project on one day. */
export type DaySum = { day: string; project_id: string; user_id: string | null; person: string; minutes: number; billable: number };
export type Timer = { task_id: string; title: string; number: number | null; key: string | null; project_id: string | null; billable: boolean | null; /** The day it started. */ day: string; /** Every day it counted on, so far. */ days?: string[]; seconds: number; running: boolean };

/** 90 as 1 h 30 min. */
export function timeText(minutes: number): string {
  const n = Math.round(minutes), h = Math.floor(n / 60), m = n % 60;
  return h && m ? `${h.toLocaleString("en-US")} h ${m} min` : h ? `${h.toLocaleString("en-US")} h` : `${m} min`;
}
/** What someone typed as minutes: 1:30, 1h 30m, 90m, 1.5 or 1,5 (hours). Null when it isn't a time. */
export function readTime(text: string): number | null {
  const s = text.trim().toLowerCase().replace(",", ".");
  const clock = /^(\d{1,3}):([0-5]\d)$/.exec(s);
  if (clock) return Number(clock[1]) * 60 + Number(clock[2]);
  const plain = /^(\d{1,3}(?:\.\d+)?|\.\d+)$/.exec(s);
  if (plain) return Math.round(Number(plain[1]) * 60);
  const parts = /^(?:(\d+(?:\.\d+)?)\s*h(?:ours?|rs?)?)?\s*(?:(\d+)\s*m(?:in(?:utes?|s)?)?)?$/.exec(s);
  if (!parts || (parts[1] == null && parts[2] == null)) return null;
  return Math.round(Number(parts[1] ?? 0) * 60) + Number(parts[2] ?? 0);
}
/** Why a typed time can't be logged, or nothing. A timer that counted on several days makes one entry for each. */
export const timeProblem = (minutes: number | null, days = 1) => (minutes == null ? "Write a time like 1:30, 1h 30m or 1.5" : minutes < 1 ? "The shortest time is 1 minute" : minutes > 1440 * days ? (days > 1 ? `${days} days can hold ${24 * days} hours` : "One entry can hold 24 hours") : "");
/** 1:30 for the field. */
export const typed = (minutes: number) => `${Math.floor(minutes / 60)}:${String(minutes % 60).padStart(2, "0")}`;
/** A running clock: 0:07:32. */
export const clock = (seconds: number) => `${Math.floor(seconds / 3600)}:${String(Math.floor(seconds / 60) % 60).padStart(2, "0")}:${String(Math.floor(seconds) % 60).padStart(2, "0")}`;

export type Period = "week" | "last_week" | "month" | "last_month" | "year" | "own";
export const PERIODS: { value: Period; label: string }[] = [
  { value: "week", label: "This week" }, { value: "last_week", label: "Last week" }, { value: "month", label: "This month" }, { value: "last_month", label: "Last month" }, { value: "year", label: "This year" }, { value: "own", label: "Other dates" },
];
/** The first and last day of a period. Weeks start on Monday. */
export function periodOf(p: Exclude<Period, "own">, today: string): { from: string; to: string } {
  const monday = addDays(today, -((new Date(`${today}T12:00:00Z`).getUTCDay() + 6) % 7));
  if (p === "week") return { from: monday, to: addDays(monday, 6) };
  if (p === "last_week") return { from: addDays(monday, -7), to: addDays(monday, -1) };
  if (p === "year") return { from: `${today.slice(0, 4)}-01-01`, to: `${today.slice(0, 4)}-12-31` };
  const first = `${today.slice(0, 7)}-01`;
  if (p === "last_month") { const last = addDays(first, -1); return { from: `${last.slice(0, 7)}-01`, to: last }; }
  return { from: first, to: addDays(`${addDays(first, 31).slice(0, 7)}-01`, -1) };
}

/** Time added up by anything, the most first. */
export function sumBy(rows: DaySum[], key: (r: DaySum) => string): { key: string; minutes: number; billable: number }[] {
  const all = new Map<string, { key: string; minutes: number; billable: number }>();
  for (const r of rows) {
    const k = key(r), at = all.get(k) ?? { key: k, minutes: 0, billable: 0 };
    at.minutes += r.minutes; at.billable += r.billable;
    all.set(k, at);
  }
  return [...all.values()].sort((a, b) => b.minutes - a.minutes);
}
/** The columns of a chart over a period: days up to five weeks, then weeks, then months. */
export function spans(from: string, to: string): { from: string; to: string; by: "day" | "week" | "month" }[] {
  const days = Math.round((Date.parse(to) - Date.parse(from)) / 864e5) + 1;
  const by = days <= 35 ? "day" : days <= 126 ? "week" : "month";
  const out: { from: string; to: string; by: typeof by }[] = [];
  for (let at = from; at <= to && out.length < 400; ) {
    const end = by === "day" ? at : by === "week" ? addDays(at, 6 - ((new Date(`${at}T12:00:00Z`).getUTCDay() + 6) % 7)) : addDays(`${addDays(`${at.slice(0, 7)}-01`, 31).slice(0, 7)}-01`, -1);
    out.push({ from: at, to: end < to ? end : to, by });
    at = addDays(end, 1);
  }
  return out;
}
