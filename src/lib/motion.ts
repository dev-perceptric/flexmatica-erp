// Motion on the brand's tokens (`--duration-*` and `--ease-*` in globals.css), played with the Web Animations API, so
// a part can move in and out without new CSS. Only transform and opacity move, as docs/brand.md asks, and nothing
// moves when someone has asked their computer to reduce motion: every helper here resolves at once then.

const token = (name: string, fallback: string) => (typeof document === "undefined" ? fallback : getComputedStyle(document.documentElement).getPropertyValue(name).trim() || fallback);
const ms = (v: string) => (v.endsWith("ms") ? parseFloat(v) : parseFloat(v) * 1000);

/** The three speeds: 120ms for small things, 150ms for hover and color, 280ms for panels and dialogs. */
export const speed = {
  instant: () => ms(token("--duration-instant", "120ms")),
  fast: () => ms(token("--duration-fast", "150ms")),
  normal: () => ms(token("--duration-normal", "280ms")),
};
/** The two curves: `out` for most things, `spring` for pops. */
export const ease = {
  out: () => token("--ease-out", "cubic-bezier(0.22, 1, 0.36, 1)"),
  spring: () => token("--ease-spring", "cubic-bezier(0.34, 1.56, 0.64, 1)"),
};

export const still = () => typeof window === "undefined" || !("animate" in Element.prototype) || window.matchMedia("(prefers-reduced-motion: reduce)").matches;

const done = Promise.resolve();

/**
 * Plays frames on an element. Resolves when done, at once when motion is reduced or the element is gone. A leaving
 * animation holds its last frame, so the element stays hidden until it's taken away.
 */
export function play(el: Element | null | undefined, frames: Keyframe[], duration: number, leaving = false): Promise<void> {
  if (!el || still()) return done;
  return el
    .animate(frames, { duration, easing: ease.out(), fill: leaving ? "forwards" : "backwards" })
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

/** A menu, picker or tooltip appears: a fade and a 2px move from the side it opens on (120ms). */
export const popIn = (el: Element | null | undefined, from: "above" | "below" | "side" = "below") =>
  !el || still() ? done : play(el, [{ opacity: 0, transform: from === "side" ? "translateX(-2px)" : `translateY(${from === "below" ? -2 : 2}px)` }, { opacity: 1, transform: "none" }], speed.instant());

/** A dialog appears: it fades and grows from 98% (280ms). */
export const dialogIn = (el: Element | null | undefined) => (!el || still() ? done : play(el, [{ opacity: 0, transform: "scale(0.98)" }, { opacity: 1, transform: "none" }], speed.normal()));
/** A dialog leaves, quicker than it came (120ms). */
export const dialogOut = (el: Element | null | undefined) => (!el || still() ? done : play(el, [{ opacity: 1, transform: "none" }, { opacity: 0, transform: "scale(0.98)" }], speed.instant(), true));

/** The dim layer behind a dialog or sheet comes in (150ms) and goes (120ms). */
export const fadeIn = (el: Element | null | undefined) => (!el || still() ? done : play(el, [{ opacity: 0 }, { opacity: 1 }], speed.fast()));
export const fadeOut = (el: Element | null | undefined) => (!el || still() ? done : play(el, [{ opacity: 1 }, { opacity: 0 }], speed.instant(), true));

/** A side sheet slides in from its edge (280ms); on a phone, where it's a bottom sheet, it rises from the bottom. */
export const sheetIn = (el: Element | null | undefined, side: "left" | "right" = "right") => {
  if (!el || still()) return done;
  const from = phone() ? "translateY(24px)" : `translateX(${side === "right" ? 16 : -16}px)`;
  return play(el, [{ opacity: 0, transform: from }, { opacity: 1, transform: "none" }], speed.normal());
};
/** A side sheet leaves the way it came, quicker (150ms): out to its edge, or down on a phone. */
export const sheetOut = (el: Element | null | undefined, side: "left" | "right" = "right") => {
  if (!el || still()) return done;
  const to = phone() ? "translateY(24px)" : `translateX(${side === "right" ? 16 : -16}px)`;
  return play(el, [{ opacity: 1, transform: "none" }, { opacity: 0, transform: to }], speed.fast(), true);
};

/** A toast leaves: it fades and drops 4px (120ms). */
export const toastOut = (el: Element | null | undefined) => (!el || still() ? done : play(el, [{ opacity: 1, transform: "none" }, { opacity: 0, transform: "translateY(4px)" }], speed.instant(), true));
