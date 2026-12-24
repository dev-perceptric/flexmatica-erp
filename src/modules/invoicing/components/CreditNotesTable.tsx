"use client"

import * as React from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { keepPreviousData, useQuery } from '@tanstack/react-query'
import type { LegacyColumnDef as ColumnDef } from '@tanstack/react-table/legacy'
import { formatPriceWithCurrency } from '@open-mercato/core/modules/sales/components/PriceWithCurrency'
import { useOrganizationScopeVersion } from '@open-mercato/shared/lib/frontend/useOrganizationScope'
import { useLocale, useT } from '@open-mercato/shared/lib/i18n/context'
import { DataTable } from '@open-mercato/ui/backend/DataTable'
import { RowActions } from '@open-mercato/ui/backend/RowActions'
import { ErrorMessage } from '@open-mercato/ui/backend/detail'
import { readApiResultOrThrow } from '@open-mercato/ui/backend/utils/apiCall'
import { Button } from '@open-mercato/ui/primitives/button'
import { StatusBadge } from '@open-mercato/ui/primitives/status-badge'
import { PictureEmptyState } from '../../../components/pictures/PictureEmptyState'
import type { CreditNoteList, CreditNoteSummary } from '../types'
import { formatDay } from './format'
import { INVOICES_KEY } from './useInvoiceActions'

const PAGE_SIZE = 50

export function CreditNoteStatus({ canceled }: { canceled: boolean }) {
  const t = useT()
  return <StatusBadge variant={canceled ? 'neutral' : 'success'} dot>{canceled ? t('invoicing.status.canceled', 'Canceled') : t('invoicing.creditNote.active', 'Active')}</StatusBadge>
}

export default function CreditNotesTable() {
  const t = useT()
  const locale = useLocale()
  const router = useRouter()
  const scopeVersion = useOrganizationScopeVersion()
  const [search, setSearch] = React.useState('')
  const [page, setPage] = React.useState(1)
  const params = new URLSearchParams({ page: String(page), pageSize: String(PAGE_SIZE), ...(search.trim() ? { search: search.trim() } : {}) }).toString()
  const loadError = t('invoicing.creditNote.listError', 'We could not load your credit notes.')
  const { data, isLoading, error, refetch } = useQuery({
    queryKey: [INVOICES_KEY, 'credit-notes', 'list', params, scopeVersion],
    queryFn: () => readApiResultOrThrow<CreditNoteList>(`/api/invoicing/credit-notes?${params}`, undefined, { errorMessage: loadError }),
    placeholderData: keepPreviousData,
  })

  const columns = React.useMemo<ColumnDef<CreditNoteSummary>[]>(() => [
    { accessorKey: 'number', header: t('invoicing.creditNote.title', 'Credit note'), meta: { priority: 1, truncate: false }, cell: ({ row }) => <span className="font-medium">{row.original.number}</span> },
    { accessorKey: 'customerName', header: t('invoicing.fields.customer', 'Customer'), meta: { priority: 1 }, cell: ({ row }) => row.original.customerName ?? '—' },
    { accessorKey: 'canceled', header: t('invoicing.fields.status', 'Status'), meta: { priority: 2 }, cell: ({ row }) => <CreditNoteStatus canceled={row.original.canceled} /> },
    { accessorKey: 'issueDate', header: t('invoicing.fields.issueDate', 'Issue date'), meta: { priority: 2 }, cell: ({ row }) => formatDay(row.original.issueDate, locale) },
    { accessorKey: 'total', header: t('invoicing.fields.total', 'Total'), meta: { priority: 1 }, cell: ({ row }) => <span className="tabular-nums">{formatPriceWithCurrency(row.original.total, row.original.currency, '—', locale)}</span> },
    { accessorKey: 'invoiceNumber', header: t('invoicing.fields.number', 'Invoice'), meta: { priority: 3 }, cell: ({ row }) => row.original.invoiceNumber ?? '—' },
    { accessorKey: 'orderNumber', header: t('invoicing.fields.order', 'Order'), meta: { priority: 4, truncate: false }, cell: ({ row }) => row.original.orderNumber ?? '—' },
  ], [locale, t])

  if (error && !data) {
    return <ErrorMessage label={loadError} action={<Button variant="outline" size="sm" onClick={() => { void refetch() }}>{t('invoicing.actions.retry', 'Try again')}</Button>} />
  }
  return (
    <DataTable
      title={t('invoicing.creditNote.listTitle', 'Credit notes')}
      titleHeadingLevel={1}
      entityId="sales:sales_credit_memo"
      extensionTableId="invoicing.credit-notes"
      perspective={{ tableId: 'invoicing.credit-notes.list' }}
      columns={columns}
      data={data?.items ?? []}
      isLoading={isLoading}
      searchValue={search}
      onSearchChange={(value) => { setSearch(value); setPage(1) }}
      searchPlaceholder={t('invoicing.creditNote.search', 'Search by credit note, invoice or order number')}
      onRowClick={(row) => router.push(`/backend/credit-notes/${row.id}`)}
      rowActions={(row) => (
        <RowActions
          items={[
            { id: 'view', label: t('invoicing.creditNote.view', 'View credit note'), href: `/backend/credit-notes/${row.id}` },
            ...(row.invoiceId ? [{ id: 'invoice', label: t('invoicing.actions.view', 'View invoice'), href: `/backend/invoices/${row.invoiceId}` }] : []),
          ]}
        />
      )}
      emptyState={search.trim() ? (
        <PictureEmptyState picture="loupe" title={t('invoicing.creditNote.noMatches', 'No credit notes match your search')} description={t('invoicing.creditNote.noMatchesHint', 'Try another number.')} />
      ) : (
        <PictureEmptyState
          picture="papers"
          title={t('invoicing.creditNote.empty', 'No credit notes yet')}
          description={t('invoicing.creditNote.emptyHint', 'When an order total falls below its invoice, for example after a return, you can issue a credit note from the invoice.')}
          actions={<Button asChild variant="outline"><Link href="/backend/invoices">{t('invoicing.actions.goToInvoices', 'Go to invoices')}</Link></Button>}
        />
      )}
      pagination={{ page, pageSize: PAGE_SIZE, total: data?.total ?? 0, totalPages: data?.totalPages ?? 1, onPageChange: setPage }}
    />
  )
}
