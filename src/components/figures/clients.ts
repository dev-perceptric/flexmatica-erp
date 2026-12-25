import { circ } from "@/lib/hairline/iso";
import { box, bright, clamp, LAND, line, pointer, put, register, run, scene, show, slab, solid, springs, step, type Draw } from "./kit";

// The agency among its clients: it grows a floor with its team, and clients stand around it, each on a line to it.
const FAR = 41, T = 3, HALF = 11, SMALL = 5.5, MANY = 10;

export const clients: Draw = (stage, svg, first) => {
  const s = scene(svg, 2.5, [[-52, 0, 0], [52, 0, 0], [0, -52, 0], [0, 52, 0], [0, 0, 62]]);
  const round = (r: number) => circ(r, 72);
  put(solid(s.g), slab(s.P, s.front, round(54), round(51.5), 0, T));
  const spots = Array.from({ length: MANY }, (_, i) => {
    // Every other one first, so a few already stand on all sides.
    const k = (i * 3) % MANY, a = ((k + 0.5) / MANY) * Math.PI * 2;
    return { i, x: Math.cos(a) * FAR, y: Math.sin(a) * FAR, tall: 9 + ((i * 5) % 7) };
  });
  const ties = spots.map((p) => { const el = line(s, "nf dash"); el.setAttribute("d", run(s, [[0, 0, T], [p.x, p.y, T]])); return el; });
  const all = [...spots.map((p) => ({ ...p, near: p.x + p.y })), { i: -1, x: 0, y: 0, tall: 0, near: 0 }].sort((a, b) => a.near - b.near)
    .map((p) => { const h = p.i < 0 ? HALF : SMALL; return { ...p, b: box(s, p.x - h, p.y - h, p.x + h, p.y + h, p.i < 0 ? 4 : 2.4, p.i < 0 ? 1.6 : 0) }; });
  const here = springs(MANY, 0, LAND), hop = springs(MANY, 0, { k: 160, c: 11, eps: 0.02 }), tower = springs(1, 0, LAND);
  const draw = () => {
    for (const p of all) {
      if (p.i < 0) { p.b.at(T, T + 5 + Math.max(0, tower[0].x) * 7.5); continue; }
      const t = here[p.i].x, z = T + (1 - t) * 30 + Math.max(0, hop[p.i].x);
      show(p.b.el.g, t * 2 - 0.3);
      show(ties[p.i], t);
      p.b.at(z, z + p.tall);
    }
  };
  const loop = register(stage, (dt) => { const moving = step([...here, ...hop, ...tower], dt); draw(); return moving; });
  s.bag.add(loop.unregister);
  const set: ReturnType<Draw>["set"] = ({ values = [] }) => {
    const [team = 0, many = 0] = values;
    tower[0].t = clamp(team, 0, 6);
    here.forEach((h, i) => { h.t = i < many * 2 ? 1 : 0; });
    for (const p of all) bright(p.b.el, p.i < 0 && team > 0);
    loop.wake();
  };
  let over = -1;
  s.bag.add(pointer(stage, {
    move: (p) => {
      const near = spots.map((q) => { const c = s.P(q.x, q.y, T + 6); return { i: q.i, d: Math.hypot(p[0] - c[0], p[1] - c[1]) }; }).sort((a, b) => a.d - b.d)[0];
      const now = near.d < 28 ? near.i : -1;
      if (now !== over) { over = now; if (now >= 0 && here[now].t) hop[now].v = 70; loop.wake(); }
    },
    leave: () => { over = -1; },
  }));
  set(first);
  return { set, destroy: s.bag.dispose };
};
