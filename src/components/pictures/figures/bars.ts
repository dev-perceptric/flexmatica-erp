import { put, solid } from '../hairline/stage'
import { block, corners, group, lit, scene, several, type Picture } from '../scene'

const FULL = [16, 27, 21, 38, 31, 50], WIDE = 11, GAP = 4.5

/** The bars of a chart, still low because there is nothing to add up yet. They grow where the pointer is. */
const bars: Picture = {
  tour: [[122, 110], [223, 157], [317, 204], null],
  mount(els) {
    const long = FULL.length * (WIDE + GAP) - GAP
    const s = scene([...corners(-5, -5, -4, long + 5, 23, 0), ...corners(long - WIDE, 2, 0, long, 16, 50)]), { P } = s
    const g = group(els.svg)
    put(solid(g), block(s, -6, -5, long + 6, 23, -4, 0, 5, 1.8))
    const all = FULL.map(() => solid(g))
    return several(els, {
      at: FULL.map((_, i) => P(i * (WIDE + GAP) + WIDE / 2, 16, 4)),
      rest: [0.1, 0.22, 0.14, 0.3, 0.2, 0.38],
      bright: 5,
      along: (away) => [1, 0.82, 0.55, 0.3, 0.18, 0.12][away],
      draw: (out, bright) => FULL.forEach((full, i) => {
        const x = i * (WIDE + GAP)
        put(all[i], block(s, x, 3, x + WIDE, 15, 0, Math.max(1.4, full * out[i]), 2, 1.1))
        lit(all[i].sil, i === bright)
      }),
    })
  },
}
export default bars
