"use client"

import * as React from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { Ban, Pencil } from 'lucide-react'
import { useLocale, useT } from '@open-mercato/shared/lib/i18n/context'
import { useConfirmDialog } from '@open-mercato/ui/backend/confirm-dialog'
import { ErrorMessage, LoadingMessage, RecordNotFoundState } from '@open-mercato/ui/backend/detail'
import { ActionsDropdown, FormHeader } from '@open-mercato/ui/backend/forms'
import { InjectionSpot } from '@open-mercato/ui/backend/injection/InjectionSpot'
import { Button } from '@open-mercato/ui/primitives/button'
import { Facts, Section } from '../../../components/records/Facts'
import { formatDay, formatMoney, formatQuantity, formatUnitCost } from '../../../lib/format'
import { lineAmount } from '../../../lib/amounts'
import type { BillPayment, BillView, Supplier } from '../types'
import { PayBillDialog, type PaymentBody } from './PayBillDialog'
import { BillStatusBadge } from './statuses'
import { useMay, usePurchasingActions, usePurchasingRecord } from './usePurchasing'

const LIST = '/backend/supplier-bills'

export default function BillDetail({ id }: { id: string }) {
  const t = useT()
  const locale = useLocale()
  const router = useRouter()
  const { data: bill, isLoading, error, refetch } = usePurchasingRecord<BillView>(`bills/${encodeURIComponent(id)}`)
  const { data: supplier } = usePurchasingRecord<Supplier>(bill ? `suppliers/${bill.supplierId}` : null)
  const { busy, send } = usePurchasingActions()
  const { confirm, ConfirmDialogElement } = useConfirmDialog()
  const may = useMay()
  const [isPaying, setPaying] = React.useState(false)

  if (isLoading) return <LoadingMessage label={t('purchasing.bills.loading', 'Loading bill…')} />
  if (error) {
    return <ErrorMessage label={t('purchasing.bills.loadOneError', 'We could not load this bill.')} action={<Button type="button" variant="outline" size="sm" onClick={() => { void refetch() }}>{t('app.actions.retry', 'Try again')}</Button>} />
  }
  if (!bill) return <RecordNotFoundState label={t('purchasing.bills.missing', 'We could not find this bill.')} backHref={LIST} backLabel={t('purchasing.bills.back', 'Back to supplier bills')} />

  const url = `/api/purchasing/bills/${bill.id}`
  const money = (amount: string) => formatMoney(amount, bill.currencyCode, locale)
  const isCanceled = bill.status === 'canceled'
  const canManage = may('bills.manage') && !isCanceled
  const change = { updatedAt: bill.updatedAt, resourceKind: 'purchasing.bill' }

  const pay = async (payment: PaymentBody) => {
    if (await send({ method: 'POST', url: `${url}/payments`, body: payment, ...change }, t('purchasing.pay.done', 'Payment recorded.'))) setPaying(false)
  }
  const removePayment = async (payment: BillPayment) => {
    const sure = await confirm({
      title: t('purchasing.pay.removeTitle', 'Delete this payment of {amount}?', { amount: money(payment.amount) }),
      text: t('purchasing.pay.removeText', 'Use this if the payment was recorded in error. No funds are transferred.'),
      confirmText: t('purchasing.pay.remove', 'Delete payment'),
      cancelText: t('app.actions.close', 'Close'),
      variant: 'destructive',
    })
    if (sure) await send({ method: 'DELETE', url: `${url}/payments`, body: { paymentId: payment.id }, ...change }, t('purchasing.pay.removed', 'Payment deleted.'))
  }
  const cancel = async () => {
    const sure = await confirm({
      title: t('purchasing.bills.cancelTitle', 'Cancel {number}?', { number: bill.number }),
      text: t('purchasing.bills.cancelText', 'It keeps its number and stays in your records, but no longer counts toward accounts payable.'),
      confirmText: t('purchasing.bills.cancel', 'Cancel bill'),
      cancelText: t('app.actions.close', 'Close'),
      variant: 'destructive',
    })
    if (sure) await send({ method: 'DELETE', url, ...change }, t('purchasing.bills.canceled', 'Bill canceled.'))
  }

  return (
    <div className="space-y-6">
      <FormHeader
        mode="detail"
        backHref={LIST}
        backLabel={t('purchasing.bills.back', 'Back to supplier bills')}
        entityTypeLabel={t('purchasing.bills.one', 'Supplier bill')}
        title={bill.number}
        statusBadge={<BillStatusBadge status={bill.status} />}
        actionsContent={canManage ? (
          <div className="flex flex-wrap items-center gap-2">
            {Number(bill.due) > 0 ? <Button type="button" onClick={() => setPaying(true)}>{t('purchasing.pay.button', 'Record payment')}</Button> : null}
            <ActionsDropdown
              items={[
                { id: 'edit', label: t('app.actions.edit', 'Edit'), icon: Pencil, onSelect: () => router.push(`${LIST}/${bill.id}/edit`) },
                ...(bill.payments.length ? [] : [{ id: 'cancel', label: t('purchasing.bills.cancel', 'Cancel bill'), icon: Ban, destructive: true, disabled: busy, onSelect: () => { void cancel() } }]),
              ]}
            />
          </div>
        ) : undefined}
      />

      <Section title={t('purchasing.orders.details', 'Details')}>
        <Facts
          items={[
            { label: t('purchasing.fields.supplier', 'Supplier'), value: <Link className="underline underline-offset-4" href={`/backend/suppliers/${bill.supplierId}`}>{bill.supplierName}</Link> },
            { label: t('purchasing.fields.supplierReference', 'Supplier reference'), value: bill.supplierReference ?? '—' },
            { label: t('purchasing.fields.billedOn', 'Bill date'), value: formatDay(bill.billedOn, locale) },
            { label: t('purchasing.fields.dueOn', 'Due date'), value: formatDay(bill.dueOn, locale) },
            ...(bill.orderId ? [{ label: t('purchasing.sheet.title', 'Purchase order'), value: may('orders.manage') || may('receipts.manage') ? <Link className="underline underline-offset-4" href={`/backend/purchase-orders/${bill.orderId}`}>{bill.orderNumber}</Link> : bill.orderNumber }] : []),
          ]}
        />
        {bill.note ? <p className="whitespace-pre-line text-sm text-muted-foreground">{bill.note}</p> : null}
      </Section>

      <Section title={t('purchasing.orders.lines', 'Order lines')}>
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b text-left text-muted-foreground">
              <th scope="col" className="py-2 pr-4 font-medium">{t('purchasing.fields.item', 'Item')}</th>
              <th scope="col" className="hidden py-2 pr-4 text-right font-medium sm:table-cell">{t('purchasing.fields.quantity', 'Quantity')}</th>
              <th scope="col" className="hidden py-2 pr-4 text-right font-medium sm:table-cell">{t('purchasing.fields.unitCost', 'Unit cost')}</th>
              <th scope="col" className="hidden py-2 pr-4 text-right font-medium sm:table-cell">{t('purchasing.fields.tax', 'Tax')}</th>
              <th scope="col" className="py-2 text-right font-medium">{t('purchasing.fields.amount', 'Amount')}</th>
            </tr>
          </thead>
          <tbody>
            {bill.lines.map((line) => (
              <tr key={line.id} className="border-b align-top">
                <td className="py-3 pr-4">
                  <p className="font-medium">{line.name}</p>
                  <p className="text-xs text-muted-foreground sm:hidden">{`${formatQuantity(line.quantity, locale)} × ${formatUnitCost(line.unitCost, bill.currencyCode, locale)}`}</p>
                </td>
                <td className="hidden py-3 pr-4 text-right tabular-nums sm:table-cell">{formatQuantity(line.quantity, locale)}</td>
                <td className="hidden py-3 pr-4 text-right tabular-nums sm:table-cell">{formatUnitCost(line.unitCost, bill.currencyCode, locale)}</td>
                <td className="hidden py-3 pr-4 text-right tabular-nums sm:table-cell">{`${formatQuantity(line.taxRate, locale)}%`}</td>
                <td className="py-3 text-right tabular-nums">{money(lineAmount(line, bill.currencyCode))}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <dl className="ml-auto w-full space-y-1 text-sm sm:w-72">
          {[
            [t('purchasing.fields.subtotal', 'Subtotal'), bill.subtotal],
            [t('purchasing.fields.tax', 'Tax'), bill.tax],
            [t('purchasing.fields.total', 'Total'), bill.total],
            [t('purchasing.billStatus.paid', 'Paid'), bill.paid],
          ].map(([label, amount]) => <div key={label} className="flex justify-between gap-6"><dt className="text-muted-foreground">{label}</dt><dd className="tabular-nums">{money(amount)}</dd></div>)}
          {isCanceled ? null : <div className="flex justify-between gap-6 border-t pt-2 text-base font-semibold"><dt>{t('purchasing.fields.left', 'Balance due')}</dt><dd className="tabular-nums">{money(bill.due)}</dd></div>}
        </dl>
      </Section>

      {bill.payments.length ? (
        <Section title={t('purchasing.pay.list', 'Payments')}>
          <ul className="divide-y text-sm">
            {bill.payments.map((payment) => (
              <li key={payment.id} className="flex flex-wrap items-center justify-between gap-3 py-3 first:pt-0 last:pb-0">
                <span className="min-w-0 break-words">{[formatDay(payment.paidOn, locale), payment.reference].filter(Boolean).join(' · ')}</span>
                <span className="flex items-center gap-3">
                  <span className="font-medium tabular-nums">{money(payment.amount)}</span>
                  {canManage ? <Button type="button" variant="outline" size="sm" disabled={busy} onClick={() => { void removePayment(payment) }}>{t('purchasing.pay.remove', 'Delete payment')}</Button> : null}
                </span>
              </li>
            ))}
          </ul>
        </Section>
      ) : null}

      {isCanceled ? null : <InjectionSpot spotId="detail:purchasing.bill:books" context={{ record: { id: bill.id, updatedAt: bill.updatedAt } }} />}

      {isPaying ? <PayBillDialog bill={bill} paymentDetails={supplier?.paymentDetails ?? null} busy={busy} onSave={(payment) => { void pay(payment) }} onClose={() => setPaying(false)} /> : null}
      {ConfirmDialogElement}
    </div>
  )
}
