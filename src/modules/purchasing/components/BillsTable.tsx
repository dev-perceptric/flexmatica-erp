"use client"

import * as React from 'react'
import Link from 'next/link'
import type { LegacyColumnDef as ColumnDef } from '@tanstack/react-table/legacy'
import { useLocale, useT } from '@open-mercato/shared/lib/i18n/context'
import { Button } from '@open-mercato/ui/primitives/button'
import { RecordTable } from '../../../components/records/RecordTable'
import { formatDay, formatMoney } from '../../../lib/format'
import { BILL_STATUSES, type BillSummary } from '../types'
import { billStatusLabel, BillStatusBadge } from './statuses'
import { PURCHASING_KEY, useMay } from './usePurchasing'

const URL = '/backend/supplier-bills'

export default function BillsTable() {
  const t = useT()
  const locale = useLocale()
  const may = useMay()

  const columns = React.useCallback((): ColumnDef<BillSummary>[] => {
    const money = (key: 'total' | 'due') => ({ row }: { row: { original: BillSummary } }) => <span className="tabular-nums">{formatMoney(row.original[key], row.original.currencyCode, locale)}</span>
    return [
      { accessorKey: 'number', header: t('purchasing.fields.bill', 'Bill'), meta: { priority: 1, truncate: false }, cell: ({ row }) => <span className="font-medium">{row.original.number}</span> },
      { accessorKey: 'supplierName', header: t('purchasing.fields.supplier', 'Supplier'), meta: { priority: 1 }, cell: ({ row }) => row.original.supplierName },
      { accessorKey: 'supplierReference', header: t('purchasing.fields.supplierReference', 'Supplier reference'), enableSorting: false, meta: { priority: 3 }, cell: ({ row }) => row.original.supplierReference ?? '—' },
      { accessorKey: 'status', header: t('purchasing.fields.status', 'Status'), enableSorting: false, meta: { priority: 1 }, cell: ({ row }) => <BillStatusBadge status={row.original.status} /> },
      { accessorKey: 'billedOn', header: t('purchasing.fields.billedOn', 'Bill date'), meta: { priority: 3 }, cell: ({ row }) => formatDay(row.original.billedOn, locale) },
      { accessorKey: 'dueOn', header: t('purchasing.fields.dueOn', 'Due date'), meta: { priority: 2 }, cell: ({ row }) => formatDay(row.original.dueOn, locale) },
      { accessorKey: 'total', header: t('purchasing.fields.total', 'Total'), meta: { priority: 3 }, cell: money('total') },
      { accessorKey: 'due', header: t('purchasing.fields.left', 'Balance due'), meta: { priority: 1 }, cell: money('due') },
      { accessorKey: 'orderNumber', header: t('purchasing.fields.order', 'Order'), enableSorting: false, meta: { priority: 4, truncate: false }, cell: ({ row }) => row.original.orderNumber ?? '—' },
    ]
  }, [locale, t])

  const add = may('bills.manage') ? <Button asChild><Link href={`${URL}/create`}>{t('purchasing.bills.add', 'New supplier bill')}</Link></Button> : null

  return (
    <RecordTable<BillSummary>
      title={t('purchasing.bills.title', 'Supplier bills')}
      queryKey={PURCHASING_KEY}
      url="/api/purchasing/bills"
      tableId="purchasing.bills"
      columns={columns}
      defaultSort={{ id: 'billedOn', desc: true }}
      filters={[{ id: 'status', label: t('purchasing.fields.status', 'Status'), type: 'select', options: BILL_STATUSES.map((value) => ({ value, label: billStatusLabel(t, value) })) }]}
      searchPlaceholder={t('purchasing.bills.search', 'Search by number or supplier')}
      actions={add}
      rowHref={(row) => `${URL}/${row.id}`}
      rowActions={(row) => [
        { id: 'open', label: t('purchasing.actions.open', 'Open'), href: `${URL}/${row.id}` },
        ...(row.orderId ? [{ id: 'order', label: t('purchasing.actions.openOrder', 'Open purchase order'), href: `/backend/purchase-orders/${row.orderId}` }] : []),
      ]}
      loadError={t('purchasing.bills.loadError', 'We could not load your supplier bills.')}
      noMatches={{ title: t('purchasing.bills.noMatches', 'No bills match your search'), description: t('purchasing.list.noMatchesHint', 'Try another search, or clear the filters.') }}
      empty={{ picture: 'papers', title: t('purchasing.bills.empty', 'No supplier bills yet'), description: t('purchasing.bills.emptyHint', 'Record your suppliers’ invoices here to track accounts payable and due dates.'), actions: add }}
    />
  )
}
