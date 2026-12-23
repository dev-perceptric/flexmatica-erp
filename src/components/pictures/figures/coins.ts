import { put, solid } from '../hairline/stage'
import { block, corners, group, lit, round, scene, several, type Picture } from '../scene'

const STACKS = [{ x: 14, y: 14, coins: 6 }, { x: 40, y: 12, coins: 3 }, { x: 13, y: 40, coins: 4 }, { x: 40, y: 40, coins: 7 }]
const R = 10.5, THICK = 3.6, ROOM = 3

/** Coins on a tray, counted into stacks. The stack under the pointer opens up, coin by coin. */
const coins: Picture = {
  tour: [[200, 67], [277, 157], [200, 185], null],
  mount(els) {
    const s = scene(corners(0, 0, 0, 54, 54, 7 * (THICK + ROOM * 0.6))), { P } = s
    const g = group(els.svg)
    put(solid(g), block(s, -4, -4, 58, 58, -4, 0, 8, 2))
    const stacks = STACKS.map(({ coins: count }) => Array.from({ length: count }, () => solid(g)))
    return several(els, {
      at: STACKS.map(({ x, y, coins: count }) => P(x, y, (count * THICK) / 2)),
      rest: [0.12, 0, 0.3, 0],
      bright: 3,
      draw: (out, bright) => STACKS.forEach(({ x, y }, i) => stacks[i].forEach((coin, k) => {
        const z = k * (THICK + out[i] * ROOM), aside = ((k * 7) % 3) * 0.5 - 0.5
        put(coin, round(s, x + aside, y - aside, R, z, z + THICK, R, 2.2))
        lit(coin.sil, i === bright && k === stacks[i].length - 1)
      })),
    })
  },
}
export default coins
