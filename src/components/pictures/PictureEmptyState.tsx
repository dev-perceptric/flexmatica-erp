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
export function WithPicture({ picture, children }: { picture: PictureName; children?: React.ReactNode }) {
  return (
    <div data-with-picture="" className="flex flex-col items-center py-8">
      <Picture name={picture} className="w-56" />
      {children}
    </div>
  )
}
