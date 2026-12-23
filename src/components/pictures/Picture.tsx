"use client"

import * as React from 'react'
import { cn } from '@open-mercato/shared/lib/utils'
import { tour } from './hairline/stage'
import { inject } from './hairline/styles'
import { PICTURES, type PictureName } from './names'

/** How often a picture plays by itself before it rests. After that it still answers the pointer. */
const LAPS = 2

/**
 * A line drawing that moves. It plays a few times, rests, and answers the pointer. People who ask for less motion get
 * the still drawing. The words next to it say what it means, so screen readers skip it.
 */
export function Picture({ name, className }: { name: PictureName; className?: string }) {
  const host = React.useRef<HTMLDivElement>(null)

  React.useEffect(() => {
    const stage = host.current
    if (!stage) return
    let gone = false
    let stop = () => {}
    inject(document)
    void PICTURES[name]().then((picture) => {
      if (gone) return
      const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
      svg.setAttribute('viewBox', '0 0 400 320')
      stage.appendChild(svg)
      let laps = 0
      const playing = tour(stage, picture.tour, (stopAt) => {
        if (stopAt === picture.tour.length - 1 && (laps += 1) >= LAPS) queueMicrotask(playing.stop)
      })
      const destroy = picture.mount({ stage, svg })
      stop = () => { playing.stop(); destroy(); svg.remove() }
    }).catch(() => { /* The page works without its picture. */ })
    return () => { gone = true; stop() }
  }, [name])

  return <div ref={host} data-hairline={name} aria-hidden="true" className={cn('w-full max-w-60 [--hairline-hi:var(--foreground)]', className)} />
}
