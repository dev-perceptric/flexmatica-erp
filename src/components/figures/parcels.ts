import { box, bright, clamp, LAND, line, pointer, register, run, scene, show, springs, step, type Draw } from "./kit";

// Services: a tray with nine places, and a parcel standing up in one for every service.
const N = 3, PITCH = 22, SIZE = 18, T = 4, TALL = 15;

export const parcels: Draw = (stage, svg, first) => {
  const end = N * PITCH - (PITCH - SIZE);
  const s = scene(svg, 2.75, [[-7, -7, 0], [end + 7, end + 7, 0], [-7, end + 7, 0], [end + 7, -7, 0], [0, 0, T + TALL + 6]]);
  box(s, -7, -7, end + 7, end + 7, 8, 2).at(0, T);
  // Far to near, so a nearer parcel covers the one behind it. They fill from the front.
  const spots = Array.from({ length: N * N }, (_, i) => ({ x: (i % N) * PITCH, y: Math.floor(i / N) * PITCH })).sort((a, b) => a.x + a.y - b.x - b.y);
  const all = spots.map(({ x, y }) => { const b = box(s, x, y, x + SIZE, y + SIZE, 2.5, 0); const tape = line(s, "nf", b.el.g); return { b, tape, x, y }; });
  const turn = [4, 7, 8, 6, 5, 3, 2, 1, 0];
  const up = springs(all.length, 0, LAND), near = springs(all.length, 0);
  let level = 0;
  const draw = () => all.forEach((p, i) => {
    const h = 1 + clamp(up[i].x, 0, 1.3) * TALL + near[i].x, z = T + h, m = SIZE / 2;
    p.b.at(T, z);
    show(p.tape, up[i].x * 2 - 0.8);
    p.tape.setAttribute("d", run(s, [[p.x + m - 2, p.y, z], [p.x + m - 2, p.y + SIZE, z], [p.x + m - 2, p.y + SIZE, z - 5], [p.x + m + 2, p.y + SIZE, z - 5], [p.x + m + 2, p.y + SIZE, z], [p.x + m + 2, p.y, z]]));
  });
  const loop = register(stage, (dt) => { const moving = step([...up, ...near], dt); draw(); return moving; });
  s.bag.add(loop.unregister);
  const set: ReturnType<Draw>["set"] = ({ level: n = 0 }) => {
    level = clamp(n, 0, all.length);
    turn.forEach((spot, k) => { up[spot].t = k < level ? 1 : 0; bright(all[spot].b.el, k === level - 1); });
    loop.wake();
  };
  const mids = all.map((p) => s.P(p.x + SIZE / 2, p.y + SIZE / 2, T + 6));
  s.bag.add(pointer(stage, {
    move: (p) => { mids.forEach((m, i) => { near[i].t = 5 * Math.exp(-(((p[0] - m[0]) / 46) ** 2 + ((p[1] - m[1]) / 28) ** 2)); }); loop.wake(); },
    leave: () => { near.forEach((n) => { n.t = 0; }); loop.wake(); },
  }));
  set(first);
  return { set, destroy: s.bag.dispose };
};
