"use client"

import * as React from 'react'
import { useLocale, useT } from '@open-mercato/shared/lib/i18n/context'
import { ErrorMessage, LoadingMessage, RecordNotFoundState } from '@open-mercato/ui/backend/detail'
import { DocumentSheet } from '../../invoicing/components/DocumentSheet'
import { PrintPage } from '../../invoicing/components/PrintPage'
import { formatDay, formatMoney, formatUnitCost } from '../../../lib/format'
import { lineAmount } from '../../../lib/amounts'
import type { OrderView } from '../types'
import { usePurchasingRecord } from './usePurchasing'

/** The purchase order as the supplier gets it. */
function OrderSheet({ view: { order, supplier, buyer } }: { view: OrderView }) {
  const t = useT()
  const locale = useLocale()
  const money = (amount: string) => formatMoney(amount, order.currencyCode, locale)

  return (
    <DocumentSheet
      title={t('purchasing.sheet.title', 'Purchase order')}
      label={t('purchasing.sheet.label', 'Purchase order {number}', { number: order.number })}
      number={order.number}
      canceled={order.status === 'canceled'}
      currency={order.currencyCode}
      seller={buyer}
      party={{
        label: t('purchasing.fields.supplier', 'Supplier'),
        name: order.supplierName,
        lines: [
          supplier.contactName,
          ...(supplier.address?.split('\n') ?? []),
          supplier.taxId ? t('invoicing.sheet.taxId', 'Tax ID: {taxId}', { taxId: supplier.taxId }) : null,
          supplier.phone,
          supplier.email,
        ].filter((line): line is string => Boolean(line?.trim())),
      }}
      facts={[
        { label: t('purchasing.fields.date', 'Date'), value: formatDay((order.orderedAt ?? order.createdAt)?.slice(0, 10), locale) },
        ...(order.expectedOn ? [{ label: t('purchasing.fields.expectedOn', 'Expected delivery date'), value: formatDay(order.expectedOn, locale) }] : []),
      ]}
      lines={order.lines.map((line) => ({
        id: line.id,
        name: line.name,
        sku: line.sku,
        description: null,
        quantity: line.quantity,
        unit: null,
        unitPrice: line.unitCost,
        discount: '0',
        taxRate: line.taxRate,
        amount: lineAmount(line, order.currencyCode),
      }))}
      unitPrice={(amount) => formatUnitCost(amount, order.currencyCode, locale)}
      unnamedLine={t('purchasing.fields.item', 'Item')}
      totals={[
        { label: t('purchasing.fields.subtotal', 'Subtotal'), value: money(order.subtotal) },
        ...(Number(order.shipping) > 0 ? [{ label: t('purchasing.fields.shipping', 'Freight'), value: money(order.shipping) }] : []),
        { label: t('purchasing.fields.tax', 'Tax'), value: money(order.tax) },
        { label: t('purchasing.fields.total', 'Total'), value: money(order.total), strong: true },
      ]}
    >
      {order.note ? <footer className="break-inside-avoid border-t pt-4 text-sm"><p className="whitespace-pre-line">{order.note}</p></footer> : null}
    </DocumentSheet>
  )
}

export default function PrintOrder({ id }: { id: string }) {
  const t = useT()
  const { data, isLoading, error } = usePurchasingRecord<OrderView>(`orders/${encodeURIComponent(id)}`)
  if (isLoading) return <LoadingMessage label={t('purchasing.orders.loading', 'Loading purchase order…')} />
  if (error) return <ErrorMessage label={t('purchasing.orders.loadOneError', 'We could not load this purchase order.')} />
  if (!data) return <RecordNotFoundState label={t('purchasing.orders.missing', 'We could not find this purchase order.')} backHref="/backend/purchase-orders" backLabel={t('purchasing.orders.back', 'Back to purchase orders')} />
  return <PrintPage number={data.order.number} printNow><OrderSheet view={data} /></PrintPage>
}
