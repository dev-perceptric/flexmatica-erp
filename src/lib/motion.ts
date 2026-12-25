// Motion on the brand's tokens (`--duration-*` and `--ease-*` in globals.css), played with the Web Animations API, so
// a part can move in and out without new CSS (docs/logic.md, section 14). Only transform and opacity change. With
// reduced motion things still fade and nothing travels or grows. What the keyboard opens shows at once: people do that
// a hundred times a day.

const token = (name: string, fallback: string) => (typeof document === "undefined" ? fallback : getComputedStyle(document.documentElement).getPropertyValue(name).trim() || fallback);
const ms = (v: string) => (v.endsWith("ms") ? parseFloat(v) : parseFloat(v) * 1000);

/** The three speeds: 120ms for small things, 150ms for hover and color, 220ms for panels and dialogs. */
export const speed = {
  instant: () => ms(token("--duration-instant", "120ms")),
  fast: () => ms(token("--duration-fast", "150ms")),
  normal: () => ms(token("--duration-normal", "220ms")),
};
/** The two curves: `out` for most things, `spring` for pops. */
export const ease = {
  out: () => token("--ease-out", "cubic-bezier(0.23, 1, 0.32, 1)"),
  spring: () => token("--ease-spring", "cubic-bezier(0.34, 1.56, 0.64, 1)"),
};

export const still = () => typeof window === "undefined" || !("animate" in Element.prototype);
const calm = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;

// Whether the last thing pressed was a key. Set before any handler runs, so a menu opened with Enter knows.
let keyed = false;
if (typeof window !== "undefined") {
  window.addEventListener("keydown", (e) => { if (!e.metaKey && !e.ctrlKey && !e.altKey) keyed = true; }, true);
  window.addEventListener("pointerdown", () => { keyed = false; }, true);
}

const done = Promise.resolve();

/**
 * Plays frames on an element. Resolves when done, or at once when the element is gone. A leaving
 * animation holds its last frame, so the element stays hidden until it's taken away.
 */
export function play(el: Element | null | undefined, frames: Keyframe[], duration: number, leaving = false): Promise<void> {
  if (!el || still()) return done;
  const shown = calm() ? frames.map(({ transform: _moves, ...f }) => (void _moves, f)) : frames;
  return el
    .animate(shown, { duration, easing: ease.out(), fill: leaving ? "forwards" : "backwards" })
    .finished.then(
      () => {},
      () => {},
    );
}

/** Stops whatever is playing on an element (a leaving animation that holds its last frame, when it comes back). */
export function stop(el: Element | null | undefined) {
  // Only the ones played from here; the page's own CSS animations and transitions keep running.
  if (el && "getAnimations" in el) for (const a of el.getAnimations()) if (!("animationName" in a) && !("transitionProperty" in a)) a.cancel();
}

/** True on a phone, where a side sheet is a bottom sheet. */
const phone = () => typeof window !== "undefined" && window.matchMedia("(max-width: 767px)").matches;

/** A menu or picker grows from the button that opened it (180ms). `origin` is that button's place inside it. */
export const popIn = (el: Element | null | undefined, origin: string) => {
  if (!el || still() || keyed) return done;
  (el as HTMLElement).style.transformOrigin = origin;
  return play(el, [{ opacity: 0, transform: "scale(0.96)" }, { opacity: 1, transform: "none" }], 180);
};

/** A dialog appears: it fades and grows from 96% (220ms). */
export const dialogIn = (el: Element | null | undefined) => (!el || still() || keyed ? done : play(el, [{ opacity: 0, transform: "scale(0.96)" }, { opacity: 1, transform: "none" }], speed.normal()));
/** A dialog leaves, quicker than it came (120ms). */
export const dialogOut = (el: Element | null | undefined) => (!el || still() ? done : play(el, [{ opacity: 1, transform: "none" }, { opacity: 0, transform: "scale(0.98)" }], speed.instant(), true));

/** The dim layer behind a dialog or sheet comes in (150ms) and goes (120ms). */
export const fadeIn = (el: Element | null | undefined) => (!el || still() ? done : play(el, [{ opacity: 0 }, { opacity: 1 }], speed.fast()));
export const fadeOut = (el: Element | null | undefined) => (!el || still() ? done : play(el, [{ opacity: 1 }, { opacity: 0 }], speed.instant(), true));

/** A side sheet slides in from its edge (220ms); on a phone, where it's a bottom sheet, it rises from the bottom. */
export const sheetIn = (el: Element | null | undefined, side: "left" | "right" = "right") => {
  if (!el || still() || keyed) return done;
  const from = phone() ? "translateY(24px)" : `translateX(${side === "right" ? 16 : -16}px)`;
  return play(el, [{ opacity: 0, transform: from }, { opacity: 1, transform: "none" }], speed.normal());
};
/** A side sheet leaves the way it came, quicker (150ms): out to its edge, or down on a phone. */
export const sheetOut = (el: Element | null | undefined, side: "left" | "right" = "right") => {
  if (!el || still()) return done;
  const to = phone() ? "translateY(24px)" : `translateX(${side === "right" ? 16 : -16}px)`;
  return play(el, [{ opacity: 1, transform: "none" }, { opacity: 0, transform: to }], speed.fast(), true);
};

/** A message comes up from the edge it sits on (400ms, unhurried, because nobody asked for it). */
export const toastIn = (el: Element | null | undefined) => (!el || still() ? done : play(el, [{ opacity: 0, transform: "translateY(100%)" }, { opacity: 1, transform: "none" }], 400));
/** A message leaves: it fades and drops (150ms). */
export const toastOut = (el: Element | null | undefined) => (!el || still() ? done : play(el, [{ opacity: 1, transform: "none" }, { opacity: 0, transform: "translateY(40%)" }], speed.fast(), true));
