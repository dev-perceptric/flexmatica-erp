"use client"

import * as React from 'react'
import { Printer } from 'lucide-react'
import { useT } from '@open-mercato/shared/lib/i18n/context'
import { Button } from '@open-mercato/ui/primitives/button'

/** A page made for paper. `printNow` opens the print window as soon as the document is there. */
export function PrintPage({ number, printNow, children }: { number: string; printNow?: boolean; children: React.ReactNode }) {
  const t = useT()

  React.useEffect(() => {
    // Paper is white, so the dark theme would print light text on it.
    const { classList } = document.documentElement
    const wasDark = classList.contains('dark')
    classList.remove('dark')
    return () => { if (wasDark) classList.add('dark') }
  }, [])

  React.useEffect(() => {
    // Browsers suggest the page title as the name of the PDF.
    document.title = number
    if (printNow) window.print()
  }, [number, printNow])

  return (
    <main className="mx-auto max-w-4xl space-y-6 bg-background p-6 sm:p-10 print:max-w-none print:p-0">
      <div className="flex justify-end print:hidden">
        <Button type="button" onClick={() => window.print()}>
          <Printer aria-hidden="true" />
          {t('invoicing.actions.print', 'Print or save as PDF')}
        </Button>
      </div>
      {children}
    </main>
  )
}
