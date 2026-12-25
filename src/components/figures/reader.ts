import { reducedMotion } from "@/lib/hairline/motion";
import { box, bright, clamp, line, pointer, register, run, scene, show, springs, step, type Draw } from "./kit";

// A website being read: a gate runs over the page, and each part stands up as it passes.
const W = 66, D = 84, T = 4, HIGH = 9;
/** Header, headline, picture, three lines, a button and two cards: x0, y0, x1, y1. */
const PARTS = [[5, 4, 61, 10], [5, 15, 61, 32], [5, 37, 30, 60], [36, 38, 61, 42], [36, 46, 57, 50], [36, 54, 50, 60], [5, 66, 30, 79], [36, 66, 61, 79]] as const;

export const reader: Draw = (stage, svg, first) => {
  const s = scene(svg, 2.35, [[-6, -4, 0], [W + 6, D + 4, 0], [-6, D + 4, 0], [W + 6, -4, 0], [30, 0, 30]]);
  box(s, 0, 0, W, D, 6, 1.6).at(0, T);
  const parts = PARTS.map(([x0, y0, x1, y1]) => ({ b: box(s, x0, y0, x1, y1, 2, 0), mid: (y0 + y1) / 2 }));
  const gate = { g: line(s, "nf hi"), light: line(s, "nf dash") };
  const rise = springs(PARTS.length, 0, { k: 120, c: 14, eps: 0.01 });
  const seen = springs(1, 0);
  let busy = false, clock = 0, at = -3, hand: number | null = null, order = -1;

  const draw = () => {
    parts.forEach((p, i) => p.b.at(T, T + 1 + rise[i].x));
    const z = 24;
    show(gate.g, seen[0].x);
    show(gate.light, seen[0].x);
    gate.g.setAttribute("d", run(s, [[-4, at, 0], [-4, at, z], [W + 4, at, z], [W + 4, at, 0]]));
    gate.light.setAttribute("d", run(s, [[0, at, T], [W, at, T]]));
    // The gate stands behind the parts it hasn't reached.
    const n = parts.filter((p) => p.mid <= at).length;
    if (n !== order) {
      order = n;
      const before = parts[n]?.b.el.g ?? null;
      s.g.insertBefore(gate.light, before);
      s.g.insertBefore(gate.g, before);
    }
  };
  const loop = register(stage, (dt) => {
    if (hand !== null) at += (hand - at) * Math.min(1, dt * 9);
    else if (busy && reducedMotion()) at = PARTS[2][1] + 11;
    else if (busy) {
      clock += dt;
      at = D / 2 - Math.cos((clock / 1.9) * Math.PI) * (D / 2 + 3);
    }
    const on = busy || hand !== null;
    seen[0].t = on ? 1 : 0;
    parts.forEach((p, i) => {
      const near = on ? Math.exp(-(((p.mid - at) / 9) ** 2)) : 0;
      rise[i].t = near * HIGH;
      bright(p.b.el, near > 0.45);
    });
    const moving = step([...rise, ...seen], dt);
    draw();
    return moving || hand !== null || (busy && !reducedMotion());
  });
  s.bag.add(loop.unregister);
  s.bag.add(pointer(stage, {
    move: (p) => { const [x, y] = [p[0] - 200, p[1] - s.P(W / 2, D / 2, T)[1]]; hand = clamp(D / 2 + (y * 2 - x) / (2 * 2.35 * Math.SQRT1_2 * 2), -3, D + 3); loop.wake(); },
    leave: () => { hand = null; clock = (Math.acos(clamp((D / 2 - at) / (D / 2 + 3), -1, 1)) / Math.PI) * 1.9; loop.wake(); },
  }));
  const set: ReturnType<Draw>["set"] = (a) => { busy = !!a.busy; loop.wake(); };
  set(first);
  return { set, destroy: s.bag.dispose };
};
