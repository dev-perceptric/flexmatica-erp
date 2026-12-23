"use client"

import * as React from 'react'
import Link from 'next/link'
import { useQueryClient } from '@tanstack/react-query'
import { Ban, Mail, Pencil, Printer } from 'lucide-react'
import { formatPriceWithCurrency } from '@open-mercato/core/modules/sales/components/PriceWithCurrency'
import { PaymentDialog } from '@open-mercato/core/modules/sales/components/documents/PaymentDialog'
import { useLocale, useT } from '@open-mercato/shared/lib/i18n/context'
import { hasFeature } from '@open-mercato/shared/security/features'
import { useBackendChrome } from '@open-mercato/ui/backend/BackendChromeProvider'
import { useConfirmDialog } from '@open-mercato/ui/backend/confirm-dialog'
import { ErrorMessage, LoadingMessage, RecordNotFoundState } from '@open-mercato/ui/backend/detail'
import { ActionsDropdown, FormHeader } from '@open-mercato/ui/backend/forms'
import { Alert, AlertDescription } from '@open-mercato/ui/primitives/alert'
import { Button } from '@open-mercato/ui/primitives/button'
import { toDay } from '../../../lib/format'
import { CreateCreditNoteDialog } from './CreateCreditNoteDialog'
import { EditInvoiceDialog, type InvoiceEdits } from './EditInvoiceDialog'
import { formatDay, payableAmount } from './format'
import { InvoiceSheet } from './InvoiceSheet'
import { InvoiceStatusBadge } from './InvoiceStatusBadge'
import { OrderChangeNotice } from './OrderChangeNotice'
import { SendInvoiceDialog } from './SendInvoiceDialog'
import { useInvoice } from './useInvoice'
import { INVOICES_KEY, useInvoiceActions } from './useInvoiceActions'

const LIST = '/backend/invoices'

export default function InvoiceDetail({ id }: { id: string }) {
  const t = useT()
  const locale = useLocale()
  const queryClient = useQueryClient()
  const { payload } = useBackendChrome()
  const { confirm, ConfirmDialogElement } = useConfirmDialog()
  const { data, isLoading, error, refetch } = useInvoice(id)
  const { busy, send } = useInvoiceActions()
  const [open, setOpen] = React.useState<'edit' | 'payment' | 'send' | 'credit' | null>(null)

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

  const { invoice, order, creditNotes } = data
  const isCanceled = invoice.status === 'canceled'
  const canManagePayments = hasFeature(payload?.grantedFeatures, 'sales.payments.manage')
  const canRecordPayment = Boolean(order.id) && !isCanceled && Number(invoice.due) > 0 && canManagePayments
  const money = (amount: string) => formatPriceWithCurrency(amount, invoice.currency, '—', locale)
  const change = (body: Record<string, unknown>, message: string) =>
    send({ method: 'PUT', url: `/api/invoicing/invoices/${invoice.id}`, body, updatedAt: invoice.updatedAt }, message)

  const saveEdits = async (edits: InvoiceEdits) => {
    if (await change(edits, t('invoicing.edit.saved', 'Invoice saved.'))) setOpen(null)
  }
  const sendEmail = async (message: { to: string; message?: string }) => {
    if (await send({ method: 'POST', url: `/api/invoicing/invoices/${invoice.id}/send`, body: message }, t('invoicing.send.done', 'Invoice sent.'))) setOpen(null)
  }
  const createCreditNote = async (note: string) => {
    const saved = await send(
      { method: 'POST', url: '/api/invoicing/credit-notes', body: { invoiceId: invoice.id, today: toDay(new Date()), ...(note ? { note } : {}) }, resourceKind: 'sales.credit_memo' },
      t('invoicing.creditNote.created', 'Credit note created.'),
    )
    if (saved) setOpen(null)
  }
  const recordRefund = async (amount: string) => {
    const confirmed = await confirm({
      title: t('invoicing.refund.title', 'Record a refund of {amount}?', { amount: money(amount) }),
      text: t('invoicing.refund.text', 'This only records it. Please send the money back to your customer yourself.'),
      confirmText: t('invoicing.refund.button', 'Record refund'),
      cancelText: t('invoicing.actions.close', 'Close'),
    })
    if (confirmed) await send({ method: 'POST', url: `/api/invoicing/invoices/${invoice.id}/refund`, body: { amount: payableAmount(amount, invoice.currency) } }, t('invoicing.refund.done', 'Refund recorded.'))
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
            {isCanceled ? null : (
              <Button type="button" variant="outline" onClick={() => setOpen('send')}>
                <Mail aria-hidden="true" />
                {t('invoicing.send.button', 'Send')}
              </Button>
            )}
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

      <OrderChangeNotice
        change={invoice.orderChange}
        action={invoice.creditable ? (
          <Button type="button" size="sm" onClick={() => setOpen('credit')}>{t('invoicing.creditNote.createFor', 'Credit {amount}', { amount: money(invoice.creditable) })}</Button>
        ) : null}
      />
      {invoice.refundDue ? (
        <Alert variant="info">
          <AlertDescription className="flex flex-wrap items-center justify-between gap-3">
            <span className="min-w-0 flex-1 basis-64">{t('invoicing.refund.notice', 'The customer has paid {amount} more than this order comes to.', { amount: money(invoice.refundDue) })}</span>
            {canManagePayments ? (
              <Button type="button" size="sm" variant="outline" disabled={busy} onClick={() => { void recordRefund(invoice.refundDue as string) }}>{t('invoicing.refund.button', 'Record refund')}</Button>
            ) : null}
          </AlertDescription>
        </Alert>
      ) : null}
      <div className="space-y-1 text-sm text-muted-foreground">
        {order.id ? (
          <p>
            {t('invoicing.detail.madeFrom', 'Made from order')}{' '}
            <Link className="font-medium text-foreground underline underline-offset-4" href={`/backend/sales/orders/${order.id}`}>{order.number}</Link>
          </p>
        ) : null}
        {creditNotes.map((creditNote) => (
          <p key={creditNote.id}>
            {t('invoicing.creditNote.title', 'Credit note')}{' '}
            <Link className="font-medium text-foreground underline underline-offset-4" href={`/backend/credit-notes/${creditNote.id}`}>{creditNote.number}</Link>
            {` · ${money(creditNote.total)}`}
            {creditNote.canceled ? ` · ${t('invoicing.status.canceled', 'Canceled')}` : ''}
          </p>
        ))}
        {invoice.sentAt ? <p>{t('invoicing.send.sentOn', 'Emailed on {date}', { date: formatDay(invoice.sentAt.slice(0, 10), locale) })}</p> : null}
      </div>

      <div className="max-w-4xl rounded-lg border bg-card p-6 sm:p-10">
        <InvoiceSheet document={data} />
      </div>

      {open === 'edit' ? <EditInvoiceDialog dueDate={invoice.dueDate} note={invoice.note} busy={busy} onSave={(edits) => { void saveEdits(edits) }} onClose={() => setOpen(null)} /> : null}
      {open === 'send' ? <SendInvoiceDialog email={invoice.billTo.email} sharePath={data.sharePath} busy={busy} onSend={(message) => { void sendEmail(message) }} onClose={() => setOpen(null)} /> : null}
      {open === 'credit' && invoice.creditable ? (
        <CreateCreditNoteDialog amount={money(invoice.creditable)} invoiceNumber={invoice.number} busy={busy} onCreate={(note) => { void createCreditNote(note) }} onClose={() => setOpen(null)} />
      ) : null}
      {open === 'payment' && order.id ? (
        <PaymentDialog
          open
          mode="create"
          payment={{ amount: payableAmount(invoice.due, invoice.currency), receivedAt: new Date().toISOString() }}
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
