"use client"

import * as React from 'react'
import { useT } from '@open-mercato/shared/lib/i18n/context'
import { ErrorMessage, LoadingMessage, RecordNotFoundState } from '@open-mercato/ui/backend/detail'
import { InvoiceSheet } from './InvoiceSheet'
import { PrintPage } from './PrintPage'
import { useInvoice } from './useInvoice'

export default function PrintInvoice({ id }: { id: string }) {
  const t = useT()
  const { data, isLoading, error } = useInvoice(id)
  if (isLoading) return <LoadingMessage label={t('invoicing.detail.loading', 'Loading invoice…')} />
  if (error) return <ErrorMessage label={t('invoicing.detail.loadError', 'We could not load this invoice.')} />
  if (!data) return <RecordNotFoundState label={t('invoicing.errors.notFound', 'We could not find this invoice.')} backHref="/backend/invoices" backLabel={t('invoicing.actions.backToList', 'Back to invoices')} />
  return <PrintPage number={data.invoice.number} printNow><InvoiceSheet document={data} /></PrintPage>
}
