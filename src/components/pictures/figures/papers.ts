import { circ, poly, rrect, type Vec2 } from '../hairline/iso'
import { put, solid } from '../hairline/stage'
import { block, corners, group, line, lit, onZ, path, scene, set, several, type Picture } from '../scene'

const SHEETS = 4, WIDE = 58, LONG = 74, STEP = 9, OPEN = 24

/** Invoices in a pile. The ones above the pointer lift, so the one you point at can be read. */
const papers: Picture = {
  tour: [[200, 237], [200, 186], [200, 84], null],
  mount(els) {
    const s = scene([...corners(0, 0, 0, WIDE, LONG, SHEETS * STEP), ...corners(0, 0, 0, WIDE, LONG, SHEETS * STEP + OPEN * 0.7)]), { P } = s
    const g = group(els.svg)
    const sheets = Array.from({ length: SHEETS }, () => ({ sheet: solid(g), head: path(g, 'nf lo'), rows: path(g, 'nf lo'), total: path(g, 'nf') }))
    return several(els, {
      at: sheets.map((_, i) => P(WIDE, LONG, i * STEP + 2)),
      rest: [0.12, 0.3, 0.1, 0.5],
      bright: SHEETS - 1,
      draw(out, bright) {
        let z = 0
        sheets.forEach(({ sheet, head, rows, total }, i) => {
          // What is picked opens the gap above it, and slides a little toward the reader.
          const shift = i === SHEETS - 1 ? 0 : out[i] * 5, top = z + 1.2, x = i % 2 ? 1.5 : 0
          put(sheet, block(s, x + shift, shift, x + WIDE + shift, LONG + shift, z, top, 3, 1.6))
          const at = (a: number, b: number): [number, number, number] => [x + a + shift, b + shift, top]
          const seal = circ(4.6, 32).map((q): Vec2 => P(x + 11 + shift + q.u, 12 + shift + q.v, top))
          set(head, poly(seal) + line(P, at(34, 9), at(50, 9)) + line(P, at(40, 14), at(50, 14)))
          set(rows, [26, 33, 40, 47].map((y, row) => line(P, at(7, y), at([32, 26, 34, 22][row], y)) + line(P, at(43, y), at(50, y))).join(''))
          set(total, poly(onZ(P, rrect(x + 32 + shift, 56 + shift, x + 51 + shift, 65 + shift, 1.6), top)))
          lit(sheet.sil, i === bright); lit(total, i === bright)
          z += STEP + (i < SHEETS - 1 ? out[i] * OPEN : 0)
        })
      },
    })
  },
}
export default papers
