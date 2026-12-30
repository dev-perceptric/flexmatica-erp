// Dates on a timeline: whole days as numbers, what links between tasks ask of them, and what moves along when one is dragged. Pure, for tests.

export type Span = { start: number | null; end: number | null };
export type TieKind = "blocks" | "starts" | "finishes";
export type Tie = { id: string; a: string; b: string; kind: TieKind };

const MS = 86_400_000;
/** "2026-11-07" as a day number, the same everywhere on earth. */
export const toDay = (iso: string | null | undefined): number | null => {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso ?? "");
  return m ? Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])) / MS : null;
};
export const fromDay = (n: number | null): string | null => (n === null ? null : new Date(n * MS).toISOString().slice(0, 10));
/** 0 for Sunday to 6 for Saturday. Day 0 was a Thursday. */
export const weekdayOf = (n: number) => (((n + 4) % 7) + 7) % 7;

/** The room a link leaves, in days: below zero, its dates don't fit. Null when a date it needs isn't there. */
export function room(kind: TieKind, a: Span, b: Span): number | null {
  if (kind === "blocks") return a.end === null || b.start === null ? null : b.start - a.end - 1;
  if (kind === "starts") return a.start === null || b.start === null ? null : b.start - a.start;
  return a.end === null || b.end === null ? null : b.end - a.end;
}
const later = (s: Span, n: number): Span => ({ start: s.start === null ? null : s.start + n, end: s.end === null ? null : s.end + n });

/**
 * What changes when task `id` gets new dates: that one, and whatever is linked to it, only as far as each link needs.
 * What comes after is pushed later and what comes before is pushed earlier, never the other way. The task that's dragged stays where it's put,
 * and a link that didn't fit before keeps its overlap. Each push is at most as long as the first move, so links in a circle end too.
 */
export function shift(spans: ReadonlyMap<string, Span>, ties: readonly Tie[], id: string, to: Span): Map<string, Span> {
  const out = new Map<string, Span>([[id, to]]);
  const at = (x: string) => out.get(x) ?? spans.get(x);
  const near = new Map<string, Tie[]>();
  for (const t of ties) for (const x of [t.a, t.b]) near.set(x, [...(near.get(x) ?? []), t]);
  const push = (ahead: boolean) => {
    const queue = [id];
    while (queue.length) {
      const x = queue.shift()!;
      for (const t of near.get(x) ?? []) {
        if ((ahead ? t.a : t.b) !== x) continue;
        const other = ahead ? t.b : t.a;
        if (other === id || !spans.has(t.a) || !spans.has(t.b)) continue;
        const was = room(t.kind, spans.get(t.a)!, spans.get(t.b)!);
        const now = room(t.kind, at(t.a)!, at(t.b)!);
        if (was === null || now === null) continue;
        const short = Math.min(was, 0) - now;
        if (short <= 0) continue;
        out.set(other, later(at(other)!, ahead ? short : -short));
        if (!queue.includes(other)) queue.push(other);
      }
    }
  };
  push(true);
  push(false);
  return out;
}

export type Grip = "move" | "start" | "end";
/** Where a bar's dates go when it's dragged this many days. A bar is a day long at least, and pulling at the side without a date gives it one. */
export function drag(s: Span, grip: Grip, days: number): Span {
  if (grip === "move") return later(s, days);
  const start = s.start ?? s.end!;
  const end = s.end ?? s.start!;
  if (grip === "start") return s.start === null && !days ? s : { start: Math.min(start + days, end), end };
  return s.end === null && !days ? s : { start, end: Math.max(end + days, start) };
}
