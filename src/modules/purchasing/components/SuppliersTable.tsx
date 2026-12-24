"use client"

import * as React from 'react'
import Link from 'next/link'
import type { LegacyColumnDef as ColumnDef } from '@tanstack/react-table/legacy'
import { useLocale, useT } from '@open-mercato/shared/lib/i18n/context'
import { Button } from '@open-mercato/ui/primitives/button'
import { RecordTable } from '../../../components/records/RecordTable'
import { formatMoney, formatQuantity } from '../../../lib/format'
import type { SupplierList, SupplierSummary } from '../types'
import { PURCHASING_KEY, useMay } from './usePurchasing'

const URL = '/backend/suppliers'

export default function SuppliersTable() {
  const t = useT()
  const locale = useLocale()
  const may = useMay()

  const columns = React.useCallback((list: SupplierList | undefined): ColumnDef<SupplierSummary>[] => [
    { accessorKey: 'name', header: t('purchasing.fields.supplier', 'Supplier'), meta: { priority: 1 }, cell: ({ row }) => (
      <span className="font-medium">
        {row.original.name}
        {row.original.isActive ? null : <span className="font-normal text-muted-foreground">{` · ${t('purchasing.suppliers.off', 'Inactive')}`}</span>}
      </span>
    ) },
    { accessorKey: 'contactName', header: t('purchasing.fields.contactName', 'Contact person'), enableSorting: false, meta: { priority: 3 }, cell: ({ row }) => row.original.contactName ?? '—' },
    { accessorKey: 'email', header: t('purchasing.fields.email', 'Email'), enableSorting: false, meta: { priority: 3 }, cell: ({ row }) => row.original.email ?? '—' },
    { accessorKey: 'phone', header: t('purchasing.fields.phone', 'Phone'), enableSorting: false, meta: { priority: 4 }, cell: ({ row }) => row.original.phone ?? '—' },
    { accessorKey: 'openOrders', header: t('purchasing.fields.openOrders', 'Open orders'), meta: { priority: 2 }, cell: ({ row }) => <span className="tabular-nums">{formatQuantity(String(row.original.openOrders), locale)}</span> },
    { accessorKey: 'owed', header: t('purchasing.fields.owed', 'Accounts payable'), meta: { priority: 1 }, cell: ({ row }) => <span className="tabular-nums">{list?.baseCurrency ? formatMoney(row.original.owed, list.baseCurrency, locale) : row.original.owed}</span> },
  ], [locale, t])

  const add = may('suppliers.manage') ? <Button asChild><Link href={`${URL}/create`}>{t('purchasing.suppliers.add', 'Add supplier')}</Link></Button> : null

  return (
    <RecordTable<SupplierSummary, SupplierList>
      title={t('purchasing.suppliers.title', 'Suppliers')}
      queryKey={PURCHASING_KEY}
      url="/api/purchasing/suppliers"
      tableId="purchasing.suppliers"
      entityId="purchasing:purchasing_supplier"
      columns={columns}
      defaultSort={{ id: 'name', desc: false }}
      filters={[{
        id: 'active',
        label: t('purchasing.suppliers.show', 'Show'),
        type: 'select',
        options: [
          { value: 'true', label: t('purchasing.suppliers.activeOnly', 'Active') },
          { value: 'false', label: t('purchasing.suppliers.off', 'Inactive') },
        ],
      }]}
      searchPlaceholder={t('purchasing.suppliers.search', 'Search by name')}
      actions={add}
      rowHref={(row) => `${URL}/${row.id}`}
      rowActions={(row) => [
        { id: 'open', label: t('purchasing.actions.open', 'Open'), href: `${URL}/${row.id}` },
        ...(may('orders.manage') && row.isActive ? [{ id: 'order', label: t('purchasing.orders.new', 'New purchase order'), href: `/backend/purchase-orders/create?supplierId=${row.id}` }] : []),
      ]}
      loadError={t('purchasing.suppliers.loadError', 'We could not load your suppliers.')}
      noMatches={{ title: t('purchasing.suppliers.noMatches', 'No suppliers match your search'), description: t('purchasing.list.noMatchesHint', 'Try another search, or clear the filters.') }}
      empty={{ picture: 'truck', title: t('purchasing.suppliers.empty', 'No suppliers yet'), description: t('purchasing.suppliers.emptyHint', 'Add the companies you purchase from. A supplier is required for every purchase order.'), actions: add }}
    />
  )
}
