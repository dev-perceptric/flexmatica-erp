import { Cam, circ, facing, fit, hull, open, poly, prism, proj, r2, rings, ringAt, rrect, run, seg, type PrismPaths, type Projector, type Ring, type Sample, type Vec2, type Vec3 } from './hairline/iso'
import { spring, stepS, tdone, tset, tval, tween } from './hairline/motion'
import { disposer, mk, pointer, register } from './hairline/stage'

/** Shared by our own pictures. A picture draws once, then answers the pointer, or a tour that plays the pointer's part. */
export type Els = { stage: HTMLElement; svg: SVGSVGElement }
export type Stops = ReadonlyArray<Vec2 | null>
/** Draws into the svg and returns what stops it. `tour` is where the pointer would go, in a box of 400 by 320. */
export type Picture = { mount: (els: Els) => () => void; tour: Stops }

export type Scene = { P: Projector; front: (sample: Sample) => boolean; S: number }

/** Every corner of a block, to work out how much room a picture needs. */
export const corners = (x0: number, y0: number, z0: number, x1: number, y1: number, z1: number): Vec3[] =>
  [x0, x1].flatMap((x) => [y0, y1].flatMap((y) => [z0, z1].map((z): Vec3 => [x, y, z])))

/** The camera, set so that `room` fills the middle of the picture. Every picture comes out the same size this way. */
export function scene(room: Vec3[]): Scene {
  const project = proj(Cam(45, 0.5, 1)), flat = room.map((corner) => project(...corner))
  const span = (axis: 0 | 1) => Math.max(...flat.map((p) => p[axis])) - Math.min(...flat.map((p) => p[axis]))
  const S = Math.min(286 / span(0), 232 / span(1))
  const camera = Cam(45, 0.5, S)
  fit(camera, room, 200, 160)
  return { P: proj(camera), front: facing(camera), S }
}

/** A block standing on the ground. */
export function block({ P, front }: Scene, x0: number, y0: number, x1: number, y1: number, z0: number, z1: number, r = 2, b = 1): PrismPaths {
  const [ring, inner] = rings(x0, y0, x1, y1, r, b)
  return prism(P, front, ring, inner, z0, z1)
}

const moved = (ring: Ring, x: number, y: number): Ring => ring.map((q) => ({ ...q, u: q.u + x, v: q.v + y }))

/** A round block: a coin, a pot, a knob. `top` makes it narrower or wider at the top. */
export function round({ P, front }: Scene, x: number, y: number, r: number, z0: number, z1: number, top = r, b = Math.min(1.2, top / 4)): PrismPaths {
  const foot = moved(circ(r, 40), x, y), lid = moved(circ(top, 40), x, y), inner = moved(circ(top - b, 40), x, y)
  return { sil: poly(hull(ringAt(P, foot, z0).concat(ringAt(P, lid, z1)))), crease: open(ringAt(P, run(inner, front), z1)) }
}

/** On a standing face, the edges that meet its top or its side: they lie inside the outline. */
const inside = (q: Sample) => 0.375 * q.nu + 0.307 * q.nv > 0
/** A flat shape on a wall that faces the lower left (`y` is fixed) or the lower right (`x` is fixed). */
export const onY = (P: Projector, ring: Ring, y: number): Vec2[] => ring.map((q) => P(q.u, y, q.v))
export const onX = (P: Projector, ring: Ring, x: number): Vec2[] => ring.map((q) => P(x, q.u, q.v))
export const onZ = (P: Projector, ring: Ring, z: number): Vec2[] => ringAt(P, ring, z)

/** A plate standing up and facing the lower left, from `y0` at the back to `y1` in front. */
export function plateY({ P }: Scene, x0: number, z0: number, x1: number, z1: number, y0: number, y1: number, r = 2, b = 1): PrismPaths {
  const ring = rrect(x0, z0, x1, z1, r), inner = rrect(x0 + b, z0 + b, x1 - b, z1 - b, Math.max(0.3, r - b))
  return { sil: poly(hull(onY(P, ring, y0).concat(onY(P, ring, y1)))), crease: open(onY(P, run(inner, inside), y1)) }
}

export const line = (P: Projector, a: Vec3, b: Vec3): string => seg(P(...a), P(...b))
export const path = (parent: Element, cls = ''): SVGPathElement => mk('path', cls ? { class: cls } : {}, parent)
export const set = (el: Element, d: string): void => el.setAttribute('d', d)
export const lit = (el: Element, on: boolean): void => { el.classList.toggle('hi', on) }
export const group = (parent: Element): SVGGElement => mk('g', {}, parent)

/** Moves a round shape to a point of the picture. */
export const moveTo = (el: Element, [x, y]: Vec2): void => { el.setAttribute('cx', String(r2(x))); el.setAttribute('cy', String(r2(y))) }

/** A ball, drawn as the circle it always looks like. */
export function ball(parent: Element, r: number, cls = 'sil'): (at: Vec2) => void {
  const el = mk('ellipse', { rx: r2(r), ry: r2(r), class: cls }, parent)
  return (at) => moveTo(el, at)
}

/** A dot lying on a level surface. It can be bright or dim. */
export function flatDotAt(parent: Element, { S }: Scene, r: number): (at: Vec2, isBright: boolean) => void {
  const el = mk('ellipse', { rx: r2(r * S), ry: r2(r * S * 0.5), class: 'dot' }, parent)
  return (at, isBright) => { moveTo(el, at); el.classList.toggle('off', !isBright) }
}

let clips = 0
/** A group that shows only what lies inside one outline, for looking into a box or through a door. */
export function windowOf(svg: SVGSVGElement, parent: Element): { g: SVGGElement; shape: SVGPathElement } {
  const id = `fx-clip${(clips += 1)}`
  const clip = mk('clipPath', { id }, mk('defs', {}, svg))
  return { shape: mk('path', {}, clip), g: mk('g', { 'clip-path': `url(#${id})` }, parent) }
}

type Several = {
  /** Where each part rests on the picture. The pointer picks the nearest one, so a part that moves never slips away from it. */
  at: Vec2[]
  /** How far each part is out when nobody points at it, from 0 to 1. */
  rest: number[]
  /** The part that is bright when nobody points at one. */
  bright: number
  /** How far the neighbours come along, by how many places away they are. */
  along?: (away: number) => number
  draw: (out: number[], bright: number) => void
}

/** One of several: the part under the pointer comes out, and the others follow from there. */
export function several({ stage, svg }: Els, { at, rest, bright, along = () => 0, draw }: Several): () => void {
  const bag = disposer()
  const parts = rest.map((value) => tween(value))
  let picked = -1
  let drawn = ''
  const loop = register(stage, (_seconds, now) => {
    const out = parts.map((part) => tval(part, now)), on = picked < 0 ? bright : picked
    const next = `${out.join()}|${on}`
    if (next !== drawn) { drawn = next; draw(out, on) }
    return parts.some((part) => !tdone(part, now))
  })
  const pick = (next: number) => {
    if (next === picked) return
    const from = next < 0 ? picked : next, now = performance.now()
    picked = next
    parts.forEach((part, i) => tset(part, next < 0 ? rest[i] : i === next ? 1 : along(Math.abs(i - next)), now, Math.abs(i - from) * 40))
    loop.wake()
  }
  const nearest = ([x, y]: Vec2) => at.reduce((best, p, i) => (Math.hypot(p[0] - x, p[1] - y) < Math.hypot(at[best][0] - x, at[best][1] - y) ? i : best), 0)
  bag.add(loop.unregister)
  bag.add(pointer(stage, { move: (p) => pick(nearest(p)), leave: () => pick(-1) }))
  bag.add(() => svg.replaceChildren())
  return bag.dispose
}

/** One movement: it goes from `rest` to 1 as the pointer comes closer to `at`. */
export function closer({ stage, svg }: Els, { at, rest, draw }: { at: Vec2; rest: number; draw: (value: number, isNear: boolean) => void }): () => void {
  const bag = disposer()
  const move = spring(rest, { k: 70, c: 15, eps: 0.002 })
  let near = false
  const loop = register(stage, (seconds) => {
    const busy = stepS(move, seconds)
    draw(Math.max(0, Math.min(1, move.x)), near)
    return busy
  })
  bag.add(loop.unregister)
  bag.add(pointer(stage, {
    move: ([x, y]) => {
      const share = Math.max(0, Math.min(1, 1.25 - Math.hypot(x - at[0], y - at[1]) / 150))
      near = share > 0.5
      move.t = rest + (1 - rest) * share
      loop.wake()
    },
    leave: () => { near = false; move.t = rest; loop.wake() },
  }))
  bag.add(() => svg.replaceChildren())
  return bag.dispose
}
