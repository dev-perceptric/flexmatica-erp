"use client"

import * as React from 'react'
import Link from 'next/link'
import { useQueryClient } from '@tanstack/react-query'
import { Ban, Pencil, Printer } from 'lucide-react'
import { PaymentDialog } from '@open-mercato/core/modules/sales/components/documents/PaymentDialog'
import { useT } from '@open-mercato/shared/lib/i18n/context'
import { hasFeature } from '@open-mercato/shared/security/features'
import { useBackendChrome } from '@open-mercato/ui/backend/BackendChromeProvider'
import { useConfirmDialog } from '@open-mercato/ui/backend/confirm-dialog'
import { ErrorMessage, LoadingMessage, RecordNotFoundState } from '@open-mercato/ui/backend/detail'
import { ActionsDropdown, FormHeader } from '@open-mercato/ui/backend/forms'
import { Alert, AlertDescription } from '@open-mercato/ui/primitives/alert'
import { Button } from '@open-mercato/ui/primitives/button'
import { EditInvoiceDialog, type InvoiceEdits } from './EditInvoiceDialog'
import { InvoiceSheet } from './InvoiceSheet'
import { InvoiceStatusBadge } from './InvoiceStatusBadge'
import { useInvoice } from './useInvoice'
import { INVOICES_KEY, useInvoiceActions } from './useInvoiceActions'

const LIST = '/backend/invoices'

export default function InvoiceDetail({ id }: { id: string }) {
  const t = useT()
  const queryClient = useQueryClient()
  const { payload } = useBackendChrome()
  const { confirm, ConfirmDialogElement } = useConfirmDialog()
  const { data, isLoading, error, refetch } = useInvoice(id)
  const { busy, send } = useInvoiceActions()
  const [open, setOpen] = React.useState<'edit' | 'payment' | null>(null)

  if (isLoading) return <LoadingMessage label={t('invoicing.detail.loading', 'Loading invoice…')} />
  if (error) {
    return (
      <ErrorMessage
        label={t('invoicing.detail.loadError', 'We could not load this invoice.')}
        action={<Button variant="outline" size="sm" onClick={() => { void refetch() }}>{t('invoicing.actions.retry', 'Try again')}</Button>}
      />
    )
  }
  if (!data) {
    return <RecordNotFoundState label={t('invoicing.errors.notFound', 'We could not find this invoice.')} backHref={LIST} backLabel={t('invoicing.actions.backToList', 'Back to invoices')} />
  }

  const { invoice, order } = data
  const isCanceled = invoice.status === 'canceled'
  const canRecordPayment = Boolean(order.id) && !isCanceled && Number(invoice.due) > 0 && hasFeature(payload?.grantedFeatures, 'sales.payments.manage')
  const change = (body: Record<string, unknown>, message: string) =>
    send({ method: 'PUT', url: `/api/invoicing/invoices/${invoice.id}`, body, updatedAt: invoice.updatedAt }, message)

  const saveEdits = async (edits: InvoiceEdits) => {
    if (await change(edits, t('invoicing.edit.saved', 'Invoice saved.'))) setOpen(null)
  }
  const cancel = async () => {
    const confirmed = await confirm({
      title: t('invoicing.cancel.title', 'Cancel this invoice?'),
      text: t('invoicing.cancel.text', 'It keeps its number and stays in your list. You can then make a new invoice for the order. Payments stay on the order.'),
      confirmText: t('invoicing.actions.cancelInvoice', 'Cancel invoice'),
      cancelText: t('invoicing.actions.keep', 'Keep invoice'),
      variant: 'destructive',
    })
    if (confirmed) await change({ cancel: true }, t('invoicing.cancel.done', 'Invoice canceled.'))
  }

  return (
    <div className="space-y-6">
      <FormHeader
        mode="detail"
        backHref={LIST}
        backLabel={t('invoicing.actions.backToList', 'Back to invoices')}
        entityTypeLabel={t('invoicing.sheet.title', 'Invoice')}
        title={invoice.number}
        statusBadge={<InvoiceStatusBadge status={invoice.status} />}
        actionsContent={(
          <div className="flex flex-wrap items-center gap-2">
            {canRecordPayment ? <Button type="button" onClick={() => setOpen('payment')}>{t('invoicing.actions.recordPayment', 'Record payment')}</Button> : null}
            <Button asChild variant="outline">
              <Link href={`/invoices/${invoice.id}/print`} target="_blank">
                <Printer aria-hidden="true" />
                {t('invoicing.actions.print', 'Print or save as PDF')}
              </Link>
            </Button>
            {isCanceled ? null : (
              <ActionsDropdown
                items={[
                  { id: 'edit', label: t('invoicing.edit.title', 'Edit invoice'), icon: Pencil, onSelect: () => setOpen('edit') },
                  { id: 'cancel', label: t('invoicing.actions.cancelInvoice', 'Cancel invoice'), icon: Ban, destructive: true, disabled: busy, onSelect: () => { void cancel() } },
                ]}
              />
            )}
          </div>
        )}
      />

      {order.totalChanged && !isCanceled ? (
        <Alert variant="warning">
          <AlertDescription>
            {t('invoicing.detail.orderChanged', 'The order total changed after this invoice was made. To bill the new total, cancel this invoice and create a new one from the order.')}
          </AlertDescription>
        </Alert>
      ) : null}
      {order.id ? (
        <p className="text-sm text-muted-foreground">
          {t('invoicing.detail.madeFrom', 'Made from order')}{' '}
          <Link className="font-medium text-foreground underline underline-offset-4" href={`/backend/sales/orders/${order.id}`}>{order.number}</Link>
        </p>
      ) : null}

      <div className="max-w-4xl rounded-lg border bg-card p-6 sm:p-10">
        <InvoiceSheet document={data} />
      </div>

      {open === 'edit' ? <EditInvoiceDialog dueDate={invoice.dueDate} note={invoice.note} busy={busy} onSave={(edits) => { void saveEdits(edits) }} onClose={() => setOpen(null)} /> : null}
      {open === 'payment' && order.id ? (
        <PaymentDialog
          open
          mode="create"
          payment={{ amount: invoice.due, receivedAt: new Date().toISOString() }}
          currencyCode={invoice.currency}
          orderId={order.id}
          organizationId={order.organizationId}
          tenantId={null}
          onOpenChange={(next) => { if (!next) setOpen(null) }}
          onSaved={async () => {
            setOpen(null)
            await queryClient.invalidateQueries({ queryKey: [INVOICES_KEY] })
          }}
        />
      ) : null}
      {ConfirmDialogElement}
    </div>
  )
}
