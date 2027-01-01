import assert from "node:assert/strict";
import { test } from "node:test";
import { eventIcs, googleLink } from "../src/lib/ics.ts";
import { slugFrom, slugOk } from "../src/lib/meetings.ts";
import { addDays, daysFrom, instant, openSlots, weekProblem, zoned, type Rules, type Stretch } from "../src/lib/slots.ts";

const NY = "America/New_York";
const MIN = 60_000;
const nine: Stretch[] = [[540, 1020]];
const rules = (x: Partial<Rules> = {}): Rules => ({ timezone: NY, week: [[], nine, nine, nine, nine, nine, []], off: [], gap: 0, notice: 0, ahead: 0, perDay: null, ...x });
const ny = (local: string) => Date.parse(`${local}-05:00`);
// Monday 14 December 2026, 8:00 in New York.
const NOW = ny("2026-12-14T08:00:00");
const clock = (list: number[], tz = NY) => list.map((s) => { const m = zoned(s, tz).minutes; return `${Math.floor(m / 60)}:${String(m % 60).padStart(2, "0")}`; });

test("a day's times sit inside the hours, and the last one still fits", () => {
  const s = openSlots(rules(), 30, [], NOW);
  assert.equal(s.length, 16);
  assert.deepEqual([s[0], s.at(-1)], [ny("2026-12-14T09:00:00"), ny("2026-12-14T16:30:00")]);
  assert.equal(clock(openSlots(rules(), 90, [], NOW)).at(-1), "15:30");
  assert.equal(openSlots(rules(), 15, [], NOW).length, 32);
});

test("each weekday has its own hours, with a break, and days off are closed", () => {
  const week: Stretch[][] = [[], [[540, 720], [780, 900]], [[600, 660]], [], [], [], []];
  const s = openSlots(rules({ week, ahead: 3 }), 60, [], NOW);
  assert.deepEqual(clock(s), ["9:00", "9:30", "10:00", "10:30", "11:00", "13:00", "13:30", "14:00", "10:00"]);
  assert.deepEqual(clock(openSlots(rules({ week, ahead: 3, off: ["2026-12-14"] }), 60, [], NOW)), ["10:00"]);
});

test("notice, the booking window and the daily limit", () => {
  assert.equal(clock(openSlots(rules({ notice: 240 }), 30, [], NOW))[0], "12:00");
  const days = (r: Rules) => [...new Set(openSlots(r, 30, [], NOW).map((x) => zoned(x, NY).date))];
  assert.deepEqual(days(rules({ ahead: 7 })), ["2026-12-14", "2026-12-15", "2026-12-16", "2026-12-17", "2026-12-18", "2026-12-21"]);
  const taken = [{ start: ny("2026-12-14T09:00:00"), free: ny("2026-12-14T09:30:00") }];
  assert.equal(openSlots(rules({ perDay: 1 }), 30, taken, NOW).length, 0);
  assert.equal(openSlots(rules({ perDay: 2 }), 30, taken, NOW).length, 15);
});

test("a gap follows every meeting, the booked one and the new one", () => {
  const taken = [{ start: ny("2026-12-14T11:00:00"), free: ny("2026-12-14T11:45:00") }];
  const open = clock(openSlots(rules({ gap: 15 }), 30, taken, NOW));
  assert.ok(open.includes("10:00"));
  for (const t of ["10:30", "11:00", "11:30"]) assert.ok(!open.includes(t), t);
  assert.ok(open.includes("12:00"));
});

test("hours hold when the clocks change, and no time is offered twice", () => {
  const wide: Stretch[][] = Array.from({ length: 7 }, () => [[0, 360]]);
  for (const [day, tz] of [["2027-03-14", NY], ["2026-11-01", NY], ["2027-03-28", "Europe/London"], ["2026-10-25", "Europe/London"]] as const) {
    const now = instant(addDays(day, -1), 720, tz);
    const s = openSlots(rules({ timezone: tz, week: wide, ahead: 2 }), 30, [], now);
    assert.equal(new Set(s).size, s.length);
    assert.ok(s.includes(instant(day, 300, tz)), day);
    assert.equal(zoned(instant(day, 300, tz), tz).minutes, 300, "five in the morning is still five");
  }
  // Nine in New York before and after the change, as London sees it.
  assert.equal(instant("2027-03-12", 540, NY), Date.parse("2027-03-12T14:00:00Z"));
  assert.equal(instant("2027-03-15", 540, NY), Date.parse("2027-03-15T13:00:00Z"));
});

test("a visitor far away gets the same moments on their own clock and day", () => {
  const s = openSlots(rules(), 30, [], NOW);
  assert.equal(clock(s, "Asia/Kolkata")[0], "19:30");
  assert.equal(zoned(s.at(-1)!, "Pacific/Auckland").date, "2026-12-15");
});

test("a week that can't be is named", () => {
  assert.equal(weekProblem([[], nine, [], [], [], [], []]), null);
  assert.deepEqual(weekProblem([[], [[600, 600]], [], [], [], [], []]), { day: 1, why: "order" });
  assert.deepEqual(weekProblem([[], [], [[540, 720], [700, 900]], [], [], [], []]), { day: 2, why: "overlap" });
});

test("the calendar file escapes, folds and says when it's cancelled", () => {
  const e = { uid: "a@flexmatica", title: "Intro, call; with Søren & Co", start: "2026-12-14T14:00:00.000Z", end: "2026-12-14T14:30:00.000Z", where: "", notes: `Line\n${"é".repeat(80)}`, sequence: 2 };
  const ics = eventIcs(e, "2026-12-01T00:00:00Z");
  assert.match(ics, /DTSTART:20261214T140000Z\r\nDTEND:20261214T143000Z\r\nSUMMARY:Intro\\, call\\; with Søren & Co\r\nSTATUS:CONFIRMED/);
  assert.ok(ics.split("\r\n").every((l) => new TextEncoder().encode(l).length <= 75));
  assert.ok(ics.replaceAll("\r\n ", "").includes(`Line\\n${"é".repeat(80)}`));
  assert.match(eventIcs({ ...e, cancelled: true }), /STATUS:CANCELLED/);
  assert.equal(new URL(googleLink(e)).searchParams.get("dates"), "20261214T140000Z/20261214T143000Z");
  assert.ok(Date.UTC(2026, 11, 14, 14) + 30 * MIN === Date.parse(e.end));
});

test("a link's name", () => {
  assert.equal(slugFrom("Café Søren: Intro Call!"), "cafe-s-ren-intro-call-");
  assert.ok(slugOk("agency-a"));
  for (const bad of ["m", "ab", "-ab", "ab-", "A b", ""]) assert.ok(!slugOk(bad), bad);
});

test("a late evening goes on after midnight, unless the next day is off", () => {
  // Monday 8 PM to midnight, Tuesday midnight to 2 AM.
  const week: Stretch[][] = [[], [[1200, 1440]], [[0, 120]], [], [], [], []];
  const s = clock(openSlots(rules({ week, ahead: 1 }), 60, [], NOW));
  assert.deepEqual(s.slice(-6), ["22:30", "23:00", "23:30", "0:00", "0:30", "1:00"]);
  assert.deepEqual(clock(openSlots(rules({ week, ahead: 1, off: ["2026-12-15"] }), 60, [], NOW)).at(-1), "23:00");
  const later: Stretch[][] = [[], [[1200, 1440]], [[30, 120]], [], [], [], []];
  assert.ok(!clock(openSlots(rules({ week: later, ahead: 1 }), 60, [], NOW)).includes("23:30"), "closed at midnight");
  // Never past where the next morning's hours end.
  const short: Stretch[][] = [[], [[1200, 1440]], [[0, 30]], [], [], [], []];
  assert.deepEqual(clock(openSlots(rules({ week: short, ahead: 1 }), 90, [], NOW)).at(-1), "23:00");
});

test("a meeting over the night the clocks change lasts its full length inside the hours", () => {
  // Saturday 8 PM to midnight, Sunday midnight to 3 AM. In March 2 AM doesn't exist, in November 1 AM comes twice.
  const week: Stretch[][] = [[[0, 180]], [], [], [], [], [], [[1200, 1440]]];
  for (const [saturday, sunday] of [["2027-03-13", "2027-03-14"], ["2026-10-31", "2026-11-01"]] as const) {
    const now = instant(saturday, 720, NY);
    const s = openSlots(rules({ week, ahead: 1 }), 90, [], now);
    const end = instant(sunday, 180, NY);
    assert.ok(s.includes(instant(saturday, 1410, NY)), `11:30 PM before ${sunday}`);
    assert.ok(s.every((x) => x + 90 * MIN <= end), sunday);
    assert.equal(new Set(s).size, s.length);
  }
  // Two real hours on the short night: the last 90 minutes start at 12:30.
  const spring = openSlots(rules({ week, ahead: 1 }), 90, [], instant("2027-03-13", 720, NY));
  assert.equal(clock(spring).at(-1), "0:30");
});

test("a holiday is every day from its first to its last", () => {
  assert.deepEqual(daysFrom("2026-12-30", "2027-01-02"), ["2026-12-30", "2026-12-31", "2027-01-01", "2027-01-02"]);
  assert.deepEqual(daysFrom("2026-12-30", "2026-12-30"), ["2026-12-30"]);
  assert.equal(daysFrom("2026-12-30", "2926-12-30", 100).length, 101, "a wrong year is too many, not thousands");
});
