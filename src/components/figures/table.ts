import { circ, hull, poly, r2, ringAt } from "@/lib/hairline/iso";
import { clamp, LAND, line, mk, pointer, put, register, scene, show, slab, solid, springs, step, type Draw } from "./kit";

// The team: a round table with eight seats, and a person taking one for every address.
const SEATS = 8, FAR = 36, T = 3;

export const table: Draw = (stage, svg, first) => {
  const s = scene(svg, 2.7, [[-46, 0, 0], [46, 0, 0], [0, -46, 0], [0, 46, 0], [0, -30, 26]]);
  const round = (r: number, x = 0, y = 0, n = 64) => circ(r, n).map((q) => ({ ...q, u: q.u + x, v: q.v + y }));
  put(solid(s.g), slab(s.P, s.front, round(47), round(44.5), 0, T));
  // The first seat is the nearest one; the rest go round from it, one side and then the other.
  const seats = Array.from({ length: SEATS }, (_, i) => {
    const side = Math.ceil(i / 2) * (i % 2 ? 1 : -1), a = Math.PI / 4 + (side / SEATS) * Math.PI * 2;
    return { i, x: Math.cos(a) * FAR, y: Math.sin(a) * FAR };
  });
  for (const p of seats) mk("path", { class: "nf dash", d: poly(ringAt(s.P, round(6, p.x, p.y, 32), T)) }, s.g);
  const people = [...seats].sort((a, b) => a.x + a.y - b.x - b.y).map((p) => ({ ...p, g: mk("g", {}, s.g) })).map((p) => ({ ...p, body: mk("path", { class: "sil" }, p.g), neck: line(s, "nf lo", p.g), head: mk("ellipse", { class: "sil" }, p.g) }));
  // The table goes between those behind it and those in front.
  const top = mk("g", {}, null), leg = solid(top), board = solid(top);
  put(leg, slab(s.P, s.front, round(6), null, T, 12));
  put(board, slab(s.P, s.front, round(20), round(17.5), 12, 15));
  s.g.insertBefore(top, people.find((p) => p.x + p.y > 1)!.g);
  const here = springs(SEATS, 0, LAND), hop = springs(SEATS, 0, { k: 160, c: 11, eps: 0.02 });
  const draw = () => people.forEach((p) => {
    const t = here[p.i].x, z = T + (1 - t) * 34 + Math.max(0, hop[p.i].x);
    show(p.g, t * 2 - 0.3);
    p.body.setAttribute("d", poly(hull(ringAt(s.P, round(5.6, p.x, p.y, 28), z).concat(ringAt(s.P, round(3, p.x, p.y, 28), z + 12)))));
    p.neck.setAttribute("d", poly(ringAt(s.P, round(3, p.x, p.y, 28), z + 12)));
    const c = s.P(p.x, p.y, z + 16.5);
    p.head.setAttribute("cx", String(r2(c[0])));
    p.head.setAttribute("cy", String(r2(c[1])));
    p.head.setAttribute("rx", "11");
    p.head.setAttribute("ry", "11");
  });
  const loop = register(stage, (dt) => { const moving = step([...here, ...hop], dt); draw(); return moving; });
  s.bag.add(loop.unregister);
  const set: ReturnType<Draw>["set"] = ({ level = 1 }) => {
    const n = clamp(level, 0, SEATS);
    here.forEach((h, i) => { h.t = i < n ? 1 : 0; });
    for (const p of people) for (const e of [p.body, p.head]) e.classList.toggle("hi", p.i === n - 1);
    loop.wake();
  };
  let over = -1;
  s.bag.add(pointer(stage, {
    move: (p) => {
      const near = people.map((q) => { const c = s.P(q.x, q.y, T + 9); return { i: q.i, d: Math.hypot(p[0] - c[0], p[1] - c[1]) }; }).sort((a, b) => a.d - b.d)[0];
      const now = near.d < 34 ? near.i : -1;
      if (now !== over) { over = now; if (now >= 0 && here[now].t) hop[now].v = 70; loop.wake(); }
    },
    leave: () => { over = -1; },
  }));
  set(first);
  return { set, destroy: s.bag.dispose };
};
