import { circ, hull, lerp, open, poly, rrect, type Vec2 } from '../hairline/iso'
import { mk, put, solid } from '../hairline/stage'
import { block, closer, corners, group, line, moveTo, onX, onY, path, scene, set, windowOf, type Picture } from '../scene'
import { parcel, placeParcel } from './rack'

const WIDE = 28, BACK = 40, FLOOR = 9, ROOF = 39

/** A delivery truck, seen from behind. The door rolls up and a parcel goes in. */
const truck: Picture = {
  tour: [[297, 239], [22, 53], null],
  mount(els) {
    const { svg } = els
    const s = scene(corners(-36, 0, 0, BACK + 27, WIDE, ROOF)), { P } = s
    const g = group(svg)
    // The cab: a low nose and a sloping windscreen, then the seat behind it.
    const side = (points: Vec2[], y: number): Vec2[] => points.map(([x, z]) => P(x, y, z))
    const cab: Vec2[] = [[-36, 5], [-36, 15], [-33.5, 17.5], [-28, 29], [-26, 30.5], [-13, 30.5], [-13, 5]]
    set(path(g, 'sil'), poly(hull([...side(cab, 1), ...side(cab, WIDE - 1)])))
    set(path(g, 'nf lo'), open(side([[-36, 14], [-33.5, 16.5], [-28, 28], [-26, 29.4], [-13, 29.4]], WIDE - 1)))
    set(path(g), poly(side([[-29.5, 18], [-25.4, 26.6], [-17, 26.6], [-17, 18]], WIDE - 1)))
    set(path(g, 'nf lo'), line(P, [-31, WIDE - 1, 14], [-28, WIDE - 1, 14]) + line(P, [-15.2, WIDE - 1, 7], [-15.2, WIDE - 1, 28]))
    // The load floor and the box on it.
    put(solid(g), block(s, -14, 2, BACK + 1, WIDE - 2, 5, FLOOR, 1, 0.8))
    put(solid(g), block(s, -11, 0, BACK, WIDE, FLOOR - 1, ROOF, 2, 1.5))
    set(path(g, 'nf lo'), poly(onY(P, rrect(-5, 15, 34, 33, 2), WIDE)) + line(P, [1, WIDE, 24], [18, WIDE, 24]) + line(P, [1, WIDE, 20], [11, WIDE, 20]))
    for (const x of [-24, 27]) for (const [r, cls] of [[7, 'sil'], [3, 'lo']] as const) set(path(g, cls), poly(circ(r, 36).map((q) => P(x + q.u, WIDE + 0.4, 7 + q.v))))

    // Through the back door you see the floor, the far wall and one parcel that is already in.
    const doorway = rrect(2.4, FLOOR + 1, WIDE - 2.4, ROOF - 3, 1)
    set(path(g, 'sil'), poly(onX(P, doorway, BACK)))
    const view = windowOf(svg, g)
    set(view.shape, poly(onX(P, doorway, BACK)))
    set(path(view.g, 'nf lo'), line(P, [18, 2.4, FLOOR], [18, 2.4, ROOF]) + line(P, [18, 2.4, FLOOR + 1], [18, WIDE, FLOOR + 1]) + line(P, [18, 2.4, FLOOR + 1], [BACK, 2.4, FLOOR + 1]))
    const loaded = parcel(view.g)
    placeParcel(loaded, s, 22, 4, FLOOR + 1, [12, 11, 10])
    const door = path(view.g, 'sil'), slats = path(view.g, 'nf lo')
    for (const y of [4.5, WIDE - 4.5]) moveTo(mk('ellipse', { class: 'dot m', rx: 2, ry: 2 }, g), P(BACK + 1, y, 6.6))
    const load = parcel(g)
    load.solid.sil.classList.add('hi')

    return closer(els, {
      at: P(BACK + 6, WIDE / 2, 18),
      rest: 0.28,
      draw(value) {
        const low = lerp(FLOOR + 1, ROOF - 5, value)
        set(door, poly(onX(P, rrect(1, low, WIDE - 1, ROOF + 4, 0.8), BACK)))
        set(slats, Array.from({ length: 6 }, (_, i) => low + 4 + i * 4.4).filter((z) => z < ROOF - 3).map((z) => line(P, [BACK, 2.4, z], [BACK, WIDE - 2.4, z])).join(''))
        // Up to the height of the floor first, then toward the door.
        placeParcel(load, s, BACK + lerp(13, 3.5, Math.max(0, (value - 0.5) * 2)), 8, (FLOOR + 1) * Math.min(1, Math.max(0, value - 0.28) * 2.4), [13, 13, 11])
      },
    })
  },
}
export default truck
