import { circ, hull, open, poly, ringAt, run, type Vec2 } from '../hairline/iso'
import { mk, put, solid } from '../hairline/stage'
import { block, corners, group, line, lit, path, moveTo, scene, set, several, type Picture } from '../scene'

/** Where each customer stands, how tall they are and how wide. The far ones come first. */
const PEOPLE = [
  { x: 4, y: 16, tall: 23, wide: 7 }, { x: 27, y: 4, tall: 19, wide: 6.4 }, { x: 22, y: 32, tall: 26, wide: 7.4 }, { x: 50, y: 18, tall: 17, wide: 6 }, { x: 48, y: 44, tall: 22, wide: 7 },
]

/** Customers waiting at a counter. The one under the pointer steps up. */
const people: Picture = {
  tour: [[129, 101], [264, 143], [172, 200], null],
  mount(els) {
    const s = scene([...corners(-6, -6, 0, 62, 56, 0), ...corners(0, 0, 0, 44, 30, 40)]), { P, front, S } = s
    const g = group(els.svg)
    put(solid(g), block(s, -8, -8, 63, 57, -3, 0, 6, 1.6))
    const all = PEOPLE.map(({ x, y, wide }) => {
      const mat = path(g, 'nf lo')
      set(mat, poly(ringAt(P, circ(wide + 2.6, 40).map((q) => ({ ...q, u: q.u + x, v: q.v + y })), 0)))
      const body = path(g, 'sil'), hem = path(g, 'nf lo'), head = mk('ellipse', { class: 'sil', rx: wide * 0.68 * S, ry: wide * 0.68 * S }, g)
      return { body, hem, head }
    })
    return several(els, {
      at: PEOPLE.map(({ x, y, tall }) => P(x, y, tall * 0.7)),
      rest: PEOPLE.map(() => 0),
      bright: 2,
      along: (away) => (away === 1 ? 0.18 : 0),
      draw: (out, bright) => PEOPLE.forEach(({ x, y, tall, wide }, i) => {
        const up = out[i] * 11, at = (r: number) => circ(r, 40).map((q) => ({ ...q, u: q.u + x, v: q.v + y }))
        // Shoulders are round: three rings, each narrower than the one below.
        const outline: Vec2[] = [...ringAt(P, at(wide), up), ...ringAt(P, at(wide * 0.86), up + tall * 0.72), ...ringAt(P, at(wide * 0.5), up + tall * 0.93)]
        set(all[i].body, poly(hull(outline)))
        set(all[i].hem, open(ringAt(P, run(at(wide * 0.93), front), up + tall * 0.12)) + line(P, [x + wide * 0.5, y + wide * 0.5, up + tall * 0.66], [x + wide * 0.62, y + wide * 0.62, up + tall * 0.2]))
        moveTo(all[i].head, P(x, y, up + tall + wide * 0.45))
        lit(all[i].body, i === bright); lit(all[i].head, i === bright)
      }),
    })
  },
}
export default people
