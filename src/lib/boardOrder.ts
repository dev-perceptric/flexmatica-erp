// The order of cards in a board's lanes, like Twenty's record board. Each record keeps a board position (135): a
// lane shows its placed cards by position first, then the rest in the view's own order. Dropping a card between two
// others gives it the number halfway between theirs, so only that card is saved; when there's no room left, or its
// neighbours were never placed, the lane is numbered again from the top. Boards that many people share do this in the database (board_place).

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

/** A card dropped in a lane: the cards around it, the ones above it without a place yet, and where they show until the database has answered (board_place). */
export type Drop = { id: string; above: string | null; below: string | null; over: string[]; saves: { id: string; position: number }[] };
/** Says where a card goes by the cards around it, so someone else's new order stays. The places here are a guess from this screen; the database knows them all. */
export function dropCard(lane: Placed[], id: string, index: number): Drop {
  const others = lane.filter((c) => c.id !== id);
  const at = Math.max(0, Math.min(index, others.length));
  const place = new Map(others.flatMap((c) => (typeof c.position === "number" && Number.isFinite(c.position) ? [[c.id, c.position] as const] : [])));
  const over = others.slice(0, at).filter((c) => !place.has(c.id)).map((c) => c.id);
  let end = Math.max(0, ...place.values());
  for (const o of over) place.set(o, (end += STEP));
  const above = others[at - 1]?.id ?? null, below = others[at]?.id ?? null, ps = [...place.values()];
  const a = above === null ? null : place.get(above)!, next = a === null ? Infinity : Math.min(...ps.filter((p) => p > a));
  const position = a === null ? (below !== null && ps.length ? Math.min(...ps) - STEP : end + STEP) : below === null ? end + STEP : next === Infinity ? a + STEP : a + (next - a) / 2;
  return { id, above, below, over, saves: [...over.map((o) => ({ id: o, position: place.get(o)! })), { id, position }] };
}

/**
 * Arrow keys between cards. Cells go row by row, `cols` to a row (a plain board is one row, a grouped list one column). Up and down stay in the cell
 * until its end, then go to the next one with cards; left and right go to the nearest cell with cards in the same row.
 */
export function moveFocus(sizes: number[], at: Spot, key: string, cols = sizes.length): Spot | null {
  const size = (l: number) => sizes[l] ?? 0;
  if (key === "ArrowUp" || key === "ArrowDown") {
    const step = key === "ArrowUp" ? -1 : 1;
    const next = at.index + step;
    if (next >= 0 && next < size(at.lane)) return { lane: at.lane, index: next };
    for (let l = at.lane + step * cols; l >= 0 && l < sizes.length; l += step * cols) if (size(l)) return { lane: l, index: step < 0 ? size(l) - 1 : 0 };
    return null;
  }
  const step = key === "ArrowLeft" ? -1 : key === "ArrowRight" ? 1 : 0;
  if (!step) return null;
  const row = Math.floor(at.lane / cols);
  for (let l = at.lane + step; l >= 0 && l < sizes.length && Math.floor(l / cols) === row; l += step) if (size(l)) return { lane: l, index: Math.min(at.index, size(l) - 1) };
  return null;
}

/**
 * Moving a picked-up card with the keyboard: up and down change its place in the cell, then take it to the one above or below. Left and right
 * take it to the next cell of the row (empty ones too), keeping its place where it can. `sizes` count the cells without the card.
 */
export function moveCard(sizes: number[], at: Spot, key: string, cols = sizes.length): Spot | null {
  if (key === "ArrowUp" || key === "ArrowDown") {
    const step = key === "ArrowUp" ? -1 : 1;
    const next = at.index + step;
    if (next >= 0 && next <= (sizes[at.lane] ?? 0)) return { lane: at.lane, index: next };
    const lane = at.lane + step * cols;
    return lane >= 0 && lane < sizes.length ? { lane, index: step < 0 ? (sizes[lane] ?? 0) : 0 } : null;
  }
  const step = key === "ArrowLeft" ? -1 : key === "ArrowRight" ? 1 : 0;
  const lane = at.lane + step;
  if (!step || lane < 0 || lane >= sizes.length || Math.floor(lane / cols) !== Math.floor(at.lane / cols)) return null;
  return { lane, index: Math.min(at.index, sizes[lane] ?? 0) };
}

/** Several values, like the people on a task, after it's dragged from one group to another. The others stay, and none is there twice. "" is the group without any. */
export function swapOne(values: string[], from: string, to: string): string[] {
  if (from === to) return values;
  if (!to) return values.filter((v) => v !== from);
  if (values.includes(to)) return values.filter((v) => v !== from);
  return from && values.includes(from) ? values.map((v) => (v === from ? to : v)) : [...values, to];
}
