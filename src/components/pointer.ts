// While something is dragged near an edge, whatever scrolls under the pointer scrolls along, also when the pointer rests there.

const EDGE = 44;
const speed = (d: number) => Math.ceil(((EDGE - Math.max(d, 0)) / EDGE) * 14);

/** One step for every box around `from` that has more to show. Gives back whether anything moved. */
function edgeScroll(from: Element | null | undefined, x: number, y: number): boolean {
  let moved = false;
  for (let el = from ?? null; el && el !== document.body; el = el.parentElement) {
    const tall = el.scrollHeight > el.clientHeight + 1;
    const wide = el.scrollWidth > el.clientWidth + 1;
    if (!tall && !wide) continue;
    const s = getComputedStyle(el);
    const b = el.getBoundingClientRect();
    const [top, left] = [el.scrollTop, el.scrollLeft];
    if (tall && /auto|scroll/.test(s.overflowY)) {
      if (y < b.top + EDGE) el.scrollTop -= speed(y - b.top);
      else if (y > b.bottom - EDGE) el.scrollTop += speed(b.bottom - y);
    }
    if (wide && /auto|scroll/.test(s.overflowX)) {
      if (x < b.left + EDGE) el.scrollLeft -= speed(x - b.left);
      else if (x > b.right - EDGE) el.scrollLeft += speed(b.right - x);
    }
    moved ||= el.scrollTop !== top || el.scrollLeft !== left;
  }
  return moved;
}

const HOLD = 300;
let swallow = false;
/** True right after a drag, when the browser still sends the click of letting go. */
export const wasDrag = () => swallow;

/**
 * Follows the pointer from a press until it's let go. A mouse drags after a few pixels; a finger after it holds still, so a list still scrolls.
 * Escape puts everything back. While it's dragged, what's around `inside` scrolls near its edges.
 */
export function followPointer(e: React.PointerEvent<HTMLElement>, on: { start: (x: number, y: number) => void; move: (x: number, y: number) => void; end: () => void; cancel: () => void; inside?: () => Element | null | undefined; /** Starts at once, like a handle made for dragging. */ now?: boolean }) {
  if (e.button !== 0) return;
  const touch = e.pointerType === "touch" && !on.now;
  const from = { x: e.clientX, y: e.clientY };
  let at = from;
  let active = false;
  let hold: number | undefined;
  let ticking: ReturnType<typeof setInterval> | undefined;
  const begin = () => {
    active = true;
    on.start(from.x, from.y);
    ticking = setInterval(() => { if (edgeScroll(on.inside?.(), at.x, at.y)) on.move(at.x, at.y); }, 16);
  };
  const over = () => {
    clearTimeout(hold);
    clearInterval(ticking);
    window.removeEventListener("pointermove", go);
    window.removeEventListener("pointerup", up);
    window.removeEventListener("pointercancel", cancel);
    window.removeEventListener("keydown", key, true);
    window.removeEventListener("touchmove", still);
    window.removeEventListener("contextmenu", still, true);
  };
  const go = (ev: PointerEvent) => {
    at = { x: ev.clientX, y: ev.clientY };
    if (!active) {
      const far = Math.hypot(at.x - from.x, at.y - from.y);
      if (touch) { if (far > 8) over(); return; }
      if (far < 4) return;
      begin();
    }
    on.move(at.x, at.y);
  };
  const up = () => {
    over();
    if (!active) return;
    swallow = true;
    setTimeout(() => (swallow = false), 0);
    on.end();
  };
  const cancel = () => { over(); if (active) on.cancel(); };
  const key = (ev: KeyboardEvent) => { if (ev.key === "Escape" && active) { ev.preventDefault(); ev.stopPropagation(); cancel(); } };
  // The page doesn't scroll under a finger that drags, and holding opens no menu.
  const still = (ev: Event) => { if (active) ev.preventDefault(); };
  if (touch) hold = window.setTimeout(begin, HOLD);
  window.addEventListener("pointermove", go);
  window.addEventListener("pointerup", up);
  window.addEventListener("pointercancel", cancel);
  window.addEventListener("keydown", key, true);
  window.addEventListener("touchmove", still, { passive: false });
  window.addEventListener("contextmenu", still, true);
}
