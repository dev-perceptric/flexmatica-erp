import { clamp } from "@/lib/hairline/iso";
import { box, bright, LAND, person, pointer, register, scene, springs, step, type Draw } from "./kit";

// The role: nine plinths, laid out like the nine choices beside them. The one picked rises, and a person drops onto it.
const N = 3, CELL = 22, PITCH = 28, ALL = PITCH * (N - 1) + CELL, FLOOR = 3, LOW = 5, RISE = 17;

export const roles: Draw = (stage, svg, first) => {
  const s = scene(svg, 2.6, [[-8, -8, 0], [ALL + 8, ALL + 8, 0], [-8, ALL + 8, 0], [ALL + 8, -8, 0], [0, 0, 44]]);
  box(s, -8, -8, ALL + 8, ALL + 8, 10, 2).at(0, FLOOR);
  const cells = Array.from({ length: N * N }, (_, i) => ({ i, x: (i % N) * PITCH, y: Math.floor(i / N) * PITCH }))
    .sort((a, b) => a.x + a.y - b.x - b.y)
    .map((c) => ({ ...c, plinth: box(s, c.x, c.y, c.x + CELL, c.y + CELL, 5, 1.6), who: person(s) }));
  const up = springs(N * N, 0), here = springs(N * N, 0, LAND);
  let picked = -1, over = -1;
  const draw = () => {
    for (const c of cells) {
      const top = FLOOR + LOW + up[c.i].x * RISE;
      c.plinth.at(FLOOR, top);
      c.who.at(c.x + CELL / 2, c.y + CELL / 2, top + (1 - here[c.i].x) * 34, here[c.i].x * 2 - 0.3);
    }
  };
  const loop = register(stage, (dt) => { const moving = step([...up, ...here], dt); draw(); return moving; });
  s.bag.add(loop.unregister);
  const aim = () => {
    for (const c of cells) {
      const on = c.i === picked;
      up[c.i].t = on ? 1 : c.i === over ? 0.35 : 0;
      here[c.i].t = on ? 1 : 0;
      bright(c.plinth.el, on);
      c.who.light(on);
    }
    loop.wake();
  };
  s.bag.add(pointer(stage, {
    move: (p) => {
      const near = cells.map((c) => { const q = s.P(c.x + CELL / 2, c.y + CELL / 2, FLOOR + LOW); return { i: c.i, d: Math.hypot(p[0] - q[0], p[1] - q[1]) }; }).sort((a, b) => a.d - b.d)[0];
      const now = near.d < 38 ? near.i : -1;
      if (now !== over) { over = now; aim(); }
    },
    leave: () => { over = -1; aim(); },
  }));
  const set: ReturnType<Draw>["set"] = ({ level = 0 }) => { picked = clamp(level, 0, N * N) - 1; aim(); };
  set(first);
  return { set, destroy: s.bag.dispose };
};
