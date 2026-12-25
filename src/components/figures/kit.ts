// What our own figures share (docs/logic.md, section 18): a camera, a base, and answers they move with. The drawing
// maths is Hairline's (src/lib/hairline, MIT), so they sit beside its figures as one family.
import { Cam, circ, clamp, facing, fit, hull, open, poly, proj, r2, ringAt, type Camera, type Projector, type Sample, type Vec2, type Vec3 } from "@/lib/hairline/iso";
import { spring, stepS, type Spring } from "@/lib/hairline/motion";
import { disposer, mk, pointer, put, register, solid, type Disposer, type Solid } from "@/lib/hairline/stage";
import { lid, slab } from "@/lib/hairline/slab";

/** What the person has answered so far: how many, a number each, and whether something is still being read. */
export type Answer = { level?: number; values?: number[]; busy?: boolean };
export type Drawn = { set(a: Answer): void; destroy(): void };
export type Draw = (stage: HTMLElement, svg: SVGSVGElement, first: Answer) => Drawn;

export type Scene = { C: Camera; P: Projector; front: (q: Sample) => boolean; g: SVGGElement; bag: Disposer };
/** The camera at 45 degrees, its middle on the points it has to show. */
export function scene(svg: SVGSVGElement, scale: number, reach: Vec3[]): Scene {
  const C = Cam(45, 0.5, scale);
  fit(C, reach, 200, 164);
  const bag = disposer();
  bag.add(() => svg.replaceChildren());
  return { C, P: proj(C), front: facing(C), g: mk("g", {}, svg), bag };
}

/** A box with rounded corners, standing from z0 to z1. */
export function box(s: Scene, x0: number, y0: number, x1: number, y1: number, r: number, lip: number) {
  const [ring, rim] = lid(x0, y0, x1, y1, r, lip);
  const el = solid(s.g);
  let was = "";
  return { el, ring, at(z0: number, z1: number) { const key = `${z0.toFixed(2)} ${z1.toFixed(2)}`; if (key !== was) { was = key; put(el, slab(s.P, s.front, ring, lip ? rim : null, z0, z1)); } } };
}
export type Box = ReturnType<typeof box>;

export const line = (s: Scene, cls = "nf lo", parent: Element = s.g) => mk("path", { class: cls }, parent);
export const flat = (s: Scene, ring: readonly Sample[], z: number) => poly(ringAt(s.P, ring, z));
export const run = (s: Scene, pts: Vec3[]) => open(pts.map((p) => s.P(p[0], p[1], p[2])));
export const show = (el: Element, on: number) => el.setAttribute("opacity", String(Math.round(clamp(on, 0, 1) * 100) / 100));
export const bright = (el: Solid, on: boolean) => el.sil.classList.toggle("hi", on);

/** Someone standing at a point: a body, a neck line and a head. */
export function person(s: Scene, parent: Element = s.g) {
  const g = mk("g", {}, parent), body = mk("path", { class: "sil" }, g), neck = line(s, "nf lo", g), head = mk("ellipse", { class: "sil", rx: "11", ry: "11" }, g);
  const round = (r: number, x: number, y: number) => circ(r, 28).map((q) => ({ ...q, u: q.u + x, v: q.v + y }));
  return {
    at(x: number, y: number, z: number, on: number) {
      show(g, on);
      if (on <= 0) return;
      const shoulders = ringAt(s.P, round(3, x, y), z + 12);
      body.setAttribute("d", poly(hull(ringAt(s.P, round(5.6, x, y), z).concat(shoulders))));
      neck.setAttribute("d", poly(shoulders));
      const c = s.P(x, y, z + 16.5);
      head.setAttribute("cx", String(r2(c[0])));
      head.setAttribute("cy", String(r2(c[1])));
    },
    light(on: boolean) { for (const e of [body, head]) e.classList.toggle("hi", on); },
    g,
  };
}

/** Things dropping into place: a soft spring that lands with a small bounce. */
export const LAND = { k: 150, c: 15, eps: 0.01 };
/** Things following an answer or the pointer. */
export const FOLLOW = { k: 110, c: 17, eps: 0.01 };
export const springs = (n: number, x: number, o = FOLLOW): Spring[] => Array.from({ length: n }, () => spring(x, o));
export const step = (list: Spring[], dt: number) => list.reduce((moving, s) => stepS(s, dt) || moving, false);

export { clamp, mk, pointer, register, solid, put, slab };
export type { Vec2 };
