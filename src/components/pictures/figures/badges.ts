import { circ, hull, poly, rrect, type Vec2 } from '../hairline/iso'
import { put, solid } from '../hairline/stage'
import { block, corners, group, line, lit, onY, path, plateY, scene, set, several, type Picture } from '../scene'

const CARDS = 5, GAP = 14, WIDE = 46, TALL = 40, LIFT = 17
const REST = [0.1, 0.42, 0.16, 0.3, 0.05]

/** Name badges in a tray, one for each person on the team. The one under the pointer comes up. */
const badges: Picture = {
  tour: [[242, 91], [182, 158], [139, 194], null],
  mount(els) {
    const s = scene(corners(-6, -6, 0, WIDE + 6, CARDS * GAP + 2, 6 + TALL + LIFT * 0.7)), { P } = s
    const g = group(els.svg)
    put(solid(g), block(s, -6, -6, WIDE + 6, CARDS * GAP + 2, 0, 6, 4, 1.6))
    const cards = REST.map((_, i) => {
      const y = i * GAP + 4
      const slot = path(g, 'nf lo')
      set(slot, line(P, [-1, y + 1, 6], [WIDE + 1, y + 1, 6]))
      return { y, card: solid(g), hole: path(g, 'nf lo'), face: path(g, 'nf'), text: path(g, 'nf lo') }
    })
    return several(els, {
      at: cards.map(({ y }) => P(WIDE * 0.72, y, 6 + TALL * 0.9)),
      rest: REST,
      bright: 1,
      along: (away) => (away === 1 ? 0.22 : 0.04),
      draw: (out, bright) => cards.forEach(({ y, card, hole, face, text }, i) => {
        const z = 6 + out[i] * LIFT, front = y + 1.6
        put(card, plateY(s, 0, z, WIDE, z + TALL, y, front, 4, 1.3))
        set(hole, poly(onY(P, rrect(WIDE / 2 - 5, z + TALL - 6, WIDE / 2 + 5, z + TALL - 3.6, 1.2), front)))
        // A head and shoulders, then a name and a role.
        const head: Vec2[] = circ(4.2, 28).map((q) => P(13 + q.u, front, z + 22 + q.v))
        const shoulders = poly(hull([...circ(7, 28).filter((q) => q.v >= 0).map((q): Vec2 => P(13 + q.u, front, z + 9 + q.v))]))
        set(face, shoulders + poly(head))
        set(text, line(P, [25, front, z + 24], [40, front, z + 24]) + line(P, [25, front, z + 18], [36, front, z + 18]) + line(P, [25, front, z + 12], [38, front, z + 12]))
        lit(card.sil, i === bright)
      }),
    })
  },
}
export default badges
