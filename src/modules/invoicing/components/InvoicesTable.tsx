"use client"

import * as React from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { keepPreviousData, useQuery } from '@tanstack/react-query'
import type { SortingState } from '@tanstack/react-table'
import type { LegacyColumnDef as ColumnDef } from '@tanstack/react-table/legacy'
import { formatPriceWithCurrency } from '@open-mercato/core/modules/sales/components/PriceWithCurrency'
import { useOrganizationScopeVersion } from '@open-mercato/shared/lib/frontend/useOrganizationScope'
import { useLocale, useT } from '@open-mercato/shared/lib/i18n/context'
import { DataTable } from '@open-mercato/ui/backend/DataTable'
import type { FilterValues } from '@open-mercato/ui/backend/FilterBar'
import { RowActions } from '@open-mercato/ui/backend/RowActions'
import { ErrorMessage } from '@open-mercato/ui/backend/detail'
import { readApiResultOrThrow } from '@open-mercato/ui/backend/utils/apiCall'
import { Button } from '@open-mercato/ui/primitives/button'
import { PictureEmptyState } from '../../../components/pictures/PictureEmptyState'
import { INVOICE_STATUSES, type InvoiceList, type InvoiceSummary } from '../types'
import { formatDay } from './format'
import { InvoiceStatusBadge, statusLabel } from './InvoiceStatusBadge'
import { INVOICES_KEY } from './useInvoiceActions'

const PAGE_SIZE = 50

export default function InvoicesTable() {
  const t = useT()
  const locale = useLocale()
  const router = useRouter()
  const scopeVersion = useOrganizationScopeVersion()
  const [search, setSearch] = React.useState('')
  const [filters, setFilters] = React.useState<FilterValues>({})
  const [sorting, setSorting] = React.useState<SortingState>([{ id: 'issueDate', desc: true }])
  const [page, setPage] = React.useState(1)

  const params = React.useMemo(() => {
    const next = new URLSearchParams({ page: String(page), pageSize: String(PAGE_SIZE) })
    if (search.trim()) next.set('search', search.trim())
    if (typeof filters.status === 'string' && filters.status) next.set('status', filters.status)
    if (sorting[0]) {
      next.set('sortField', sorting[0].id)
      next.set('sortDir', sorting[0].desc ? 'desc' : 'asc')
    }
    return next.toString()
  }, [filters.status, page, search, sorting])

  const loadError = t('invoicing.list.loadError', 'We could not load your invoices.')
  const { data, isLoading, error, refetch } = useQuery({
    queryKey: [INVOICES_KEY, 'list', params, scopeVersion],
    queryFn: () => readApiResultOrThrow<InvoiceList>(`/api/invoicing/invoices?${params}`, undefined, { errorMessage: loadError }),
    placeholderData: keepPreviousData,
  })

  const columns = React.useMemo<ColumnDef<InvoiceSummary>[]>(() => {
    const money = (key: 'total' | 'due') => ({ row }: { row: { original: InvoiceSummary } }) => (
      <span className="tabular-nums">{formatPriceWithCurrency(row.original[key], row.original.currency, '—', locale)}</span>
    )
    return [
      { accessorKey: 'number', header: t('invoicing.fields.number', 'Invoice'), meta: { priority: 1, truncate: false }, cell: ({ row }) => <span className="font-medium">{row.original.number}</span> },
      { accessorKey: 'customerName', header: t('invoicing.fields.customer', 'Customer'), enableSorting: false, meta: { priority: 1 }, cell: ({ row }) => row.original.customerName ?? '—' },
      { accessorKey: 'status', header: t('invoicing.fields.status', 'Status'), enableSorting: false, meta: { priority: 1 }, cell: ({ row }) => (
        <div className="flex flex-col items-start gap-1">
          <InvoiceStatusBadge status={row.original.status} />
          {row.original.orderChange ? (
            <span className="text-xs text-muted-foreground">
              {row.original.orderChange === 'canceled'
                ? t('invoicing.list.orderCanceled', 'Order canceled')
                : row.original.orderChange === 'lower'
                  ? t('invoicing.list.orderLower', 'Credit note required')
                  : t('invoicing.list.orderChanged', 'Order total changed')}
            </span>
          ) : null}
        </div>
      ) },
      { accessorKey: 'issueDate', header: t('invoicing.fields.issueDate', 'Issue date'), meta: { priority: 3 }, cell: ({ row }) => formatDay(row.original.issueDate, locale) },
      { accessorKey: 'dueDate', header: t('invoicing.fields.dueDate', 'Due date'), meta: { priority: 2 }, cell: ({ row }) => formatDay(row.original.dueDate, locale) },
      { accessorKey: 'total', header: t('invoicing.fields.total', 'Total'), meta: { priority: 2 }, cell: money('total') },
      { accessorKey: 'due', header: t('invoicing.fields.due', 'Balance due'), meta: { priority: 1 }, cell: money('due') },
      { accessorKey: 'orderNumber', header: t('invoicing.fields.order', 'Order'), enableSorting: false, meta: { priority: 4, truncate: false }, cell: ({ row }) => row.original.orderNumber ?? '—' },
    ]
  }, [locale, t])

  const isFiltered = Boolean(search.trim() || filters.status)
  const startOver = <T,>(set: (value: T) => void) => (value: T) => { set(value); setPage(1) }

  if (error && !data) {
    return <ErrorMessage label={loadError} action={<Button variant="outline" size="sm" onClick={() => { void refetch() }}>{t('invoicing.actions.retry', 'Try again')}</Button>} />
  }

  return (
    <DataTable
      title={t('invoicing.list.title', 'Invoices')}
      titleHeadingLevel={1}
      entityId="sales:sales_invoice"
      extensionTableId="invoicing.invoices"
      perspective={{ tableId: 'invoicing.invoices.list' }}
      columns={columns}
      data={data?.items ?? []}
      isLoading={isLoading}
      searchValue={search}
      onSearchChange={startOver(setSearch)}
      searchPlaceholder={t('invoicing.list.search', 'Search by invoice or order number')}
      filters={[{
        id: 'status',
        label: t('invoicing.fields.status', 'Status'),
        type: 'select',
        options: INVOICE_STATUSES.map((value) => ({ value, label: statusLabel(t, value) })),
      }]}
      filterValues={filters}
      onFiltersApply={startOver(setFilters)}
      onFiltersClear={() => startOver(setFilters)({})}
      sortable
      manualSorting
      sorting={sorting}
      onSortingChange={startOver(setSorting)}
      actions={<Button asChild variant="outline"><Link href="/backend/credit-notes">{t('invoicing.creditNote.listTitle', 'Credit notes')}</Link></Button>}
      onRowClick={(row) => router.push(`/backend/invoices/${row.id}`)}
      rowActions={(row) => (
        <RowActions
          items={[
            { id: 'view', label: t('invoicing.actions.view', 'View invoice'), href: `/backend/invoices/${row.id}` },
            ...(row.orderId ? [{ id: 'order', label: t('invoicing.actions.viewOrder', 'View order'), href: `/backend/sales/orders/${row.orderId}` }] : []),
          ]}
        />
      )}
      emptyState={isFiltered ? (
        <PictureEmptyState picture="loupe" title={t('invoicing.list.noMatches', 'No invoices match your search')} description={t('invoicing.list.noMatchesHint', 'Try another number, or clear the filters.')} />
      ) : (
        <PictureEmptyState
          picture="papers"
          title={t('invoicing.list.empty', 'No invoices yet')}
          description={t('invoicing.list.emptyHint', 'Open an order and choose the Invoices tab to create your first one.')}
          actions={<Button asChild variant="outline"><Link href="/backend/sales/orders">{t('invoicing.actions.goToOrders', 'Go to orders')}</Link></Button>}
        />
      )}
      pagination={{ page, pageSize: PAGE_SIZE, total: data?.total ?? 0, totalPages: data?.totalPages ?? 1, onPageChange: setPage }}
    />
  )
}
