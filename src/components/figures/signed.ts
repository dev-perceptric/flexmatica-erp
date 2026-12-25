import { circ, clamp, type Vec3 } from "@/lib/hairline/iso";
import { reducedMotion } from "@/lib/hairline/motion";
import { box, bright, LAND, line, pointer, put, register, run, scene, show, slab, solid, springs, step, type Draw } from "./kit";

// Everything set: a quote gets its signature, then its seal.
const W = 62, D = 82, T = 2.4;
/** The signature, as a pen would move over the page. */
const HAND: Vec3[] = Array.from({ length: 90 }, (_, k) => {
  const t = k / 89;
  return [9 + t * 30 + Math.sin(t * 21) * 2.6, 62 - Math.sin(t * 17 + 0.6) * 5.5 * (1 - t * 0.55) - t * 2, 0];
});

export const signed: Draw = (stage, svg) => {
  const s = scene(svg, 2.5, [[-8, -8, 0], [W + 8, D + 8, 0], [-8, D + 8, 0], [W + 8, -8, 0], [20, 20, 34]]);
  box(s, -8, -8, W + 8, D + 8, 8, 2).at(0, 4);
  const page = box(s, 0, 0, W, D, 4, 0);
  const words = line(s), total = line(s, "nf"), ink = line(s, "nf hi"), rule = line(s, "nf dash");
  const pen = { shaft: line(s, "sil"), tip: line(s, "nf hi") };
  const seal = solid(s.g), star = line(s, "nf");
  const lift = springs(1, 0, { k: 60, c: 9, eps: 0.02 }), stamp = springs(1, 0, LAND), away = springs(1, 0);
  let clock = 0, over = false;
  const draw = () => {
    const z0 = 8 + lift[0].x, z = z0 + T, wrote = clamp((clock - 0.7) / 1.5, 0, 1);
    page.at(z0, z);
    const at = (x0: number, x1: number, y: number) => run(s, [[x0, y, z], [x1, y, z]]);
    words.setAttribute("d", [at(9, 26, 9), at(9, 40, 22), at(9, 34, 29), at(9, 38, 36)].join(""));
    total.setAttribute("d", [at(46, 53, 22), at(46, 53, 29), at(42, 53, 36), at(9, 53, 43)].join(""));
    rule.setAttribute("d", at(9, 40, 70));
    const n = Math.max(1, Math.round(wrote * HAND.length)), [x, y] = HAND[Math.min(n, HAND.length) - 1];
    ink.setAttribute("d", run(s, HAND.slice(0, n).map((p) => [p[0], p[1], z])));
    const up = z + away[0].x * 30;
    show(pen.shaft, clock > 0.2 ? 1 - away[0].x : 0);
    show(pen.tip, clock > 0.2 ? 1 - away[0].x : 0);
    pen.tip.setAttribute("d", run(s, [[x, y, up], [x + 1.6, y - 1, up + 5]]));
    pen.shaft.setAttribute("d", `${run(s, [[x + 1, y - 0.2, up + 5], [x + 2.4, y - 1.8, up + 5], [x + 9.4, y - 7.8, up + 27], [x + 7.4, y - 5.8, up + 27.6]])}Z`);
    const t = stamp[0].x, zs = z + (1 - t) * 30;
    show(seal.g, t * 2);
    show(star, t * 2);
    const ring = (r: number, k = 48) => circ(r, k).map((q) => ({ ...q, u: q.u + 49, v: q.v + 65 }));
    put(seal, slab(s.P, s.front, ring(8), ring(6.2), zs, zs + 2));
    star.setAttribute("d", run(s, [[45.6, 65, zs + 2], [48.2, 67.8, zs + 2], [52.6, 62, zs + 2]]));
  };
  const loop = register(stage, (dt) => {
    clock = reducedMotion() ? 9 : clock + dt;
    lift[0].t = over ? 12 : 5;
    away[0].t = clock > 2.35 ? 1 : 0;
    stamp[0].t = clock > 2.6 ? 1 : 0;
    bright(seal, clock > 2.6);
    const moving = step([...lift, ...away, ...stamp], dt);
    draw();
    return moving || clock < 2.8;
  });
  s.bag.add(loop.unregister);
  s.bag.add(pointer(stage, { move: () => { if (!over) { over = true; loop.wake(); } }, leave: () => { over = false; loop.wake(); } }));
  return { set: () => loop.wake(), destroy: s.bag.dispose };
};
