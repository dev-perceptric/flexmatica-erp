"use client"

import * as React from 'react'
import { formatPriceWithCurrency } from '@open-mercato/core/modules/sales/components/PriceWithCurrency'
import { useLocale, useT } from '@open-mercato/shared/lib/i18n/context'
import type { Charge, SharedInvoice } from '../types'
import { customerParty } from './customerParty'
import { DocumentSheet, type SheetRow } from './DocumentSheet'
import { formatDay } from './format'

/** The invoice as the customer sees it. It needs only what a customer may see. */
export function InvoiceSheet({ document: { invoice, lines, charges, order, seller } }: { document: SharedInvoice }) {
  const t = useT()
  const locale = useLocale()
  const money = (amount: string) => formatPriceWithCurrency(amount, invoice.currency, '—', locale)
  const isCanceled = invoice.status === 'canceled'

  const chargeLabel = ({ kind, label }: Charge): string => {
    if (label) return label
    if (kind === 'shipping') return t('invoicing.charges.shipping', 'Shipping')
    if (kind === 'discount') return t('invoicing.charges.discount', 'Discount')
    if (kind === 'return') return t('invoicing.charges.return', 'Returned items')
    return t('invoicing.charges.other', 'Other charges')
  }
  const totals: SheetRow[] = [
    { label: t('invoicing.sheet.subtotal', 'Subtotal'), value: money(invoice.linesTotal) },
    ...charges.map((charge) => ({ label: chargeLabel(charge), value: money(charge.amount) })),
    { label: t('invoicing.sheet.tax', 'Tax'), value: money(invoice.tax) },
    { label: t('invoicing.fields.total', 'Total'), value: money(invoice.total), strong: true },
    ...(!isCanceled && Number(invoice.credited) > 0 ? [{ label: t('invoicing.sheet.credited', 'Credit notes'), value: money(`-${invoice.credited}`) }] : []),
    ...(!isCanceled && Number(invoice.paid) > 0 ? [{ label: t('invoicing.sheet.paid', 'Paid'), value: money(invoice.paid) }] : []),
    ...(!isCanceled ? [{ label: t('invoicing.fields.due', 'Balance due'), value: money(invoice.due), strong: true }] : []),
  ]

  return (
    <DocumentSheet
      title={t('invoicing.sheet.title', 'Invoice')}
      label={t('invoicing.sheet.label', 'Invoice {number}', { number: invoice.number })}
      number={invoice.number}
      canceled={isCanceled}
      currency={invoice.currency}
      seller={seller}
      party={customerParty(t, invoice.billTo)}
      facts={[
        { label: t('invoicing.fields.issueDate', 'Issue date'), value: formatDay(invoice.issueDate, locale) },
        { label: t('invoicing.fields.dueDate', 'Due date'), value: formatDay(invoice.dueDate, locale) },
        ...(order.number ? [{ label: t('invoicing.fields.order', 'Order'), value: order.number }] : []),
      ]}
      lines={lines}
      unnamedLine={t('invoicing.sheet.item', 'Item')}
      totals={totals}
    >
      {seller.paymentInstructions || invoice.note ? (
        <footer className="space-y-4 break-inside-avoid border-t pt-4 text-sm">
          {seller.paymentInstructions && !isCanceled ? (
            <div className="space-y-1">
              <p className="font-medium">{t('invoicing.sheet.howToPay', 'Payment instructions')}</p>
              <p className="whitespace-pre-line text-muted-foreground">{seller.paymentInstructions}</p>
            </div>
          ) : null}
          {invoice.note ? <p className="whitespace-pre-line">{invoice.note}</p> : null}
        </footer>
      ) : null}
    </DocumentSheet>
  )
}
