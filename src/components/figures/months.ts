import { circ } from "@/lib/hairline/iso";
import { reducedMotion } from "@/lib/hairline/motion";
import { box, bright, clamp, LAND, line, mk, pointer, put, register, run, scene, show, slab, solid, springs, step, type Draw } from "./kit";

// Monthly payments: a year of twelve places, and a coin landing on each in turn. Once Stripe is connected they stay.
const COLS = 4, ROWS = 3, PITCH = 20, SIZE = 17, T = 4, R = 5.6, COIN = 2.6, HIGH = 44, EVERY = 0.62, REST = 1.6;

export const months: Draw = (stage, svg, first) => {
  const [w, d] = [COLS * PITCH - 3, ROWS * PITCH - 3];
  const s = scene(svg, 2.6, [[-6, -6, 0], [w + 6, d + 6, 0], [-6, d + 6, 0], [w + 6, -6, 0], [0, 0, 26]]);
  box(s, -6, -6, w + 6, d + 6, 8, 2).at(0, T);
  const disc = circ(1, 40), dollar = circ(0.62, 40);
  const all = Array.from({ length: COLS * ROWS }, (_, i) => {
    const x = (i % COLS) * PITCH, y = Math.floor(i / COLS) * PITCH;
    const tile = box(s, x, y, x + SIZE, y + SIZE, 2.5, 0);
    tile.at(T, T + 1.2);
    return { x: x + SIZE / 2, y: y + SIZE / 2, tile };
  });
  // Coins over every tile: one in the air never hides behind the next month.
  const coins = all.map((m) => {
    const drop = line(s, "nf dash");
    const el = solid(s.g);
    const inner = mk("path", { class: "nf" }, el.g);
    return { ...m, drop, el, inner, ring: disc.map((q) => ({ ...q, u: m.x + q.u * R, v: m.y + q.v * R })), face: dollar.map((q) => ({ ...q, u: m.x + q.u * R, v: m.y + q.v * R })) };
  });
  const fall = springs(coins.length, 0, LAND), hop = springs(coins.length, 0, LAND);
  let clock = 0, n = 0, kept = false;
  const draw = () => coins.forEach((c, i) => {
    const t = fall[i].x, z = T + 1.2 + Math.abs(1 - t) * HIGH + hop[i].x;
    show(c.el.g, t * 2.2 - 0.1);
    show(c.drop, t > 0.02 && t < 0.9 ? 1 - t : 0);
    put(c.el, slab(s.P, s.front, c.ring, null, z, z + COIN));
    c.inner.setAttribute("d", `${run(s, c.face.map((q) => [q.u, q.v, z + COIN]))}Z`);
    c.drop.setAttribute("d", run(s, [[c.x, c.y, T + 1.2], [c.x, c.y, z]]));
  });
  const light = () => coins.forEach((c, i) => bright(c.el, i === n - 1));
  const loop = register(stage, (dt) => {
    const full = n >= coins.length;
    if (reducedMotion()) { n = coins.length; fall.forEach((f) => { f.t = 1; }); light(); }
    else if (!(full && kept)) {
      clock += dt;
      if (!full && clock > EVERY) { clock = 0; fall[n].t = 1; n++; light(); }
      else if (full && clock > REST) { clock = -0.7; n = 0; fall.forEach((f) => { f.t = 0; }); light(); }
    }
    const moving = step([...fall, ...hop], dt);
    draw();
    return moving || (!reducedMotion() && !(n >= coins.length && kept));
  });
  s.bag.add(loop.unregister);
  const set: ReturnType<Draw>["set"] = ({ level = 0 }) => { kept = level > 0; loop.wake(); };
  const mids = all.map((m) => s.P(m.x, m.y, T));
  let over = -1;
  s.bag.add(pointer(stage, {
    move: (p) => {
      const at = mids.reduce((b, m, i) => (Math.hypot(p[0] - m[0], (p[1] - m[1]) * 2) < Math.hypot(p[0] - mids[b][0], (p[1] - mids[b][1]) * 2) ? i : b), 0);
      if (at !== over && Math.hypot(p[0] - mids[at][0], (p[1] - mids[at][1]) * 2) < 40) { over = at; if (fall[at].t) hop[at].v = clamp(90, 0, 90); loop.wake(); }
    },
    leave: () => { over = -1; },
  }));
  set(first);
  return { set, destroy: s.bag.dispose };
};
