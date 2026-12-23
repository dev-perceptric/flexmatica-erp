import type { Picture, Stops } from './scene'
import { LAP } from './hairline/stage'

/** Hairline's own figures also say what is under the pointer. We don't show that. */
type Borrowed = typeof import('./hairline/loupe').mount
const borrowed = (mount: Borrowed, value: number, tour: Stops = LAP): Picture => ({
  tour,
  mount: ({ stage, svg }) => mount({ stage, svg, read: { textContent: '' } }, value).destroy,
})

/** Every picture, loaded only when a page shows it. */
export const PICTURES = {
  shop: () => import('./figures/shop').then((file) => file.default),
  rack: () => import('./figures/rack').then((file) => file.default),
  shelves: () => import('./figures/shelves').then((file) => file.default),
  carton: () => import('./figures/carton').then((file) => file.default),
  people: () => import('./figures/people').then((file) => file.default),
  badges: () => import('./figures/badges').then((file) => file.default),
  truck: () => import('./figures/truck').then((file) => file.default),
  papers: () => import('./figures/papers').then((file) => file.default),
  coins: () => import('./figures/coins').then((file) => file.default),
  clipboard: () => import('./figures/clipboard').then((file) => file.default),
  stamp: () => import('./figures/stamp').then((file) => file.default),
  bars: () => import('./figures/bars').then((file) => file.default),
  loupe: () => import('./hairline/loupe').then((file) => borrowed(file.mount, 1.8)),
  plug: () => import('./hairline/plug').then((file) => borrowed(file.mount, 0.6)),
} satisfies Record<string, () => Promise<Picture>>

export type PictureName = keyof typeof PICTURES
