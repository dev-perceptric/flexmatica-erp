"use client"

import * as React from 'react'
import { formatPriceWithCurrency } from '@open-mercato/core/modules/sales/components/PriceWithCurrency'
import { useLocale, useT } from '@open-mercato/shared/lib/i18n/context'
import type { BillTo, InvoiceLine, InvoiceSettings } from '../types'
import { addressLines, formatQuantity } from './format'

export type SheetRow = { label: string; value: string; strong?: boolean }

function Row({ label, value, strong }: SheetRow) {
  return (
    <div className={strong ? 'flex justify-between gap-6 border-t pt-2 text-base font-semibold' : 'flex justify-between gap-6 text-sm'}>
      <dt className={strong ? undefined : 'text-muted-foreground'}>{label}</dt>
      <dd className="tabular-nums">{value}</dd>
    </div>
  )
}

type DocumentSheetProps = {
  title: string
  label: string
  number: string
  canceled: boolean
  currency: string
  seller: InvoiceSettings
  billTo: BillTo
  /** Dates and numbers next to the customer. */
  facts: SheetRow[]
  lines: InvoiceLine[]
  /** What to call a line that has no name. */
  unnamedLine: string
  totals: SheetRow[]
  children?: React.ReactNode
}

/** An invoice or credit note as the customer sees it, on screen and on paper. */
export function DocumentSheet({ title, label, number, canceled, currency, seller, billTo, facts, lines, unnamedLine, totals, children }: DocumentSheetProps) {
  const t = useT()
  const locale = useLocale()
  const money = (amount: string) => formatPriceWithCurrency(amount, currency, '—', locale)
  const billingLines = billTo.address ? addressLines(billTo.address).filter((line) => line !== billTo.name) : []

  return (
    <article className="space-y-8 text-foreground" aria-label={label}>
      <header className="flex flex-wrap items-start justify-between gap-6">
        <div className="space-y-1 text-sm">
          <p className="text-lg font-semibold">{seller.businessName}</p>
          {seller.address ? <p className="whitespace-pre-line text-muted-foreground">{seller.address}</p> : null}
          {seller.taxId ? <p className="text-muted-foreground">{t('invoicing.sheet.taxId', 'Tax ID: {taxId}', { taxId: seller.taxId })}</p> : null}
        </div>
        <div className="space-y-1 sm:text-right">
          <p className="text-2xl font-semibold">{title}</p>
          <p className="text-sm">{number}</p>
          {canceled ? <p className="text-sm font-semibold">{t('invoicing.status.canceled', 'Canceled')}</p> : null}
        </div>
      </header>

      <div className="grid gap-6 text-sm sm:grid-cols-2">
        <div className="space-y-1">
          <p className="text-muted-foreground">{t('invoicing.sheet.billTo', 'Bill to')}</p>
          <p className="font-medium">{billTo.name ?? t('invoicing.sheet.noCustomer', 'No customer on the order')}</p>
          {billTo.contact && billTo.contact !== billTo.name ? <p>{billTo.contact}</p> : null}
          {billingLines.map((line) => <p key={line}>{line}</p>)}
          {billTo.address?.taxId ? <p>{t('invoicing.sheet.taxId', 'Tax ID: {taxId}', { taxId: billTo.address.taxId })}</p> : null}
          {billTo.email ? <p>{billTo.email}</p> : null}
        </div>
        <dl className="space-y-1 sm:ml-auto sm:w-64">
          {facts.map((fact) => <Row key={fact.label} {...fact} />)}
        </dl>
      </div>

      <table className="w-full text-sm">
        <thead>
          <tr className="border-b text-left text-muted-foreground">
            <th scope="col" className="py-2 pr-4 font-medium">{t('invoicing.sheet.item', 'Item')}</th>
            <th scope="col" className="hidden py-2 pr-4 text-right font-medium sm:table-cell">{t('invoicing.sheet.quantity', 'Quantity')}</th>
            <th scope="col" className="hidden py-2 pr-4 text-right font-medium sm:table-cell">{t('invoicing.sheet.unitPrice', 'Unit price')}</th>
            <th scope="col" className="hidden py-2 pr-4 text-right font-medium sm:table-cell">{t('invoicing.sheet.tax', 'Tax')}</th>
            <th scope="col" className="py-2 text-right font-medium">{t('invoicing.sheet.amount', 'Amount')}</th>
          </tr>
        </thead>
        <tbody>
          {lines.map((line) => {
            const quantity = [formatQuantity(line.quantity, locale), line.unit].filter(Boolean).join(' ')
            return (
              <tr key={line.id} className="break-inside-avoid border-b align-top">
                <td className="py-3 pr-4">
                  <p className="font-medium">{line.name ?? line.sku ?? unnamedLine}</p>
                  {line.sku && line.name ? <p className="text-xs text-muted-foreground">{line.sku}</p> : null}
                  {line.description ? <p className="text-xs text-muted-foreground">{line.description}</p> : null}
                  <p className="text-xs text-muted-foreground sm:hidden">{`${quantity} × ${money(line.unitPrice)}`}</p>
                  {Number(line.discount) > 0 ? (
                    <p className="text-xs text-muted-foreground">{t('invoicing.sheet.lineDiscount', 'Includes a discount of {amount}', { amount: money(line.discount) })}</p>
                  ) : null}
                </td>
                <td className="hidden py-3 pr-4 text-right tabular-nums sm:table-cell">{quantity}</td>
                <td className="hidden py-3 pr-4 text-right tabular-nums sm:table-cell">{money(line.unitPrice)}</td>
                <td className="hidden py-3 pr-4 text-right tabular-nums sm:table-cell">{`${formatQuantity(line.taxRate, locale)}%`}</td>
                <td className="py-3 text-right tabular-nums">{money(line.amount)}</td>
              </tr>
            )
          })}
        </tbody>
      </table>

      <dl className="ml-auto w-full space-y-2 break-inside-avoid sm:w-72">
        {totals.map((row, index) => <Row key={`${index}-${row.label}`} {...row} />)}
      </dl>
      {children}
    </article>
  )
}
