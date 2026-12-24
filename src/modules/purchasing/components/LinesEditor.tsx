"use client"

import * as React from 'react'
import { Plus, Trash2 } from 'lucide-react'
import { useLocale, useT } from '@open-mercato/shared/lib/i18n/context'
import { LookupSelect } from '@open-mercato/ui/backend/inputs'
import { readApiResultOrThrow } from '@open-mercato/ui/backend/utils/apiCall'
import { Button } from '@open-mercato/ui/primitives/button'
import { IconButton } from '@open-mercato/ui/primitives/icon-button'
import { Input } from '@open-mercato/ui/primitives/input'
import { formatMoney, formatQuantity, formatUnitCost } from '../../../lib/format'
import type { ProductChoice } from '../types'
import { draftTotals, lineTotal, newLine, tidy, typed, type DraftLine } from './lines'

type Props = {
  lines: DraftLine[]
  onChange: (lines: DraftLine[]) => void
  currency: string
  /** Added to the total. Leave it out where shipping is a line of its own. */
  shipping?: string
  error?: string
  /** Shows a search box for products, with the last price of this supplier. */
  products?: { supplierId: string | null }
  disabled?: boolean
}

const GRID = 'grid grid-cols-6 gap-2 sm:grid-cols-12 sm:items-start'

export function LinesEditor({ lines, onChange, currency, shipping, error, products, disabled }: Props) {
  const t = useT()
  const locale = useLocale()
  const found = React.useRef(new Map<string, ProductChoice>())
  const search = React.useRef<{ setQuery: (value: string) => void } | null>(null)
  const totals = draftTotals(lines, shipping ?? '0', currency)
  const set = (key: string, change: Partial<DraftLine>) => onChange(lines.map((line) => (line.key === key ? { ...line, ...change } : line)))

  const hintOf = (product: ProductChoice): string => [
    product.onHand === null ? null : t('purchasing.lines.inStock', '{count} on hand', { count: formatQuantity(product.onHand, locale) }),
    product.lastCost ? t('purchasing.lines.lastCost', 'last cost {amount}', { amount: formatUnitCost(product.lastCost.amount, product.lastCost.currency, locale) }) : null,
  ].filter(Boolean).join(' · ')

  const find = async (query: string) => {
    const params = new URLSearchParams({ ...(query ? { search: query } : {}), ...(products?.supplierId ? { supplierId: products.supplierId } : {}) })
    const { items } = await readApiResultOrThrow<{ items: ProductChoice[] }>(`/api/purchasing/products?${params}`)
    items.forEach((item) => found.current.set(item.variantId, item))
    return items.map((item) => ({ id: item.variantId, title: item.name, subtitle: [item.sku, hintOf(item)].filter(Boolean).join(' · ') }))
  }
  const addProduct = (variantId: string | null) => {
    const product = variantId ? found.current.get(variantId) : undefined
    if (!product) return
    const known = product.lastCost?.currency === currency ? tidy(product.lastCost.amount) : ''
    onChange([...lines, newLine({ variantId: product.variantId, name: product.name, sku: product.sku, hint: hintOf(product), unitCost: known, taxRate: tidy(product.taxRate) })])
    search.current?.setQuery('')
  }

  const heading = 'text-xs font-medium text-muted-foreground'
  const labels = {
    name: t('purchasing.fields.item', 'Item'),
    quantity: t('purchasing.fields.quantity', 'Quantity'),
    unitCost: t('purchasing.fields.unitCost', 'Unit cost'),
    taxRate: t('purchasing.fields.taxRate', 'Tax rate (%)'),
    amount: t('purchasing.fields.amount', 'Amount'),
  }

  return (
    <div className="space-y-4">
      {lines.length ? (
        <div className="space-y-3">
          <div className={`${GRID} hidden sm:grid`} aria-hidden="true">
            <span className={`${heading} sm:col-span-3`}>{labels.name}</span>
            <span className={`${heading} sm:col-span-2`}>{labels.quantity}</span>
            <span className={`${heading} sm:col-span-2`}>{labels.unitCost}</span>
            <span className={`${heading} sm:col-span-2`}>{labels.taxRate}</span>
            <span className={`${heading} text-right sm:col-span-2`}>{labels.amount}</span>
          </div>
          {lines.map((line, index) => {
            const name = line.name || t('purchasing.lines.number', 'line {number}', { number: index + 1 })
            const number = (field: 'quantity' | 'unitCost' | 'taxRate') => (
              <label className="col-span-2 min-w-0 space-y-1">
                <span className={`${heading} sm:sr-only`}>{labels[field]}</span>
                <Input inputMode="decimal" aria-label={`${labels[field]}, ${name}`} value={line[field]} disabled={disabled} onChange={(event) => set(line.key, { [field]: typed(event.target.value) })} />
              </label>
            )
            return (
              <div key={line.key} className={`${GRID} border-b pb-3 last:border-b-0`}>
                <div className="col-span-6 min-w-0 sm:col-span-3">
                  {line.variantId || line.orderLineId ? (
                    <div className="space-y-0.5 sm:py-1.5">
                      <p className="break-words text-sm font-medium">{line.name}</p>
                      {line.sku || line.hint ? <p className="text-xs text-muted-foreground">{[line.sku, line.hint].filter(Boolean).join(' · ')}</p> : null}
                    </div>
                  ) : (
                    <Input aria-label={`${labels.name}, ${name}`} placeholder={t('purchasing.lines.describe', 'Item description')} value={line.name} maxLength={300} disabled={disabled} onChange={(event) => set(line.key, { name: event.target.value })} />
                  )}
                </div>
                {number('quantity')}
                {number('unitCost')}
                {number('taxRate')}
                <p className="col-span-5 self-center text-sm tabular-nums sm:col-span-2 sm:self-start sm:py-2 sm:text-right">{formatMoney(lineTotal(line, currency), currency, locale)}</p>
                <IconButton type="button" variant="ghost" className="justify-self-end" disabled={disabled} aria-label={t('purchasing.lines.remove', 'Remove {name}', { name })} onClick={() => onChange(lines.filter((other) => other.key !== line.key))}>
                  <Trash2 aria-hidden="true" />
                </IconButton>
              </div>
            )
          })}
        </div>
      ) : null}

      {disabled ? null : (
        <div className="flex flex-col gap-3 sm:flex-row sm:items-start">
          {products ? (
            <div className="min-w-0 flex-1">
              <LookupSelect
                value={null}
                onChange={addProduct}
                fetchItems={find}
                minQuery={1}
                onReady={(controls) => { search.current = controls }}
                searchPlaceholder={t('purchasing.lines.addProduct', 'Add a product by name, SKU or barcode')}
                startTypingLabel=""
                minQueryHintLabel=""
                emptyLabel={t('purchasing.lines.noProduct', 'No product found. You can add it as a non-catalog item.')}
              />
            </div>
          ) : null}
          <Button type="button" variant="outline" onClick={() => onChange([...lines, newLine()])}>
            <Plus aria-hidden="true" />
            {products ? t('purchasing.lines.addOther', 'Add non-catalog item') : t('purchasing.lines.addLine', 'Add line')}
          </Button>
        </div>
      )}
      {error ? <p role="alert" className="text-sm text-status-error-text">{error}</p> : null}

      <dl className="ml-auto w-full space-y-1 text-sm sm:w-72">
        {[
          [t('purchasing.fields.subtotal', 'Subtotal'), totals.subtotal],
          ...(shipping === undefined ? [] : [[t('purchasing.fields.shipping', 'Freight'), draftTotals([], shipping, currency).total]]),
          [t('purchasing.fields.tax', 'Tax'), totals.tax],
        ].map(([label, amount]) => (
          <div key={label} className="flex justify-between gap-6"><dt className="text-muted-foreground">{label}</dt><dd className="tabular-nums">{formatMoney(amount, currency, locale)}</dd></div>
        ))}
        <div className="flex justify-between gap-6 border-t pt-2 text-base font-semibold"><dt>{t('purchasing.fields.total', 'Total')}</dt><dd className="tabular-nums">{formatMoney(totals.total, currency, locale)}</dd></div>
      </dl>
    </div>
  )
}
