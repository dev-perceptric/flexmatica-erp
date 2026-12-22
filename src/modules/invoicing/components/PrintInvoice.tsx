"use client"

import * as React from 'react'
import { Printer } from 'lucide-react'
import { useT } from '@open-mercato/shared/lib/i18n/context'
import { ErrorMessage, LoadingMessage, RecordNotFoundState } from '@open-mercato/ui/backend/detail'
import { Button } from '@open-mercato/ui/primitives/button'
import { InvoiceSheet } from './InvoiceSheet'
import { useInvoice } from './useInvoice'

export default function PrintInvoice({ id }: { id: string }) {
  const t = useT()
  const { data, isLoading, error } = useInvoice(id)
  const number = data?.invoice.number

  React.useEffect(() => {
    // Paper is white, so the dark theme would print light text on it.
    const { classList } = document.documentElement
    const wasDark = classList.contains('dark')
    classList.remove('dark')
    return () => { if (wasDark) classList.add('dark') }
  }, [])

  React.useEffect(() => {
    if (!number) return
    // Browsers suggest the page title as the name of the PDF.
    document.title = number
    window.print()
  }, [number])

  if (isLoading) return <LoadingMessage label={t('invoicing.detail.loading', 'Loading invoice…')} />
  if (error) return <ErrorMessage label={t('invoicing.detail.loadError', 'We could not load this invoice.')} />
  if (!data) return <RecordNotFoundState label={t('invoicing.errors.notFound', 'We could not find this invoice.')} backHref="/backend/invoices" backLabel={t('invoicing.actions.backToList', 'Back to invoices')} />

  return (
    <main className="mx-auto max-w-4xl space-y-6 bg-background p-6 sm:p-10 print:max-w-none print:p-0">
      <div className="flex justify-end print:hidden">
        <Button type="button" onClick={() => window.print()}>
          <Printer aria-hidden="true" />
          {t('invoicing.actions.print', 'Print or save as PDF')}
        </Button>
      </div>
      <InvoiceSheet document={data} />
    </main>
  )
}
