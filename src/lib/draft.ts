// Two people, or two tabs, on one draft (docs/logic.md, section 2). Pure, so it's tested. Every editor that saves itself
// compares three copies: what it started from, what's saved now, and what was typed since.

/** The same value, whatever order its keys are in. The database sorts them its own way. */
export function same(a: unknown, b: unknown): boolean {
  if (a === b || (a ?? null) === (b ?? null)) return true;
  if (!a || !b || typeof a !== "object" || typeof b !== "object" || Array.isArray(a) !== Array.isArray(b)) return false;
  const [x, y] = [a as Record<string, unknown>, b as Record<string, unknown>];
  return [...new Set([...Object.keys(x), ...Object.keys(y)])].every((k) => same(x[k], y[k]));
}

export type Merged<D> = { /** Still to save. */ mine: Partial<D>; /** Changed by someone else, and not touched here. */ theirs: Partial<D>; /** Changed by both, each in another way. */ clash: (keyof D & string)[] };
/** `base` is what the screen last knew was saved, `now` is what's saved, and `typed` is what isn't saved yet. */
export function mergeDraft<D extends object>(base: Partial<D>, now: Partial<D>, typed: Partial<D>): Merged<D> {
  const out: Merged<D> = { mine: {}, theirs: {}, clash: [] };
  for (const k of Object.keys(now) as (keyof D & string)[]) if (!(k in typed) && !same(now[k], base[k])) out.theirs[k] = now[k];
  for (const k of Object.keys(typed) as (keyof D & string)[]) {
    // Someone typed the same, or it's our own save whose answer got lost.
    if (k in now && same(now[k], typed[k])) continue;
    out.mine[k] = typed[k];
    if (k in now && !same(now[k], base[k])) out.clash.push(k);
  }
  return out;
}
