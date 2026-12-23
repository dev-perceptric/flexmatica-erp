"use client"

import { useEffect, useState } from 'react'
import { Button } from '@open-mercato/ui/primitives/button'
import { useT } from '@open-mercato/shared/lib/i18n/context'

const COOKIE = 'om_cookie_notice_ack'
const YEAR = 365 * 24 * 60 * 60

/** Tells people about the cookies once. The app only sets the ones it needs, so there is nothing to choose. */
export function GlobalNoticeBars() {
  const t = useT()
  const [open, setOpen] = useState(false)

  useEffect(() => {
    setOpen(!document.cookie.split('; ').some((entry) => entry.startsWith(`${COOKIE}=`)))
  }, [])

  if (!open) return null

  const close = () => {
    document.cookie = `${COOKIE}=ack; path=/; max-age=${YEAR}; SameSite=Lax`
    setOpen(false)
  }

  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-4 z-banner flex justify-center px-4 print:hidden">
      <div className="pointer-events-auto flex w-full max-w-2xl flex-col gap-3 rounded-lg border bg-background p-4 shadow-lg sm:flex-row sm:items-center sm:justify-between">
        <p className="text-sm text-muted-foreground">{t('notices.cookies.description', 'We only use cookies that keep you signed in and remember your settings.')}</p>
        <Button type="button" size="sm" className="self-end sm:self-auto" onClick={close}>{t('notices.cookies.dismiss', 'OK')}</Button>
      </div>
    </div>
  )
}
