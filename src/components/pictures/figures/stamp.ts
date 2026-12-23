import { circ, lerp, poly, type Vec2 } from '../hairline/iso'
import { put, solid } from '../hairline/stage'
import { ball, block, closer, corners, group, line, path, round, scene, set, type Picture } from '../scene'

const WIDE = 66, LONG = 72, X = 42, Y = 48

/** A stamp above a page that waits for a yes. It comes down when the pointer gets close, and leaves its mark when it goes. */
const stamp: Picture = {
  tour: [[225, 165], [19, 25], null],
  mount(els) {
    const s = scene([...corners(0, 0, 0, WIDE, LONG, 3), ...corners(X - 12, Y - 12, 0, X + 12, Y + 12, 58)]), { P } = s
    const g = group(els.svg)
    put(solid(g), block(s, -4, -4, WIDE + 4, LONG + 4, -3, 0, 5, 1.6))
    put(solid(g), block(s, 0, 0, WIDE, LONG, 0, 1.4, 2.5, 1.4))
    set(path(g, 'nf lo'), [9, 15, 21, 27].map((y, i) => line(P, [8, y, 1.4], [[34, 46, 41, 30][i], y, 1.4])).join('') + line(P, [6, LONG - 9, 1.4], [24, LONG - 9, 1.4]))
    const ring = (r: number) => poly(circ(r, 48).map((q): Vec2 => P(X + q.u, Y + q.v, 1.4)))
    // The page always shows where the stamp goes.
    set(path(g, 'nf dash'), ring(12.5))
    const mark = path(g, 'nf hi')
    set(mark, ring(10.5) + ring(8))
    const foot = solid(g), neck = solid(g), knob = ball(g, 13.5)
    foot.sil.classList.add('hi')
    let pressed = false
    return closer(els, {
      at: P(X, Y, 16),
      rest: 0.18,
      draw(value) {
        const z = lerp(30, 1.5, Math.min(1, value * 1.05))
        if (value > 0.9) pressed = true
        if (value < 0.19) pressed = false
        mark.style.display = pressed ? '' : 'none'
        put(foot, round(s, X, Y, 11.5, z, z + 6, 11.5, 1.4))
        put(neck, round(s, X, Y, 6, z + 6, z + 18, 3.4, 0.8))
        knob(P(X, Y, z + 24))
      },
    })
  },
}
export default stamp
