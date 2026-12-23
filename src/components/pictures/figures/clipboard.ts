import { flatDotAt, group, block, corners, line, lit, path, scene, set, several, type Picture } from '../scene'
import { put, solid } from '../hairline/stage'

const WIDE = 60, LONG = 82, ROWS = 5, UP = 11

/** An order on a clipboard, one row for each thing to pack. The box in front of the row under the pointer comes up. */
const clipboard: Picture = {
  tour: [[224, 77], [168, 141], [104, 213], null],
  mount(els) {
    const s = scene([...corners(0, 0, 0, WIDE, LONG, 6), ...corners(10, 0, 0, 20, 30, 24)]), { P } = s
    const g = group(els.svg)
    put(solid(g), block(s, 0, 0, WIDE, LONG, 0, 3, 6, 1.6))
    put(solid(g), block(s, 5, 8, WIDE - 5, LONG - 5, 3, 4.2, 2, 1.2))
    // The clip that holds the page.
    put(solid(g), block(s, WIDE / 2 - 14, 2, WIDE / 2 + 14, 13, 3, 7, 3, 1.2))
    put(solid(g), block(s, WIDE / 2 - 6, 0, WIDE / 2 + 6, 6, 7, 12, 2.6, 1.1))
    const rows = Array.from({ length: ROWS }, (_, i) => {
      const y = 20 + i * 11.4
      const words = path(g, 'nf lo')
      set(words, line(P, [23, y + 2.4, 4.2], [[44, 38, 47, 41, 35][i], y + 2.4, 4.2]) + line(P, [23, y + 5.6, 4.2], [[33, 31, 36, 30, 29][i], y + 5.6, 4.2]))
      return { y, tile: solid(g), dot: flatDotAt(g, s, 1.7) }
    })
    return several(els, {
      at: rows.map(({ y }) => P(26, y + 4, 4)),
      rest: [0, 0.35, 0, 0, 0],
      bright: 1,
      along: (away) => (away === 1 ? 0.3 : away === 2 ? 0.08 : 0),
      draw: (out, bright) => rows.forEach(({ y, tile, dot }, i) => {
        const top = 6 + out[i] * UP
        put(tile, block(s, 11, y, 19, y + 8, 4.2, top, 1.8, 1))
        lit(tile.sil, i === bright)
        dot(P(15, y + 4, top), i <= bright)
      }),
    })
  },
}
export default clipboard
