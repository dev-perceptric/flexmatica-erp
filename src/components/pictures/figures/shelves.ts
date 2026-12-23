import { type Vec2 } from '../hairline/iso'
import { spring, stepS } from '../hairline/motion'
import { disposer, pointer, register } from '../hairline/stage'
import { DEEP, frame, LEVELS, parcel, placeParcel, SLOT } from './rack'
import type { Picture } from '../scene'

const SIZE: [number, number, number] = [19, 19, 15]
const OUT = SIZE[1] + 5

/** The same rack with one box and eight free places. The box comes out, travels to the place under the pointer and goes in. */
const shelves: Picture = {
  tour: [[108, 78], [286, 237], [212, 145], null],
  mount({ stage, svg }) {
    const { s, g, shelves: levels } = frame(svg, OUT)
    const box = parcel(levels[1]), last = g.appendChild(document.createElementNS('http://www.w3.org/2000/svg', 'g'))
    box.solid.sil.classList.add('hi')
    const left = (place: number) => place * SLOT + (SLOT - SIZE[0]) / 2
    const HOME: [number, number] = [1, 1]
    let goal = HOME, from = HOME
    const x = spring(left(HOME[0]), { k: 60, c: 14 }), z = spring(LEVELS[HOME[1]], { k: 60, c: 14 }), out = spring(0.25, { k: 90, c: 17, eps: 0.004 })
    const isHome = () => goal[0] === HOME[0] && goal[1] === HOME[1]

    const bag = disposer()
    const loop = register(stage, (seconds) => {
      const away = Math.abs(x.x - left(goal[0])) + Math.abs(z.x - LEVELS[goal[1]]) > 1.2
      // Out first, then across, then in. It crosses the shelves only while it is in front of them.
      out.t = away ? 1 : isHome() ? 0.25 : 0
      const inFront = out.x > 0.93
      if (inFront || !away) { x.t = left(goal[0]); z.t = LEVELS[goal[1]]; if (!away) from = goal }
      const busy = [out, x, z].map((move) => stepS(move, seconds)).some(Boolean)
      const home = away && inFront ? last : levels[away ? from[1] : goal[1]]
      if (box.solid.g.parentNode !== home) home.append(box.solid.g, box.tape)
      placeParcel(box, s, x.x, DEEP - SIZE[1] - 1.5 + Math.max(0, out.x) * OUT, z.x, SIZE)
      return busy || away
    })
    const spots = LEVELS.flatMap((height, level) => [0, 1, 2].map((place) => ({ to: [place, level] as [number, number], at: s.P(left(place) + SIZE[0] / 2, DEEP, height + 8) })))
    const go = (next: [number, number]) => { goal = next; loop.wake() }
    bag.add(loop.unregister)
    bag.add(pointer(stage, {
      move: ([px, py]: Vec2) => go(spots.reduce((best, spot) => (Math.hypot(spot.at[0] - px, spot.at[1] - py) < Math.hypot(best.at[0] - px, best.at[1] - py) ? spot : best)).to),
      leave: () => go(HOME),
    }))
    bag.add(() => svg.replaceChildren())
    return bag.dispose
  },
}
export default shelves
