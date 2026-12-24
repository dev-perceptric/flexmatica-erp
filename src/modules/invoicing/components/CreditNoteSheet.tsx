"use client"

import * as React from 'react'
import { formatPriceWithCurrency } from '@open-mercato/core/modules/sales/components/PriceWithCurrency'
import { useLocale, useT } from '@open-mercato/shared/lib/i18n/context'
import type { CreditNoteDocument } from '../types'
import { customerParty } from './customerParty'
import { DocumentSheet } from './DocumentSheet'
import { formatDay } from './format'

export function CreditNoteSheet({ document: { creditNote, lines, seller } }: { document: CreditNoteDocument }) {
  const t = useT()
  const locale = useLocale()
  const money = (amount: string) => formatPriceWithCurrency(amount, creditNote.currency, '—', locale)
  return (
    <DocumentSheet
      title={t('invoicing.creditNote.title', 'Credit note')}
      label={t('invoicing.creditNote.label', 'Credit note {number}', { number: creditNote.number })}
      number={creditNote.number}
      canceled={creditNote.canceled}
      currency={creditNote.currency}
      seller={seller}
      party={customerParty(t, creditNote.billTo)}
      facts={[
        { label: t('invoicing.fields.issueDate', 'Issue date'), value: formatDay(creditNote.issueDate, locale) },
        ...(creditNote.invoiceNumber ? [{ label: t('invoicing.creditNote.forInvoice', 'Original invoice'), value: creditNote.invoiceNumber }] : []),
        ...(creditNote.orderNumber ? [{ label: t('invoicing.fields.order', 'Order'), value: creditNote.orderNumber }] : []),
      ]}
      lines={lines}
      unnamedLine={t('invoicing.creditNote.otherChanges', 'Other order adjustments')}
      totals={[
        { label: t('invoicing.sheet.subtotal', 'Subtotal'), value: money(creditNote.linesTotal) },
        { label: t('invoicing.sheet.tax', 'Tax'), value: money(creditNote.tax) },
        { label: t('invoicing.creditNote.total', 'Total credited'), value: money(creditNote.total), strong: true },
      ]}
    >
      {creditNote.note ? <footer className="break-inside-avoid border-t pt-4 text-sm"><p className="whitespace-pre-line">{creditNote.note}</p></footer> : null}
    </DocumentSheet>
  )
}
