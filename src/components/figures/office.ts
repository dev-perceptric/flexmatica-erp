import { bright, box, clamp, FOLLOW, LAND, line, pointer, register, run, scene, show, springs, step, type Draw } from "./kit";

// The agency: an office that gets a floor for every few letters of its name, and a flag once it has a website.
const FLOORS = 5, H = 9, A = 9, B = 47, BASE = 4;

export const office: Draw = (stage, svg, first) => {
  const s = scene(svg, 2.7, [[-6, -6, 0], [62, 62, 0], [-6, 62, 0], [62, -6, 0], [28, 28, BASE + FLOORS * H + 22]]);
  const ground = box(s, -6, -6, 62, 62, 7, 2);
  ground.at(0, BASE);
  const plan = line(s, "nf dash");
  plan.setAttribute("d", run(s, [[A, A, BASE], [B, A, BASE], [B, B, BASE], [A, B, BASE], [A, A, BASE]]));
  const floors = Array.from({ length: FLOORS }, () => ({ b: box(s, A, A, B, B, 3.5, 0), glass: line(s, "nf") }));
  for (const f of floors) f.b.el.g.appendChild(f.glass);
  const flag = { pole: line(s, "nf hi"), cloth: line(s, "hi") };
  const here = springs(FLOORS, 0, LAND), lift = springs(FLOORS, 0, FOLLOW), up = springs(1, 0, LAND), wave = springs(1, 0, { k: 40, c: 3, eps: 0.02 });
  let level = 0, over = -1;

  const draw = () => {
    let top = BASE;
    floors.forEach((f, j) => {
      const z = BASE + j * H + lift[j].x + (1 - here[j].x) * 26;
      show(f.b.el.g, here[j].x * 1.6 - 0.2);
      f.b.at(z, z + H - 0.8);
      const panes: string[] = [];
      for (let k = 0; k < 4; k++) {
        const a = A + 5.4 + k * 8, b = a + 4.4;
        // The door is in the middle of the ground floor.
        const low = j === 0 && (k === 1 || k === 2) ? 0.2 : 2.4;
        panes.push(run(s, [[a, B, z + low], [a, B, z + 6], [b, B, z + 6], [b, B, z + low], [a, B, z + low]]), run(s, [[B, a, z + 2.4], [B, a, z + 6], [B, b, z + 6], [B, b, z + 2.4], [B, a, z + 2.4]]));
      }
      f.glass.setAttribute("d", panes.join(""));
      if (j < level) top = Math.max(top, z + H - 0.8);
    });
    const [x, y] = [28, 28], h = 19 * up[0].x, w = wave[0].x;
    show(flag.pole, up[0].x * 2);
    show(flag.cloth, up[0].x * 2 - 1);
    flag.pole.setAttribute("d", run(s, [[x, y, top], [x, y, top + h]]));
    flag.cloth.setAttribute("d", `${run(s, [[x, y, top + h], [x + 7, y - 3 + w, top + h - 1], [x + 15, y - 1 - w, top + h - 0.5], [x + 15, y - 1 - w, top + h - 8], [x + 7, y - 3 + w, top + h - 8.5], [x, y, top + h - 8]])}Z`);
  };
  const loop = register(stage, (dt) => {
    show(plan, 1 - here[0].x * 2);
    const moving = step([...here, ...lift, ...up, ...wave], dt);
    draw();
    return moving;
  });
  s.bag.add(loop.unregister);
  const aim = () => {
    lift.forEach((l, j) => { l.t = over < 0 || j <= over ? 0 : 5 + (j - over) * 1.5; });
    loop.wake();
  };
  const set: ReturnType<Draw>["set"] = ({ level: n = 0, values }) => {
    level = clamp(Math.round(n), 0, FLOORS);
    here.forEach((h, j) => { h.t = j < level ? 1 : 0; });
    floors.forEach((f, j) => bright(f.b.el, j === level - 1));
    const site = values?.[0] && level ? 1 : 0;
    if (site && !up[0].t) wave[0].v = 26;
    up[0].t = site;
    loop.wake();
  };
  s.bag.add(pointer(stage, {
    move: (p) => {
      const y0 = s.P(B, B, BASE)[1], y1 = s.P(B, B, BASE + level * H)[1];
      over = p[0] < 60 || p[0] > 340 || !level ? -1 : clamp(Math.floor(((y0 - p[1]) / (y0 - y1)) * level), 0, level - 1);
      if (up[0].t && Math.abs(wave[0].x) < 0.3) wave[0].v = 14;
      aim();
    },
    leave: () => { over = -1; aim(); },
  }));
  set(first);
  return { set, destroy: s.bag.dispose };
};
