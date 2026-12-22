"use client"

import * as React from 'react'
import { useT } from '@open-mercato/shared/lib/i18n/context'
import { ErrorMessage, LoadingMessage, RecordNotFoundState } from '@open-mercato/ui/backend/detail'
import { CreditNoteSheet } from './CreditNoteSheet'
import { PrintPage } from './PrintPage'
import { useCreditNote } from './useInvoice'

export default function PrintCreditNote({ id }: { id: string }) {
  const t = useT()
  const { data, isLoading, error } = useCreditNote(id)
  if (isLoading) return <LoadingMessage label={t('invoicing.creditNote.loading', 'Loading credit note…')} />
  if (error) return <ErrorMessage label={t('invoicing.creditNote.loadError', 'We could not load this credit note.')} />
  if (!data) return <RecordNotFoundState label={t('invoicing.errors.creditNoteNotFound', 'We could not find this credit note.')} backHref="/backend/credit-notes" backLabel={t('invoicing.creditNote.backToList', 'Back to credit notes')} />
  return <PrintPage number={data.creditNote.number} printNow><CreditNoteSheet document={data} /></PrintPage>
}
