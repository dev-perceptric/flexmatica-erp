// The order of cards in a board's lanes, like Twenty's record board. Each record keeps a board position (135): a
// lane shows its placed cards by position first, then the rest in the view's own order. Dropping a card between two
// others gives it the number halfway between theirs, so only that card is saved; when there's no room left, or its
// neighbours were never placed, the lane is numbered again from the top.

export type Placed = { id: string; position: number | null };
export type Spot = { lane: number; index: number };

export const STEP = 1024;
/** Below this gap, halving again loses precision: the lane is numbered again. */
const TIGHT = 1e-6;

/** Cards in the order a lane shows them: placed ones by position, then the others as they came. */
export function laneOrder<T>(cards: T[], positionOf: (c: T) => number | null | undefined): T[] {
  const placed = cards.map((c, i) => ({ c, i, p: positionOf(c) })).filter((x) => typeof x.p === "number" && Number.isFinite(x.p));
  const rest = cards.filter((c) => {
    const p = positionOf(c);
    return !(typeof p === "number" && Number.isFinite(p));
  });
  placed.sort((a, b) => a.p! - b.p! || a.i - b.i);
  return [...placed.map((x) => x.c), ...rest];
}

/**
 * The saves that put card `id` at `index` in `lane` (the lane as shown, without the card if it was already in it).
 * One save when its neighbours leave room, else every card in the lane, numbered from the top.
 */
export function placeCard(lane: Placed[], id: string, index: number): { id: string; position: number }[] {
  const others = lane.filter((c) => c.id !== id);
  const at = Math.max(0, Math.min(index, others.length));
  const before = others[at - 1];
  const after = others[at];
  const ok = (c: Placed | undefined) => !c || (typeof c.position === "number" && Number.isFinite(c.position));
  if (ok(before) && ok(after)) {
    const lo = before?.position ?? null;
    const hi = after?.position ?? null;
    if (lo === null && hi === null) return [{ id, position: STEP }];
    if (lo === null) return [{ id, position: hi! - STEP }];
    if (hi === null) return [{ id, position: lo + STEP }];
    if (hi - lo > TIGHT) return [{ id, position: lo + (hi - lo) / 2 }];
  }
  const order = [...others.slice(0, at).map((c) => c.id), id, ...others.slice(at).map((c) => c.id)];
  return order.map((x, i) => ({ id: x, position: (i + 1) * STEP }));
}

/** The position for a card added at the top of a lane. */
export const topOf = (lane: Placed[]) => {
  const ps = lane.map((c) => c.position).filter((p): p is number => typeof p === "number" && Number.isFinite(p));
  return ps.length ? Math.min(...ps) - STEP : STEP;
};

/** Arrow keys between cards: up and down in a lane, left and right to the nearest card in the next lane with cards. */
export function moveFocus(sizes: number[], at: Spot, key: string): Spot | null {
  if (key === "ArrowUp") return at.index > 0 ? { lane: at.lane, index: at.index - 1 } : null;
  if (key === "ArrowDown") return at.index < (sizes[at.lane] ?? 0) - 1 ? { lane: at.lane, index: at.index + 1 } : null;
  const step = key === "ArrowLeft" ? -1 : key === "ArrowRight" ? 1 : 0;
  if (!step) return null;
  for (let l = at.lane + step; l >= 0 && l < sizes.length; l += step) {
    const n = sizes[l] ?? 0;
    if (n) return { lane: l, index: Math.min(at.index, n - 1) };
  }
  return null;
}

/**
 * Moving a picked-up card with the keyboard: up and down change its place in the lane, left and right take it to
 * the next lane (empty lanes too), keeping its place where it can. `sizes` count the lanes without the card.
 */
export function moveCard(sizes: number[], at: Spot, key: string): Spot | null {
  if (key === "ArrowUp") return at.index > 0 ? { lane: at.lane, index: at.index - 1 } : null;
  if (key === "ArrowDown") return at.index < (sizes[at.lane] ?? 0) ? { lane: at.lane, index: at.index + 1 } : null;
  const step = key === "ArrowLeft" ? -1 : key === "ArrowRight" ? 1 : 0;
  const lane = at.lane + step;
  if (!step || lane < 0 || lane >= sizes.length) return null;
  return { lane, index: Math.min(at.index, sizes[lane] ?? 0) };
}
