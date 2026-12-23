import { fillet, lerp, open, poly, rad, ringAt, rings, rrect, run, type Vec2, type Vec3 } from '../hairline/iso'
import { put, solid } from '../hairline/stage'
import { ball, block, closer, corners, group, line, path, round, scene, set, windowOf, type Picture } from '../scene'

const W = 52, D = 42, H = 30, FLAP = 18

/** An open box. Its flaps fold back and what you sell comes up out of it: a mug, a plant and a small parcel. */
const carton: Picture = {
  tour: [[200, 169], [52, 56], null],
  mount(els) {
    const { svg } = els
    const s = scene(corners(-FLAP * 0.75, -FLAP * 0.75, 0, W + FLAP * 0.75, D + FLAP * 0.75, H + 22)), { P, front } = s
    const g = group(svg)
    const [ring, inner] = rings(0, 0, W, D, 1.6, 1.4)
    put(solid(g), block(s, 0, 0, W, D, 0, H, 1.6, 1.4))
    const mouth = poly(ringAt(P, inner, H))
    set(path(g, 'sil'), mouth)
    const inside = windowOf(svg, g)
    set(inside.shape, mouth)
    set(path(inside.g, 'nf lo'), line(P, [1.4, 1.4, H], [1.4, 1.4, 6]) + line(P, [1.4, 1.4, 14], [W, 1.4, 14]) + line(P, [1.4, 1.4, 14], [1.4, D, 14]))
    const back = [path(g, 'sil'), path(g, 'sil')]
    const goods = group(g)
    const crate = solid(goods), pot = solid(goods), leaf = ball(goods, 11.5), sprig = path(goods, 'nf lo'), mug = solid(goods), handle = path(goods, 'nf sil')

    // The two walls on this side hide what is still inside.
    const near = run(ring, front)
    set(path(g, 'sil'), poly([...ringAt(P, near, H), ...ringAt(P, near, 0).reverse()]))
    set(path(g, 'nf lo'), poly(rrect(W * 0.52, 7, W - 6, 19, 1.4).map((q): Vec2 => P(q.u, D, q.v))) + [10, 13, 16].map((z) => line(P, [W * 0.52 + 3, D, z], [W - (z === 16 ? 9 : 14), D, z])).join(''))
    const nearFlaps = [path(g, 'sil'), path(g, 'sil')]

    /** A flap on one edge. At 0 degrees it lies closed, at 90 it stands up, and past that it leans out. */
    const flap = (a: Vec3, b: Vec3, away: Vec2, degrees: number) => {
      const reach = -Math.cos(rad(degrees)) * FLAP, up = Math.sin(rad(degrees)) * FLAP
      const tip = ([x, y, z]: Vec3, other: Vec3): Vec3 => [x + away[0] * reach + (other[0] - x) * 0.05, y + away[1] * reach + (other[1] - y) * 0.05, z + up]
      return poly(fillet([P(...a), P(...b), P(...tip(b, a)), P(...tip(a, b))], [0.5, 0.5, 5, 5]))
    }
    return closer(els, {
      at: P(W / 2, D / 2, H),
      rest: 0.3,
      draw(value) {
        const wide = lerp(96, 148, value)
        set(back[0], flap([1, 0, H], [W - 1, 0, H], [0, -1], wide)); set(back[1], flap([0, 1, H], [0, D - 1, H], [-1, 0], wide))
        set(nearFlaps[0], flap([1, D, H], [W - 1, D, H], [0, 1], lerp(128, 158, value))); set(nearFlaps[1], flap([W, 1, H], [W, D - 1, H], [1, 0], lerp(128, 158, value)))
        // They come up one after the other.
        const up = (turn: number, by: number) => H - by * lerp(1, 0, Math.max(0, Math.min(1, value * 1.5 - turn * 0.25)))
        const c = up(0, 14)
        put(crate, block(s, 5, 6, 23, 22, c - 8, c + 7, 1.6, 1.2))
        const p = up(1, 17)
        put(pot, round(s, 37, 13, 5, p - 6, p + 4, 6.5)); leaf(P(37, 13, p + 12)); set(sprig, open([P(37, 13, p + 5), P(37, 13, p + 14)]) + line(P, [37, 13, p + 9], [40.5, 13, p + 13]) + line(P, [37, 13, p + 7], [33.6, 13, p + 10]))
        const m = up(2, 16)
        put(mug, round(s, 24, 31, 6.6, m - 8, m + 7, 6.6)); mug.sil.classList.add('hi'); handle.classList.add('hi')
        set(handle, open(Array.from({ length: 11 }, (_, i): Vec2 => { const a = rad(-90 + i * 18), away = 4.6 + 3.6 * Math.cos(a); return P(24 + away, 31 - away, m + 0.5 + 4.4 * Math.sin(a)) })))
      },
    })
  },
}
export default carton
