// Flexmatica's own line drawings, made with the Hairline engine (hairline.js, MIT). Loaded only when one is about to be
// seen (components/Figure.tsx).
import HL from "./hairline.js";

const { Cam, clamp, disposer, facing, fillet, fit, mk, pointer, poly, prism, proj, put, register, ringAt, rings, solid, spring, stepS } = HL;
const box = (P, f, x0, y0, x1, y1, z0, z1, r = 2, b = 1) => { const [o, i] = rings(x0, y0, x1, y1, r, b); return prism(P, f, o, i, z0, z1); };
const live = (stage, svg, tick, move, leave, set) => {
  const bag = disposer(), B = register(stage, tick);
  bag.add(B.unregister);
  bag.add(pointer(stage, { move: (p) => { move(p); B.wake(); }, leave: () => { leave(); B.wake(); } }));
  bag.add(() => svg.replaceChildren());
  return { set: (v) => { set(v); B.wake(); }, destroy: bag.dispose };
};

/** Fit: the logo as a solid. The orange block hangs above its place, and drops in as the pointer comes near. */
function mountFit({ stage, svg, read }, value) {
  const S = 96, W = 32, H = 86, B = 48, C = Cam(45, 0.577, 1.5);
  fit(C, [[0, 0, 0], [S, S, 0], [S, 0, 0], [0, S, 0], [0, 0, H + 26]], 200, 166);
  const P = proj(C), front = facing(C);
  let lift = value;
  // The frame has an inner corner, which prism() can't draw, so its outline is traced by hand.
  const L = [[0, 0], [S, 0], [S, W], [W, W], [W, S], [0, S]], at = (i, z) => P(L[i][0], L[i][1], z);
  const f = solid(mk("g", {}, svg));
  f.sil.setAttribute("d", poly(fillet([at(5, H), at(0, H), at(1, H), at(1, 0), at(2, 0), at(3, 0), at(4, 0), at(5, 0)], [9, 9, 9, 9, 3, 3, 3, 9])));
  f.cr.setAttribute("d", poly(fillet(L.map((_, i) => at(i, H)), [9, 9, 3, 3, 3, 9])));
  f.cr.setAttribute("class", "sil");
  const block = solid(mk("g", {}, svg)), sp = spring(value, { k: 130, c: 13 });
  block.sil.classList.add("hi");
  block.cr.setAttribute("class", "sil nf");
  let was = NaN;
  const set = (near) => { sp.t = near ? 0 : lift; read.textContent = near ? "fits" : "rest"; };
  set(false);
  return live(stage, svg, (dt) => {
    const moving = stepS(sp, dt), z = Math.max(0, sp.x);
    if (z !== was) { was = z;
      const { sil } = box(P, front, W + 1, W + 1, S, S, z, z + B, 9, 5);
      put(block, { sil, crease: poly(ringAt(P, rings(W + 1, W + 1, S, S, 9, 1)[0], z + B)) });
    }
    return moving;
  }, ([x, y]) => set(Math.hypot(x - 200, y - 190) < 110), () => set(false), (v) => { lift = v; set(false); });
}

/** Racks: warehouse shelves full of boxes. The box nearest the pointer slides out and lights up. */
function mountRacks({ stage, svg, read }, value) {
  const BAY = 42, BAYS = 4, ROWS = 3, D = 30, STEP = 38, C = Cam(45, 0.5, 1.32), X = BAY * BAYS, Z = STEP * ROWS;
  fit(C, [[0, 0, Z + 6], [X, D, 0], [X, 0, 0], [0, D + 14, 0]], 200, 160);
  const P = proj(C), front = facing(C), boxes = [];
  let pull = value;
  const post = (x, y, g) => put(solid(g), box(P, front, x - 1.6, y - 1.6, x + 1.6, y + 1.6, 0, Z + 4, 1, 0.5));
  const back = mk("g", {}, svg), rows = mk("g", {}, svg), posts = mk("g", {}, svg), out = mk("g", {}, svg);
  for (let b = 0; b <= BAYS; b++) post(b * BAY, 0, back);
  for (let r = 0; r < ROWS; r++) {
    const g = mk("g", {}, rows), z = r * STEP + 4;
    put(solid(g), box(P, front, -2, -2, X + 2, D + 2, z - 3, z, 2, 1.4));
    for (let b = 0; b < BAYS; b++) {
      if ((r * 5 + b * 3) % 11 === 4) continue; // one empty place, so the shelves look used
      const tall = 17 + ((r * 7 + b * 5) % 3) * 4, x0 = b * BAY + 6, w = 30 - ((r + b) % 2) * 6, s = solid(mk("g", {}, g));
      const at = P(x0 + w / 2, D, z + tall / 2);
      boxes.push({ s, home: s.g, parent: g, at, draw: (y) => put(s, box(P, front, x0, 4 + y, x0 + w, D - 3 + y, z, z + tall, 3, 1.6)), sp: spring(0), was: NaN });
    }
  }
  for (let b = 0; b <= BAYS; b++) post(b * BAY, D, posts);
  const REST = boxes[5];
  const mark = (p) => {
    let best = REST;
    if (p) best = boxes.reduce((a, b) => (Math.hypot(b.at[0] - p[0], b.at[1] - p[1]) < Math.hypot(a.at[0] - p[0], a.at[1] - p[1]) ? b : a));
    for (const b of boxes) {
      b.sp.t = b === best ? pull : 0;
      b.s.sil.classList.toggle("hi", b === best);
    }
    out.append(best.s.g); // in front of the posts while it's out
    read.textContent = p ? "picked" : "rest";
  };
  mark(null);
  return live(stage, svg, (dt) => {
    let moving = false;
    for (const b of boxes) {
      if (stepS(b.sp, dt)) moving = true;
      if (b.sp.x === b.was) continue;
      b.was = b.sp.x;
      b.draw(clamp(b.sp.x, 0, 40));
      if (b.sp.t === 0 && b.sp.x < 0.4 && b.s.g.parentNode === out) b.parent.append(b.s.g);
    }
    return moving;
  }, mark, () => mark(null), (v) => { pull = v; mark(null); });
}

export default {
  fit: { range: [16, 30, 44], tour: [[200, 190], null], mount: mountFit },
  racks: { range: [8, 13, 18], tour: [[110, 100], [190, 200], [270, 170], [230, 120], null], mount: mountRacks },
};
