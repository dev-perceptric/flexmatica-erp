import { type Vec2 } from '../hairline/iso'
import { put, solid, type Solid } from '../hairline/stage'
import { block, corners, group, line, lit, path, scene, set, several, type Picture } from '../scene'

export const SLOT = 25, DEEP = 27, FLOOR = 25, POST = 3, WIDE = SLOT * 3, LEVELS = [5, 5 + FLOOR, 5 + FLOOR * 2], TOP = 5 + FLOOR * 2 + 24
/** The boxes, by shelf from the bottom and place from the left: width, depth and height. Two places are free. */
const BOXES: Array<{ level: number; place: number; size: [number, number, number] }> = [
  { level: 0, place: 0, size: [20, 20, 17] }, { level: 0, place: 1, size: [16, 18, 11] }, { level: 0, place: 2, size: [20, 20, 15] },
  { level: 1, place: 0, size: [15, 16, 12] }, { level: 1, place: 2, size: [19, 20, 17] },
  { level: 2, place: 0, size: [20, 20, 14] }, { level: 2, place: 1, size: [17, 18, 17] },
]
const PULL = 15

/** The frame of the rack, painted around whatever stands on its shelves: posts on the far side, shelves, posts on the near side. */
export function frame(svg: SVGSVGElement, room = PULL) {
  const s = scene(corners(-POST, 0, 0, WIDE + POST, DEEP + room * 0.6, TOP))
  const g = group(svg)
  const posts = (x: number) => [0, DEEP - POST].forEach((y) => put(solid(g), block(s, x, y, x + POST, y + POST, 0, TOP, 0.8, 0.6)))
  posts(-POST)
  const shelves = LEVELS.map((z) => {
    const level = group(g)
    put(solid(level), block(s, 0, 0, WIDE, DEEP, z - 2.6, z, 0.8, 1.6))
    return group(level)
  })
  posts(WIDE)
  return { s, g, shelves }
}

/** A box with a strip of tape and a label. */
export function parcel(parent: Element): { solid: Solid; tape: SVGPathElement } {
  return { solid: solid(parent), tape: path(parent, 'nf lo') }
}
export function placeParcel({ solid: el, tape }: ReturnType<typeof parcel>, s: ReturnType<typeof scene>, x: number, y: number, z: number, [w, d, h]: [number, number, number]) {
  const { P } = s
  put(el, block(s, x, y, x + w, y + d, z, z + h, 1.6, 1.3))
  set(tape, line(P, [x + w / 2, y + 1.6, z + h], [x + w / 2, y + d, z + h]) + line(P, [x + w / 2, y + d, z + h], [x + w / 2, y + d, z + h - 4]) + line(P, [x + 3, y + d, z + 4], [x + 7, y + d, z + 4]))
}

/** Three shelves with boxes. The box under the pointer slides out, as if someone takes it. */
const rack: Picture = {
  tour: [[138, 95], [237, 207], [101, 207], null],
  mount(els) {
    const { s, shelves } = frame(els.svg)
    const boxes = BOXES.map(({ level }) => parcel(shelves[level]))
    const corner = ({ place, size: [w, d] }: (typeof BOXES)[number]): Vec2 => [place * SLOT + (SLOT - w) / 2, DEEP - d - 1.5]
    return several(els, {
      at: BOXES.map((box) => s.P(corner(box)[0] + box.size[0] / 2, DEEP, LEVELS[box.level] + box.size[2] / 2)),
      rest: BOXES.map((_, i) => (i === 3 ? 0.55 : 0)),
      bright: 3,
      draw: (out, bright) => BOXES.forEach((box, i) => {
        const [x, y] = corner(box)
        placeParcel(boxes[i], s, x, y + out[i] * PULL, LEVELS[box.level], box.size)
        lit(boxes[i].solid.sil, i === bright)
      }),
    })
  },
}
export default rack
