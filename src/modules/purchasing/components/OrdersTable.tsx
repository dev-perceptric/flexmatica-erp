"use client"

import * as React from 'react'
import Link from 'next/link'
import type { LegacyColumnDef as ColumnDef } from '@tanstack/react-table/legacy'
import { useLocale, useT } from '@open-mercato/shared/lib/i18n/context'
import { Button } from '@open-mercato/ui/primitives/button'
import { RecordTable } from '../../../components/records/RecordTable'
import { formatDay, formatMoney } from '../../../lib/format'
import { ORDER_STATUSES, type OrderSummary } from '../types'
import { orderStatusLabel, OrderStatusBadge } from './statuses'
import { PURCHASING_KEY, useMay } from './usePurchasing'

const URL = '/backend/purchase-orders'

/** All purchase orders, or with `awaiting` only the ones goods still have to come in for. */
export default function OrdersTable({ awaiting = false }: { awaiting?: boolean }) {
  const t = useT()
  const locale = useLocale()
  const may = useMay()

  const columns = React.useCallback((): ColumnDef<OrderSummary>[] => [
    { accessorKey: 'number', header: t('purchasing.fields.order', 'Order'), meta: { priority: 1, truncate: false }, cell: ({ row }) => <span className="font-medium">{row.original.number}</span> },
    { accessorKey: 'supplierName', header: t('purchasing.fields.supplier', 'Supplier'), meta: { priority: 1 }, cell: ({ row }) => row.original.supplierName },
    { accessorKey: 'status', header: t('purchasing.fields.status', 'Status'), enableSorting: false, meta: { priority: 1 }, cell: ({ row }) => <OrderStatusBadge status={row.original.status} /> },
    { accessorKey: 'expectedOn', header: t('purchasing.fields.expectedOn', 'Expected delivery date'), meta: { priority: 2 }, cell: ({ row }) => (
      <span>
        {formatDay(row.original.expectedOn, locale)}
        {row.original.late ? <span className="text-status-error-text">{` · ${t('purchasing.orders.late', 'overdue')}`}</span> : null}
      </span>
    ) },
    { accessorKey: 'total', header: t('purchasing.fields.total', 'Total'), meta: { priority: 2 }, cell: ({ row }) => <span className="tabular-nums">{formatMoney(row.original.total, row.original.currencyCode, locale)}</span> },
    { accessorKey: 'createdAt', header: t('purchasing.fields.createdAt', 'Created'), meta: { priority: 4 }, cell: ({ row }) => formatDay(row.original.createdAt?.slice(0, 10), locale) },
  ], [locale, t])

  const add = may('orders.manage') ? <Button asChild><Link href={`${URL}/create`}>{t('purchasing.orders.new', 'New purchase order')}</Link></Button> : null

  return (
    <RecordTable<OrderSummary>
      title={awaiting ? t('purchasing.receiving.title', 'Receiving') : t('purchasing.orders.title', 'Purchase orders')}
      queryKey={PURCHASING_KEY}
      url="/api/purchasing/orders"
      params={awaiting ? { awaiting: 'true' } : undefined}
      tableId={awaiting ? 'purchasing.receiving' : 'purchasing.orders'}
      entityId="purchasing:purchasing_order"
      columns={columns}
      defaultSort={awaiting ? { id: 'expectedOn', desc: false } : { id: 'createdAt', desc: true }}
      filters={awaiting ? [] : [{ id: 'status', label: t('purchasing.fields.status', 'Status'), type: 'select', options: ORDER_STATUSES.map((value) => ({ value, label: orderStatusLabel(t, value) })) }]}
      searchPlaceholder={t('purchasing.orders.search', 'Search by number, supplier or product')}
      actions={awaiting ? null : add}
      rowHref={(row) => `${URL}/${row.id}${awaiting ? '?receive=1' : ''}`}
      rowActions={(row) => [
        ...(awaiting && may('receipts.manage') ? [{ id: 'receive', label: t('purchasing.receive.button', 'Receive goods'), href: `${URL}/${row.id}?receive=1` }] : []),
        { id: 'open', label: t('purchasing.actions.open', 'Open'), href: `${URL}/${row.id}` },
      ]}
      loadError={t('purchasing.orders.loadError', 'We could not load your purchase orders.')}
      noMatches={{ title: t('purchasing.orders.noMatches', 'No purchase orders match your search'), description: t('purchasing.list.noMatchesHint', 'Try another search, or clear the filters.') }}
      empty={awaiting
        ? { picture: 'truck', title: t('purchasing.receiving.empty', 'No incoming deliveries'), description: t('purchasing.receiving.emptyHint', 'Placed purchase orders appear here until they are fully received.') }
        : { picture: 'clipboard', title: t('purchasing.orders.empty', 'No purchase orders yet'), description: t('purchasing.orders.emptyHint', 'Create a purchase order to replenish inventory. When the goods arrive, post the goods receipt on the same page.'), actions: add }}
    />
  )
}
