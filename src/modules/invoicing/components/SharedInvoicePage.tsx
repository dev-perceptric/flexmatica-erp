"use client"

import * as React from 'react'
import { useQuery } from '@tanstack/react-query'
import { useT } from '@open-mercato/shared/lib/i18n/context'
import { LoadingMessage } from '@open-mercato/ui/backend/detail'
import { apiCall } from '@open-mercato/ui/backend/utils/apiCall'
import { Button } from '@open-mercato/ui/primitives/button'
import { EmptyState } from '@open-mercato/ui/primitives/empty-state'
import { PictureEmptyState } from '../../../components/pictures/PictureEmptyState'
import type { SharedInvoice } from '../types'
import { InvoiceSheet } from './InvoiceSheet'
import { PrintPage } from './PrintPage'

/** What the customer opens from the email. No account needed. */
export default function SharedInvoicePage({ id, signature }: { id: string; signature: string }) {
  const t = useT()
  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ['invoicing', 'shared', id, signature],
    queryFn: async (): Promise<SharedInvoice | null> => {
      const call = await apiCall<SharedInvoice>(`/api/invoicing/shared/${encodeURIComponent(id)}/${encodeURIComponent(signature)}`)
      if (call.status === 404) return null
      if (!call.ok || !call.result) throw new Error(`Invoice did not load: ${call.status}`)
      return call.result
    },
  })

  return (
    <>
      {/* The link is private to the customer, so search engines should leave it out. */}
      <meta name="robots" content="noindex, nofollow" />
      <meta name="referrer" content="no-referrer" />
      {isLoading ? <LoadingMessage label={t('invoicing.detail.loading', 'Loading invoice…')} /> : null}
      {error ? (
        <EmptyState
          title={t('invoicing.detail.loadError', 'We could not load this invoice.')}
          actions={<Button variant="outline" onClick={() => { void refetch() }}>{t('invoicing.actions.retry', 'Try again')}</Button>}
        />
      ) : null}
      {data === null ? (
        <PictureEmptyState picture="plug" title={t('invoicing.shared.title', 'This link does not work')} description={t('invoicing.shared.hint', 'Please ask the sender for a new one.')} />
      ) : null}
      {data ? <PrintPage number={data.invoice.number}><InvoiceSheet document={data} /></PrintPage> : null}
    </>
  )
}
