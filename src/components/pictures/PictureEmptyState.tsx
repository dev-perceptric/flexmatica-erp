"use client"

import * as React from 'react'
import { EmptyState, type EmptyStateProps } from '@open-mercato/ui/primitives/empty-state'
import type { PictureName } from './names'
import { Picture } from './Picture'

/** An empty screen with a moving picture above its message. */
export function PictureEmptyState({ picture, ...message }: Pick<EmptyStateProps, 'title' | 'description' | 'actions'> & { picture: PictureName }) {
  return <EmptyState variant="subtle" illustration={<Picture name={picture} className="w-56" />} {...message} />
}

/** For an empty message we don't write ourselves. It keeps its words and buttons, and the picture takes the place of its icon. */
export function WithPicture({ picture, children }: { picture: PictureName; children: React.ReactNode }) {
  return (
    <div className="flex flex-col items-center py-8 [&_[data-slot=empty-state]]:border-0 [&_[data-slot=empty-state]]:bg-transparent [&_[data-slot=empty-state]]:py-3 [&_[data-slot=empty-state]>[aria-hidden=true]:first-child]:hidden">
      <Picture name={picture} className="w-56" />
      {children}
    </div>
  )
}
