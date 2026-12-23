import { lerp, open, poly, rad, rrect, type Vec2 } from '../hairline/iso'
import { put, solid } from '../hairline/stage'
import { ball, block, closer, corners, group, line, onY, path, plateY, round, scene, set, windowOf, type Picture } from '../scene'

const W = 68, D = 44, H = 42

/** A shop with our sign on the roof. As the pointer comes closer the awning rolls out, the door opens and the window fills. */
const shop: Picture = {
  tour: [[200, 198], [51, 62], null],
  mount(els) {
    const { svg } = els
    const s = scene([...corners(-7, -7, -3, W + 7, D + 20, 0), ...corners(10, D - 6, H, 50, D - 2, H + 17)]), { P } = s
    const g = group(svg)
    put(solid(g), block(s, -7, -7, W + 7, D + 20, -3, 0, 5, 1.6))
    put(solid(g), block(s, 0, 0, W, D, 0, H, 2, 1.8))
    // The mark on the sign is our own: an F of three bars.
    put(solid(g), plateY(s, 16, H, 48, H + 17, D - 6, D - 3, 3, 1.2))
    const mark = path(g, 'dot')
    set(mark, [rrect(28, H + 4, 30.6, H + 13.4, 0.8), rrect(28, H + 11, 36, H + 13.4, 0.8), rrect(28, H + 7.2, 34, H + 9.4, 0.8)].map((bar) => poly(onY(P, bar, D - 3))).join(''))
    // The side wall has one small window.
    set(path(g, 'nf lo'), poly(rrect(12, 14, 30, 28, 1.5).map((q): Vec2 => P(W, q.u, q.v))) + line(P, [W, 21, 14], [W, 21, 28]))

    const glass = rrect(5, 8, 37, 27, 1.5)
    set(path(g, 'sil'), poly(onY(P, glass, D)))
    const view = windowOf(svg, g)
    set(view.shape, poly(onY(P, glass, D)))
    const goods = [0, 1, 2].map(() => path(view.g))
    set(path(g, 'nf lo'), line(P, [3, D, 6.4], [39, D, 6.4]))

    const doorway = rrect(44, 0, 60, 28, 1.2)
    set(path(g, 'sil'), poly(onY(P, doorway, D)))
    set(path(g, 'nf lo'), line(P, [47, D, 0], [47, D, 25]) + line(P, [47, D, 25], [60, D, 25]))
    const pot = solid(g), leaves = ball(g, 11)
    put(pot, round(s, 63, D + 9, 3.6, 0, 6.5, 4.4))
    leaves(P(63, D + 9, 12))
    const door = path(g, 'sil'), pane = path(g, 'nf lo'), knob = ball(g, 1.3, 'dot m')
    const awning = path(g, 'sil'), valance = path(g, 'sil'), stripes = path(g, 'nf lo')

    return closer(els, {
      at: P(34, D, 20),
      rest: 0.3,
      draw(value) {
        const turn = rad(lerp(4, 78, value)), leaf = (along: number, z: number): Vec2 => P(44 + along * Math.cos(turn), D + along * Math.sin(turn), z)
        set(door, poly(rrect(0, 0, 16, 28, 1.2).map((q) => leaf(q.u, q.v))))
        set(pane, poly(rrect(3, 11, 13, 25, 1).map((q) => leaf(q.u, q.v))))
        knob(leaf(13.6, 8))
        goods.forEach((good, i) => {
          const tall = [9, 13, 7][i] * lerp(0.15, 1, Math.max(0, Math.min(1, value * 1.7 - i * 0.25)))
          set(good, poly(onY(P, rrect(8.5 + i * 9.4, 6, 15.5 + i * 9.4, 8 + tall, 1.2), D)))
        })
        const out = lerp(4, 15, value), low = lerp(31, 28, value), y = D + out, x0 = 1.5, x1 = W - 1.5, wide = (x1 - x0) / 7
        set(awning, poly([P(x0, D, 38), P(x1, D, 38), P(x1, y, low), P(x0, y, low)]))
        set(stripes, Array.from({ length: 6 }, (_, i) => line(P, [x0 + wide * (i + 1), D, 38], [x0 + wide * (i + 1), y, low])).join(''))
        // The edge hangs down in seven small curves.
        const hem = Array.from({ length: 7 }, (_, i) => Array.from({ length: 7 }, (_unused, k): Vec2 => P(x0 + wide * (i + k / 6), y, low - 2 - 2.6 * Math.sin((Math.PI * k) / 6)))).flat()
        set(valance, poly([P(x0, y, low), P(x1, y, low), ...hem.reverse()]) + open([P(x0, y, low), P(x1, y, low)]))
      },
    })
  },
}
export default shop
