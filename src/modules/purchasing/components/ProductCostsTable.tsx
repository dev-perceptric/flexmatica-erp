"use client"

import * as React from 'react'
import Link from 'next/link'
import type { LegacyColumnDef as ColumnDef } from '@tanstack/react-table/legacy'
import { useLocale, useT } from '@open-mercato/shared/lib/i18n/context'
import { useDialogKeyHandler } from '@open-mercato/ui/hooks/useDialogKeyHandler'
import { LoadingMessage } from '@open-mercato/ui/backend/detail'
import { Button } from '@open-mercato/ui/primitives/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@open-mercato/ui/primitives/dialog'
import { FormField } from '@open-mercato/ui/primitives/form-field'
import { Input } from '@open-mercato/ui/primitives/input'
import { RecordTable } from '../../../components/records/RecordTable'
import { formatDay, formatMoney, formatQuantity, formatUnitCost } from '../../../lib/format'
import type { CostList, CostSummary, ProductCost } from '../types'
import { isNumber, tidy, typed } from './lines'
import { PURCHASING_KEY, useMay, usePurchasingActions, usePurchasingRecord } from './usePurchasing'

export default function ProductCostsTable() {
  const t = useT()
  const locale = useLocale()
  const [opened, setOpened] = React.useState<CostSummary | null>(null)

  const columns = React.useCallback((list: CostList | undefined): ColumnDef<CostSummary>[] => {
    const none = <span className="text-muted-foreground">{t('purchasing.costs.none', 'No cost yet')}</span>
    return [
      { accessorKey: 'name', header: t('purchasing.fields.product', 'Product'), meta: { priority: 1 }, cell: ({ row }) => <span className="font-medium">{row.original.name}</span> },
      { accessorKey: 'sku', header: t('purchasing.fields.sku', 'SKU'), enableSorting: false, meta: { priority: 3 }, cell: ({ row }) => row.original.sku ?? '—' },
      { accessorKey: 'onHand', header: t('purchasing.fields.onHand', 'In stock'), meta: { priority: 2 }, cell: ({ row }) => <span className="tabular-nums">{formatQuantity(row.original.onHand, locale)}</span> },
      { accessorKey: 'average', header: t('purchasing.fields.average', 'Average cost'), meta: { priority: 1 }, cell: ({ row }) => (row.original.average && list?.currency ? <span className="tabular-nums">{formatUnitCost(row.original.average, list.currency, locale)}</span> : none) },
      { accessorKey: 'value', header: t('purchasing.fields.value', 'Stock value'), meta: { priority: 2 }, cell: ({ row }) => (row.original.value && list?.currency ? <span className="tabular-nums">{formatMoney(row.original.value, list.currency, locale)}</span> : '—') },
    ]
  }, [locale, t])

  return (
    <>
      <RecordTable<CostSummary, CostList>
        title={t('purchasing.costs.title', 'Product costs')}
        queryKey={PURCHASING_KEY}
        url="/api/purchasing/costs"
        tableId="purchasing.costs"
        columns={columns}
        defaultSort={{ id: 'name', desc: false }}
        filters={[{
          id: 'missing',
          label: t('purchasing.fields.average', 'Average cost'),
          type: 'select',
          options: [
            { value: 'true', label: t('purchasing.costs.none', 'No cost yet') },
            { value: 'false', label: t('purchasing.costs.known', 'Has a cost') },
          ],
        }]}
        searchPlaceholder={t('purchasing.costs.search', 'Search by name or SKU')}
        onRowClick={setOpened}
        rowActions={(row) => [{ id: 'open', label: t('purchasing.actions.open', 'Open'), onSelect: () => setOpened(row) }]}
        loadError={t('purchasing.costs.loadError', 'We could not load your product costs.')}
        noMatches={{ title: t('purchasing.costs.noMatches', 'No products match your search'), description: t('purchasing.list.noMatchesHint', 'Try another search, or clear the filters.') }}
        empty={{ picture: 'carton', title: t('purchasing.costs.empty', 'No products yet'), description: t('purchasing.costs.emptyHint', 'Add your products first. Their cost is worked out when you receive goods.') }}
      />
      {opened ? <CostDialog product={opened} onClose={() => setOpened(null)} /> : null}
    </>
  )
}

function CostDialog({ product, onClose }: { product: CostSummary; onClose: () => void }) {
  const t = useT()
  const locale = useLocale()
  const may = useMay()
  const { busy, send } = usePurchasingActions()
  const { data, isLoading } = usePurchasingRecord<ProductCost>(`costs/${product.id}`)
  const [cost, setCost] = React.useState('')
  const canSave = may('costs.manage') && isNumber(cost)
  const save = async () => {
    if (!canSave) return
    if (await send({ method: 'POST', url: `/api/purchasing/costs/${product.id}`, body: { unitCost: cost }, resourceKind: 'purchasing.cost' }, t('purchasing.costs.saved', 'Cost saved.'))) onClose()
  }
  const onKeyDown = useDialogKeyHandler({ onConfirm: () => { void save() }, onCancel: onClose, disabled: busy || !canSave })
  const money = (amount: string) => (data?.currency ? formatUnitCost(amount, data.currency, locale) : tidy(amount))

  const describe = (entry: ProductCost['entries'][number]) => (entry.kind === 'receipt'
    ? t('purchasing.costs.received', '{count} received at {cost}', { count: formatQuantity(entry.quantity, locale), cost: money(entry.unitCost) })
    : t('purchasing.costs.set', 'Set to {cost}', { cost: money(entry.unitCost) }))

  return (
    <Dialog open onOpenChange={(open) => { if (!open) onClose() }}>
      <DialogContent onKeyDown={onKeyDown}>
        <DialogHeader>
          <DialogTitle>{product.name}</DialogTitle>
          <DialogDescription>{t('purchasing.costs.hint', 'The average cost of what you have. It is worked out again each time you receive goods.')}</DialogDescription>
        </DialogHeader>
        {isLoading ? <LoadingMessage label={t('purchasing.costs.loading', 'Loading costs…')} /> : null}
        {data?.entries.length ? (
          <ul className="max-h-64 divide-y overflow-y-auto text-sm">
            {data.entries.map((entry) => (
              <li key={entry.id} className="flex justify-between gap-4 py-2">
                <span className="min-w-0">
                  {entry.orderId ? <Link className="underline underline-offset-4" href={`/backend/purchase-orders/${entry.orderId}`}>{describe(entry)}</Link> : describe(entry)}
                  <span className="block text-xs text-muted-foreground">{[formatDay(entry.at.slice(0, 10), locale), entry.receiptNumber, entry.canceled ? t('purchasing.billStatus.canceled', 'Canceled') : null].filter(Boolean).join(' · ')}</span>
                </span>
                {entry.canceled ? null : <span className="tabular-nums">{money(entry.average)}</span>}
              </li>
            ))}
          </ul>
        ) : null}
        {may('costs.manage') ? (
          <FormField
            label={t('purchasing.costs.new', 'New cost of one')}
            description={t('purchasing.costs.newHint', 'For stock you had before, or to correct the average. It counts from now on.')}
            error={cost && !isNumber(cost) ? t('purchasing.errors.amount', 'Enter an amount, for example 12.50.') : undefined}
          >
            <Input inputMode="decimal" value={cost} onChange={(event) => setCost(typed(event.target.value))} />
          </FormField>
        ) : null}
        <DialogFooter>
          <Button type="button" variant="outline" onClick={onClose} disabled={busy}>{t('app.actions.close', 'Close')}</Button>
          {may('costs.manage') ? <Button type="button" onClick={() => { void save() }} disabled={busy || !canSave}>{t('app.actions.save', 'Save')}</Button> : null}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
