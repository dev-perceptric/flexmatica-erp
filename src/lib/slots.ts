// Open times for a meeting (docs/logic.md, section 9): weekly hours in the host's own time zone across clock changes, days
// off, notice, days ahead, a limit per day, and a gap after every meeting. Pure and without imports, so tests load it.

const MINUTE = 60_000;
const DAY = 86_400_000;
const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
/** Times are offered this far apart, in minutes, or closer for a shorter meeting. */
const STEP = 30;

/** [from, to] in minutes after midnight. */
export type Stretch = [number, number];
export type Rules = {
  timezone: string;
  /** Seven days from Sunday. */
  week: Stretch[][];
  /** Days off, "2026-12-25". */
  off: string[];
  gap: number;
  notice: number;
  ahead: number;
  perDay: number | null;
};
/** A booked meeting: its start, and when its host is free again. */
export type Taken = { start: number; free: number };

const formatters = new Map<string, Intl.DateTimeFormat>();
function formatter(tz: string): Intl.DateTimeFormat {
  const had = formatters.get(tz);
  if (had) return had;
  const made = new Intl.DateTimeFormat("en-US", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit", weekday: "short", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
  formatters.set(tz, made);
  return made;
}

/** The day, weekday and minutes after midnight at an instant, in a time zone. */
export function zoned(at: number, tz: string): { date: string; weekday: number; minutes: number } {
  const p = Object.fromEntries(formatter(tz).formatToParts(new Date(at)).map((x) => [x.type, x.value]));
  return { date: `${p.year}-${p.month}-${p.day}`, weekday: WEEKDAYS.indexOf(p.weekday ?? ""), minutes: Number(p.hour) * 60 + Number(p.minute) };
}

const wall = (date: string, minutes: number) => Date.parse(`${date}T00:00:00Z`) + minutes * MINUTE;
export const addDays = (date: string, n: number) => new Date(wall(date, 0) + n * DAY).toISOString().slice(0, 10);
export const weekdayOf = (date: string) => new Date(wall(date, 0)).getUTCDay();

/** How far a time zone's clock is ahead of UTC at an instant. */
function offset(at: number, tz: string): number {
  const z = zoned(at, tz);
  return wall(z.date, z.minutes) - Math.floor(at / MINUTE) * MINUTE;
}
/** The instant a day and a time on the clock mean in a time zone. */
export function instant(date: string, minutes: number, tz: string): number {
  const w = wall(date, minutes);
  return w - offset(w - offset(w, tz), tz);
}

/** Every open start of a meeting of `minutes`, oldest first. */
export function openSlots(r: Rules, minutes: number, taken: Taken[], now: number): number[] {
  const earliest = now + r.notice * MINUTE;
  const today = zoned(now, r.timezone).date;
  const perDay = new Map<string, number>();
  if (r.perDay !== null) for (const t of taken) perDay.set(zoned(t.start, r.timezone).date, (perDay.get(zoned(t.start, r.timezone).date) ?? 0) + 1);
  const step = Math.min(STEP, minutes);
  const open = new Set<number>();
  for (let i = 0; i <= r.ahead; i++) {
    const date = addDays(today, i);
    if (r.off.includes(date) || (r.perDay !== null && (perDay.get(date) ?? 0) >= r.perDay)) continue;
    const tomorrow = addDays(date, 1);
    const early = r.off.includes(tomorrow) ? undefined : r.week[weekdayOf(tomorrow)]?.[0];
    for (const [from, to] of r.week[weekdayOf(date)] ?? [])
      for (let m = from; m < to; m += step) {
        const start = instant(date, m, r.timezone);
        // Hours to midnight go on where the next day's start at midnight, so a late meeting can run over it.
        const on = to === DAY / MINUTE && early?.[0] === 0;
        const until = on ? instant(tomorrow, early[1], r.timezone) : to === DAY / MINUTE ? instant(tomorrow, 0, r.timezone) : instant(date, to, r.timezone);
        // Clocks are compared as real time: an hour that's skipped or comes twice doesn't shorten or stretch a meeting.
        if (start + minutes * MINUTE > until) continue;
        const free = start + (minutes + r.gap) * MINUTE;
        if (start >= earliest && !taken.some((t) => t.start < free && t.free > start)) open.add(start);
      }
  }
  return [...open].sort((a, b) => a - b);
}

/** Every day from one to another, for a holiday. At most `most` of them, so a typing mistake in the year doesn't make thousands. */
export function daysFrom(from: string, to: string, most = 100): string[] {
  const out: string[] = [];
  for (let d = from; d <= to && out.length <= most; d = addDays(d, 1)) out.push(d);
  return out;
}

/** Why a week can't be saved, naming the weekday, or null. */
export function weekProblem(week: Stretch[][]): { day: number; why: "order" | "overlap" } | null {
  for (const [day, list] of week.entries())
    for (const [i, [from, to]] of list.entries()) {
      if (to <= from) return { day, why: "order" };
      if (i && from <= list[i - 1]![1]) return { day, why: "overlap" };
    }
  return null;
}
