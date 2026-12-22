"use client"

import * as React from 'react'
import Link from 'next/link'
import { Ban, Printer } from 'lucide-react'
import { useT } from '@open-mercato/shared/lib/i18n/context'
import { useConfirmDialog } from '@open-mercato/ui/backend/confirm-dialog'
import { ErrorMessage, LoadingMessage, RecordNotFoundState } from '@open-mercato/ui/backend/detail'
import { ActionsDropdown, FormHeader } from '@open-mercato/ui/backend/forms'
import { Button } from '@open-mercato/ui/primitives/button'
import { CreditNoteSheet } from './CreditNoteSheet'
import { CreditNoteStatus } from './CreditNotesTable'
import { useCreditNote } from './useInvoice'
import { useInvoiceActions } from './useInvoiceActions'

const LIST = '/backend/credit-notes'

export default function CreditNoteDetail({ id }: { id: string }) {
  const t = useT()
  const { confirm, ConfirmDialogElement } = useConfirmDialog()
  const { data, isLoading, error, refetch } = useCreditNote(id)
  const { busy, send } = useInvoiceActions()

  if (isLoading) return <LoadingMessage label={t('invoicing.creditNote.loading', 'Loading credit note…')} />
  if (error) {
    return (
      <ErrorMessage
        label={t('invoicing.creditNote.loadError', 'We could not load this credit note.')}
        action={<Button variant="outline" size="sm" onClick={() => { void refetch() }}>{t('invoicing.actions.retry', 'Try again')}</Button>}
      />
    )
  }
  if (!data) return <RecordNotFoundState label={t('invoicing.errors.creditNoteNotFound', 'We could not find this credit note.')} backHref={LIST} backLabel={t('invoicing.creditNote.backToList', 'Back to credit notes')} />

  const { creditNote } = data
  const cancel = async () => {
    const confirmed = await confirm({
      title: t('invoicing.creditNote.cancelTitle', 'Cancel this credit note?'),
      text: t('invoicing.creditNote.cancelText', 'It keeps its number and stays in your list. The invoice goes back to the amount before it.'),
      confirmText: t('invoicing.creditNote.cancel', 'Cancel credit note'),
      cancelText: t('invoicing.creditNote.keep', 'Keep credit note'),
      variant: 'destructive',
    })
    if (!confirmed) return
    await send(
      { method: 'PUT', url: `/api/invoicing/credit-notes/${creditNote.id}`, body: { cancel: true }, updatedAt: creditNote.updatedAt, resourceKind: 'sales.credit_memo' },
      t('invoicing.creditNote.canceled', 'Credit note canceled.'),
    )
  }

  return (
    <div className="space-y-6">
      <FormHeader
        mode="detail"
        backHref={LIST}
        backLabel={t('invoicing.creditNote.backToList', 'Back to credit notes')}
        entityTypeLabel={t('invoicing.creditNote.title', 'Credit note')}
        title={creditNote.number}
        statusBadge={<CreditNoteStatus canceled={creditNote.canceled} />}
        actionsContent={(
          <div className="flex flex-wrap items-center gap-2">
            <Button asChild variant="outline">
              <Link href={`/credit-notes/${creditNote.id}/print`} target="_blank">
                <Printer aria-hidden="true" />
                {t('invoicing.actions.print', 'Print or save as PDF')}
              </Link>
            </Button>
            {creditNote.canceled ? null : (
              <ActionsDropdown items={[{ id: 'cancel', label: t('invoicing.creditNote.cancel', 'Cancel credit note'), icon: Ban, destructive: true, disabled: busy, onSelect: () => { void cancel() } }]} />
            )}
          </div>
        )}
      />
      {creditNote.invoiceId ? (
        <p className="text-sm text-muted-foreground">
          {t('invoicing.creditNote.forInvoice', 'For invoice')}{' '}
          <Link className="font-medium text-foreground underline underline-offset-4" href={`/backend/invoices/${creditNote.invoiceId}`}>{creditNote.invoiceNumber}</Link>
        </p>
      ) : null}
      <div className="max-w-4xl rounded-lg border bg-card p-6 sm:p-10"><CreditNoteSheet document={data} /></div>
      {ConfirmDialogElement}
    </div>
  )
}
