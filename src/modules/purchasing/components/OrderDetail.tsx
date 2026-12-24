"use client"

import * as React from 'react'
import Link from 'next/link'
import { useRouter, useSearchParams } from 'next/navigation'
import { Ban, CircleCheck, Pencil, Printer, RotateCcw, Trash2 } from 'lucide-react'
import { useLocale, useT } from '@open-mercato/shared/lib/i18n/context'
import { useConfirmDialog } from '@open-mercato/ui/backend/confirm-dialog'
import { ErrorMessage, LoadingMessage, RecordNotFoundState } from '@open-mercato/ui/backend/detail'
import { ActionsDropdown, FormHeader } from '@open-mercato/ui/backend/forms'
import { InjectionSpot } from '@open-mercato/ui/backend/injection/InjectionSpot'
import { Alert, AlertDescription } from '@open-mercato/ui/primitives/alert'
import { Button } from '@open-mercato/ui/primitives/button'
import { CustomValues } from '../../../components/records/CustomValues'
import { Facts, Section } from '../../../components/records/Facts'
import { formatDay, formatMoney, formatQuantity, formatUnitCost } from '../../../lib/format'
import { lineAmount } from '../../../lib/amounts'
import type { Order, OrderView, ReceiptView } from '../types'
import { ReceiveDialog, type ReceiptBody } from './ReceiveDialog'
import { BillStatusBadge, OrderStatusBadge } from './statuses'
import { useMay, usePurchasingActions, usePurchasingRecord } from './usePurchasing'

const LIST = '/backend/purchase-orders'
type Step = 'place' | 'close' | 'cancel' | 'reopen'

export default function OrderDetail({ id }: { id: string }) {
  const t = useT()
  const router = useRouter()
  const startReceiving = useSearchParams()?.get('receive') === '1'
  const { data, isLoading, error, refetch } = usePurchasingRecord<OrderView>(`orders/${encodeURIComponent(id)}`)
  const { busy, send } = usePurchasingActions()
  const { confirm, ConfirmDialogElement } = useConfirmDialog()
  const may = useMay()
  const [isReceiving, setReceiving] = React.useState(startReceiving)

  if (isLoading) return <LoadingMessage label={t('purchasing.orders.loading', 'Loading purchase order…')} />
  if (error) {
    return <ErrorMessage label={t('purchasing.orders.loadOneError', 'We could not load this purchase order.')} action={<Button type="button" variant="outline" size="sm" onClick={() => { void refetch() }}>{t('app.actions.retry', 'Try again')}</Button>} />
  }
  if (!data) return <RecordNotFoundState label={t('purchasing.orders.missing', 'We could not find this purchase order.')} backHref={LIST} backLabel={t('purchasing.orders.back', 'Back to purchase orders')} />

  const { order, receipts, bills } = data
  const url = `/api/purchasing/orders/${order.id}`
  const isPlaced = ['ordered', 'partly_received', 'received'].includes(order.status)
  const canManage = may('orders.manage')
  const waitsForGoods = ['ordered', 'partly_received'].includes(order.status) && order.lines.some((line) => line.variantId && Number(line.received) < Number(line.quantity))
  const isTouched = order.shippingBilled || order.lines.some((line) => Number(line.received) > 0 || Number(line.billed) > 0)
  const hasUnbilled = order.lines.some((line) => Number(line.billed) < Number(line.quantity)) || (Number(order.shipping) > 0 && !order.shippingBilled)
  const canBill = may('bills.manage') && (isPlaced || order.status === 'closed') && hasUnbilled
  const canReceive = may('receipts.manage') && waitsForGoods

  const move = (step: Step, message: string) => send({ method: 'POST', url: `${url}/status`, body: { step }, updatedAt: order.updatedAt, resourceKind: 'purchasing.order' }, message)
  const ask = async (question: { title: string; text: string; confirmText: string; destructive?: boolean }, act: () => Promise<unknown>) => {
    const sure = await confirm({ title: question.title, text: question.text, confirmText: question.confirmText, ...(question.destructive ? { cancelText: t('app.actions.close', 'Close'), variant: 'destructive' as const } : {}) })
    if (sure) await act()
  }
  const receive = async (receipt: ReceiptBody) => {
    if (await send({ method: 'POST', url: '/api/purchasing/receipts', body: receipt, resourceKind: 'purchasing.receipt' }, t('purchasing.receive.done', 'Goods receipt posted. Inventory is updated.'))) setReceiving(false)
  }
  const cancelReceipt = (receipt: ReceiptView) => ask({
    title: t('purchasing.receipts.cancelTitle', 'Cancel {number}?', { number: receipt.number }),
    text: t('purchasing.receipts.cancelText', 'The goods are removed from inventory and the order is open for receiving again.'),
    confirmText: t('purchasing.receipts.cancel', 'Cancel goods receipt'),
    destructive: true,
  }, () => send({ method: 'DELETE', url: `/api/purchasing/receipts/${receipt.id}`, updatedAt: receipt.updatedAt, resourceKind: 'purchasing.receipt' }, t('purchasing.receipts.canceled', 'Goods receipt canceled.')))
  const remove = () => ask({
    title: t('purchasing.orders.deleteTitle', 'Delete {number}?', { number: order.number }),
    text: t('purchasing.orders.deleteText', 'It is permanently deleted.'),
    confirmText: t('app.actions.delete', 'Delete'),
    destructive: true,
  }, async () => {
    if (await send({ method: 'DELETE', url, updatedAt: order.updatedAt, resourceKind: 'purchasing.order' }, t('purchasing.orders.deleted', 'Purchase order deleted.'))) router.push(LIST)
  })

  const more = !canManage ? [] : [
    ...(order.status !== 'canceled' && order.status !== 'closed' ? [{ id: 'edit', label: t('app.actions.edit', 'Edit'), icon: Pencil, onSelect: () => router.push(`${LIST}/${order.id}/edit`) }] : []),
    ...(waitsForGoods && isTouched ? [{
      id: 'close', label: t('purchasing.orders.close', 'Close order'), icon: CircleCheck, disabled: busy,
      onSelect: () => { void ask({ title: t('purchasing.orders.closeTitle', 'Close {number}?', { number: order.number }), text: t('purchasing.orders.closeText', 'Close the order when no further deliveries are expected. You can reopen it later.'), confirmText: t('purchasing.orders.close', 'Close order') }, () => move('close', t('purchasing.orders.closed', 'Order closed.'))) },
    }] : []),
    ...(['closed', 'canceled'].includes(order.status) ? [{ id: 'reopen', label: t('purchasing.orders.reopen', 'Reopen order'), icon: RotateCcw, disabled: busy, onSelect: () => { void move('reopen', t('purchasing.orders.reopened', 'Order reopened.')) } }] : []),
    ...(isPlaced && !isTouched ? [{
      id: 'cancel', label: t('purchasing.orders.cancel', 'Cancel order'), icon: Ban, destructive: true, disabled: busy,
      onSelect: () => { void ask({ title: t('purchasing.orders.cancelTitle', 'Cancel {number}?', { number: order.number }), text: t('purchasing.orders.cancelText', 'It keeps its number and stays in your records. Please inform your supplier.'), confirmText: t('purchasing.orders.cancel', 'Cancel order'), destructive: true }, () => move('cancel', t('purchasing.orders.canceled', 'Order canceled.'))) },
    }] : []),
    ...(['draft', 'canceled'].includes(order.status) ? [{ id: 'delete', label: t('app.actions.delete', 'Delete'), icon: Trash2, destructive: true, disabled: busy, onSelect: () => { void remove() } }] : []),
  ]

  return (
    <div className="space-y-6">
      <FormHeader
        mode="detail"
        backHref={LIST}
        backLabel={t('purchasing.orders.back', 'Back to purchase orders')}
        entityTypeLabel={t('purchasing.sheet.title', 'Purchase order')}
        title={order.number}
        statusBadge={<OrderStatusBadge status={order.status} />}
        actionsContent={(
          <div className="flex flex-wrap items-center gap-2">
            {canManage && order.status === 'draft' ? <Button type="button" disabled={busy} onClick={() => { void move('place', t('purchasing.orders.placed', 'Order placed.')) }}>{t('purchasing.orders.place', 'Place order')}</Button> : null}
            {canReceive ? <Button type="button" onClick={() => setReceiving(true)}>{t('purchasing.receive.button', 'Receive goods')}</Button> : null}
            {canBill ? <Button asChild variant={canReceive ? 'outline' : 'default'}><Link href={`/backend/supplier-bills/create?orderId=${order.id}`}>{t('purchasing.bills.addForOrder', 'Add bill')}</Link></Button> : null}
            <Button asChild variant="outline">
              <Link href={`/purchase-orders/${order.id}/print`} target="_blank"><Printer aria-hidden="true" />{t('app.actions.print', 'Print or save as PDF')}</Link>
            </Button>
            {more.length ? <ActionsDropdown items={more} /> : null}
          </div>
        )}
      />

      <InjectionSpot spotId="detail:purchasing.order:notice" context={{ kind: 'purchase_order', record: { id: order.id, updatedAt: order.updatedAt, status: order.status } }} />
      {order.status === 'draft' ? <Alert variant="info"><AlertDescription>{t('purchasing.orders.draftHint', 'This is a draft. Send it to your supplier, then place it here to track the incoming delivery.')}</AlertDescription></Alert> : null}

      <OrderFacts view={data} />
      <OrderLines order={order} />

      {receipts.length ? (
        <Section title={t('purchasing.receipts.title', 'Goods receipts')}>
          <ul className="divide-y text-sm">
            {receipts.map((receipt) => <ReceiptRow key={receipt.id} receipt={receipt} order={order} onCancel={may('receipts.manage') && !receipt.canceledAt ? () => { void cancelReceipt(receipt) } : undefined} busy={busy} />)}
          </ul>
        </Section>
      ) : null}
      {bills?.length ? <OrderBills bills={bills} /> : null}

      {isReceiving && canReceive ? <ReceiveDialog order={order} busy={busy} onSave={(receipt) => { void receive(receipt) }} onClose={() => setReceiving(false)} /> : null}
      {ConfirmDialogElement}
    </div>
  )
}

function OrderFacts({ view: { order, baseCurrency } }: { view: OrderView }) {
  const t = useT()
  const locale = useLocale()
  const may = useMay()
  return (
    <Section title={t('purchasing.orders.details', 'Details')}>
      <Facts
        items={[
          { label: t('purchasing.fields.supplier', 'Supplier'), value: may('suppliers.view') ? <Link className="underline underline-offset-4" href={`/backend/suppliers/${order.supplierId}`}>{order.supplierName}</Link> : order.supplierName },
          { label: t('purchasing.fields.expectedOn', 'Expected delivery date'), value: formatDay(order.expectedOn, locale) },
          { label: t('purchasing.fields.orderedOn', 'Order date'), value: formatDay(order.orderedAt?.slice(0, 10), locale) },
          { label: t('purchasing.fields.total', 'Total'), value: formatMoney(order.total, order.currencyCode, locale) },
          ...(baseCurrency && baseCurrency !== order.currencyCode ? [{ label: t('purchasing.fields.exchangeRate', 'Exchange rate (1 {currency} in {base})', { currency: order.currencyCode, base: baseCurrency }), value: formatQuantity(order.exchangeRate, locale) }] : []),
        ]}
      />
      <CustomValues entityId="purchasing:purchasing_order" values={order.custom} />
      {order.note ? <p className="whitespace-pre-line text-sm text-muted-foreground">{order.note}</p> : null}
    </Section>
  )
}

function OrderLines({ order }: { order: Order }) {
  const t = useT()
  const locale = useLocale()
  const money = (amount: string) => formatMoney(amount, order.currencyCode, locale)
  const count = (quantity: string) => formatQuantity(quantity, locale)
  const cell = 'hidden py-3 pr-4 text-right tabular-nums sm:table-cell'
  const head = 'hidden py-2 pr-4 text-right font-medium sm:table-cell'
  const labels = { ordered: t('purchasing.fields.ordered', 'Ordered'), received: t('purchasing.fields.received', 'Received'), billed: t('purchasing.fields.billed', 'Billed') }

  return (
    <Section title={t('purchasing.orders.lines', 'Order lines')}>
      <table className="w-full text-sm">
        <thead>
          <tr className="border-b text-left text-muted-foreground">
            <th scope="col" className="py-2 pr-4 font-medium">{t('purchasing.fields.item', 'Item')}</th>
            <th scope="col" className={head}>{labels.ordered}</th>
            <th scope="col" className={head}>{labels.received}</th>
            <th scope="col" className={head}>{labels.billed}</th>
            <th scope="col" className={head}>{t('purchasing.fields.unitCost', 'Unit cost')}</th>
            <th scope="col" className="py-2 text-right font-medium">{t('purchasing.fields.amount', 'Amount')}</th>
          </tr>
        </thead>
        <tbody>
          {order.lines.map((line) => (
            <tr key={line.id} className="border-b align-top">
              <td className="py-3 pr-4">
                <p className="font-medium">{line.name}</p>
                {line.sku ? <p className="text-xs text-muted-foreground">{line.sku}</p> : null}
                <p className="text-xs text-muted-foreground sm:hidden">
                  {[`${labels.ordered} ${count(line.quantity)}`, ...(line.variantId ? [`${labels.received} ${count(line.received)}`] : []), `${labels.billed} ${count(line.billed)}`].join(' · ')}
                </p>
              </td>
              <td className={cell}>{count(line.quantity)}</td>
              <td className={cell}>{line.variantId ? count(line.received) : '—'}</td>
              <td className={cell}>{count(line.billed)}</td>
              <td className={cell}>{formatUnitCost(line.unitCost, order.currencyCode, locale)}</td>
              <td className="py-3 text-right tabular-nums">{money(lineAmount(line, order.currencyCode))}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <dl className="ml-auto w-full space-y-1 text-sm sm:w-72">
        {[
          [t('purchasing.fields.subtotal', 'Subtotal'), order.subtotal],
          [t('purchasing.fields.shipping', 'Freight'), order.shipping],
          [t('purchasing.fields.tax', 'Tax'), order.tax],
        ].map(([label, amount]) => <div key={label} className="flex justify-between gap-6"><dt className="text-muted-foreground">{label}</dt><dd className="tabular-nums">{money(amount)}</dd></div>)}
        <div className="flex justify-between gap-6 border-t pt-2 text-base font-semibold"><dt>{t('purchasing.fields.total', 'Total')}</dt><dd className="tabular-nums">{money(order.total)}</dd></div>
      </dl>
    </Section>
  )
}

function ReceiptRow({ receipt, order, busy, onCancel }: { receipt: ReceiptView; order: Order; busy: boolean; onCancel?: () => void }) {
  const t = useT()
  const locale = useLocale()
  const nameOf = (orderLineId: string) => order.lines.find((line) => line.id === orderLineId)?.name ?? t('purchasing.fields.item', 'Item')
  return (
    <li className="flex flex-wrap items-start justify-between gap-3 py-3 first:pt-0 last:pb-0">
      <div className="min-w-0 space-y-1">
        <p className="font-medium">
          {receipt.number}
          {receipt.canceledAt ? <span className="font-normal text-muted-foreground">{` · ${t('purchasing.billStatus.canceled', 'Canceled')}`}</span> : null}
        </p>
        <p className="text-muted-foreground">{[formatDay(receipt.createdAt?.slice(0, 10), locale), receipt.place].filter(Boolean).join(' · ')}</p>
        {receipt.lines.map((line) => (
          <p key={line.id}>
            {`${formatQuantity(line.quantity, locale)} × ${nameOf(line.orderLineId)}`}
            {line.lotNumber ? <span className="text-muted-foreground">{` · ${t('purchasing.receipts.lot', 'Lot {number}', { number: line.lotNumber })}`}</span> : null}
            {line.serialNumbers?.length ? <span className="break-words text-muted-foreground">{` · ${line.serialNumbers.join(', ')}`}</span> : null}
          </p>
        ))}
        {receipt.note ? <p className="whitespace-pre-line text-muted-foreground">{receipt.note}</p> : null}
      </div>
      {onCancel ? <Button type="button" variant="outline" size="sm" disabled={busy} onClick={onCancel}>{t('purchasing.receipts.cancel', 'Cancel goods receipt')}</Button> : null}
    </li>
  )
}

function OrderBills({ bills }: { bills: NonNullable<OrderView['bills']> }) {
  const t = useT()
  const locale = useLocale()
  return (
    <Section title={t('purchasing.bills.title', 'Supplier bills')}>
      <ul className="divide-y text-sm">
        {bills.map((bill) => (
          <li key={bill.id} className="flex flex-wrap items-center justify-between gap-3 py-3 first:pt-0 last:pb-0">
            <div className="flex flex-wrap items-center gap-3">
              <Link className="font-medium underline underline-offset-4" href={`/backend/supplier-bills/${bill.id}`}>{bill.number}</Link>
              <BillStatusBadge status={bill.status} />
              <span className="text-muted-foreground">{t('purchasing.bills.due', 'Due {date}', { date: formatDay(bill.dueOn, locale) })}</span>
            </div>
            <span className="tabular-nums">{formatMoney(bill.total, bill.currencyCode, locale)}</span>
          </li>
        ))}
      </ul>
    </Section>
  )
}
