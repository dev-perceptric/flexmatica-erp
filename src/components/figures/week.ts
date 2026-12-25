import { box, bright, line, pointer, register, run, scene, springs, step, type Draw } from "./kit";

// Availability: a month on a desk. The days people can book stand up, higher the longer they're open.
const COLS = 7, ROWS = 5, PITCH = 11.5, SIZE = 9.6, T = 4, HEAD = 12;

export const week: Draw = (stage, svg, first) => {
  const [w, d] = [COLS * PITCH - 2, ROWS * PITCH - 2];
  const s = scene(svg, 2.5, [[-6, -HEAD - 6, 0], [w + 6, d + 6, 0], [-6, d + 6, 0], [w + 6, -HEAD - 6, 0], [0, 0, 20]]);
  box(s, -6, -HEAD - 6, w + 6, d + 6, 7, 2).at(0, T);
  box(s, 0, -HEAD, w, -4, 2, 0).at(T, T + 1.4);
  const rings = line(s, "nf hi");
  rings.setAttribute("d", [16, w - 16].map((x) => run(s, [[x, -HEAD + 4, T + 1.4], [x, -HEAD + 4, T + 6], [x, -HEAD - 3, T + 6], [x, -HEAD - 3, T]])).join(""));
  const days = Array.from({ length: COLS * ROWS }, (_, i) => ({ col: i % COLS, row: Math.floor(i / COLS) }));
  const tiles = days.map(({ col, row }) => box(s, col * PITCH, row * PITCH, col * PITCH + SIZE, row * PITCH + SIZE, 1.8, 0));
  const tall = springs(days.length, 0, { k: 120, c: 13, eps: 0.01 }), near = springs(days.length, 0);
  let hours: number[] = [];
  const wait = days.map(() => 0);
  const draw = () => tiles.forEach((t, i) => t.at(T, T + 0.8 + Math.max(0, tall[i].x) + near[i].x));
  const loop = register(stage, (dt) => {
    let later = false;
    days.forEach((x, i) => { if (wait[i] > 0) { wait[i] -= dt; later = true; if (wait[i] <= 0) tall[i].t = high(x.col); } });
    const moving = step([...tall, ...near], dt);
    draw();
    return moving || later;
  });
  s.bag.add(loop.unregister);
  const high = (col: number) => { const h = hours[col] ?? 0; return h ? 2.5 + h * 1.05 : 0; };
  const set: ReturnType<Draw>["set"] = ({ values = [] }) => {
    hours = values;
    // A change runs down the column, from the first week.
    days.forEach((x, i) => { if (tall[i].t !== high(x.col)) wait[i] = 0.001 + x.row * 0.05; bright(tiles[i].el, x.row === 2 && !!hours[x.col]); });
    loop.wake();
  };
  const mids = days.map((x) => s.P(x.col * PITCH + SIZE / 2, x.row * PITCH + SIZE / 2, T + 3));
  s.bag.add(pointer(stage, {
    move: (p) => { mids.forEach((m, i) => { near[i].t = 6 * Math.exp(-(((p[0] - m[0]) / 34) ** 2 + ((p[1] - m[1]) / 20) ** 2)); }); loop.wake(); },
    leave: () => { near.forEach((n) => { n.t = 0; }); loop.wake(); },
  }));
  set(first);
  return { set, destroy: s.bag.dispose };
};
