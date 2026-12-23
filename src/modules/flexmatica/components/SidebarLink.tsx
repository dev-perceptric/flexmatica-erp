"use client"

import * as React from 'react'
import Link from 'next/link'

/** A menu entry that stands on its own, above or below the groups. It looks like the entries inside them. */
export function SidebarLink({ href, label, icon, active, last = false }: { href: string; label: string; icon: React.ReactNode; active: boolean; last?: boolean }) {
  return (
    // The folded sidebar has room for the icon only. The last link stays clear of the arrow for scrolling.
    <div className={last ? '@container pb-8' : '@container'}>
      <Link
        href={href}
        title={label}
        aria-label={label}
        aria-current={active ? 'page' : undefined}
        className={`flex w-full items-center justify-center gap-2 rounded-lg px-3 py-2 text-sm font-medium @sidebar:justify-start ${active ? 'bg-muted text-foreground' : 'text-muted-foreground hover:bg-muted'}`}
      >
        <span className="flex shrink-0 items-center justify-center" aria-hidden="true">{icon}</span>
        <span className="hidden truncate @sidebar:inline">{label}</span>
      </Link>
    </div>
  )
}
