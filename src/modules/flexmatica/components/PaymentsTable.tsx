"use client"

import * as React from 'react'
import type { LegacyColumnDef as ColumnDef } from '@tanstack/react-table/legacy'
import { useLocale, useT } from '@open-mercato/shared/lib/i18n/context'
import { StatusBadge } from '@open-mercato/ui/primitives/status-badge'
import { RecordTable } from '../../../components/records/RecordTable'
import { formatDay, formatMoney } from '../../../lib/format'
import type { PaymentSummary } from '../types'

const linkOf = ({ direction, document }: PaymentSummary) => (!document ? null : direction === 'received' ? `/backend/sales/orders/${document.id}` : `/backend/supplier-bills/${document.id}`)

/** Every payment from customers and to suppliers. They are added on the order, the invoice or the bill. */
export default function PaymentsTable() {
  const t = useT()
  const locale = useLocale()
  const received = t('flexmatica.payments.received', 'Received')
  const paid = t('flexmatica.payments.paid', 'Paid')

  const columns = React.useCallback((): ColumnDef<PaymentSummary>[] => [
    { accessorKey: 'day', header: t('flexmatica.payments.day', 'Payment date'), meta: { priority: 1, truncate: false }, cell: ({ row }) => formatDay(row.original.day, locale) },
    { accessorKey: 'direction', header: t('flexmatica.payments.direction', 'Type'), enableSorting: false, meta: { priority: 1, truncate: false }, cell: ({ row }) => <StatusBadge variant={row.original.direction === 'received' ? 'success' : 'neutral'}>{row.original.direction === 'received' ? received : paid}</StatusBadge> },
    {
      accessorKey: 'amount', header: t('flexmatica.payments.amount', 'Amount'), meta: { priority: 1, truncate: false },
      cell: ({ row: { original } }) => (
        <span className="tabular-nums">
          {formatMoney(original.amount, original.currency, locale)}
          {Number(original.refunded) > 0 ? <span className="block text-xs text-muted-foreground">{t('flexmatica.payments.refunded', '{amount} refunded', { amount: formatMoney(original.refunded, original.currency, locale) })}</span> : null}
        </span>
      ),
    },
    { accessorKey: 'party', header: t('flexmatica.payments.party', 'Customer or supplier'), enableSorting: false, meta: { priority: 2 }, cell: ({ row }) => row.original.party ?? '—' },
    { id: 'document', header: t('flexmatica.payments.document', 'Order or supplier bill'), enableSorting: false, meta: { priority: 2, truncate: false }, cell: ({ row }) => row.original.document?.number ?? '—' },
    { accessorKey: 'method', header: t('flexmatica.payments.method', 'Method'), enableSorting: false, meta: { priority: 3 }, cell: ({ row }) => row.original.method ?? '—' },
    { accessorKey: 'reference', header: t('flexmatica.payments.reference', 'Reference'), enableSorting: false, meta: { priority: 4 }, cell: ({ row }) => row.original.reference ?? '—' },
  ], [locale, paid, received, t])

  return (
    <RecordTable<PaymentSummary>
      title={t('flexmatica.payments.title', 'Payments')}
      queryKey="flexmatica"
      url="/api/flexmatica/payments"
      tableId="flexmatica.payments"
      columns={columns}
      defaultSort={{ id: 'day', desc: true }}
      filters={[{ id: 'direction', label: t('flexmatica.payments.direction', 'Type'), type: 'select', options: [{ value: 'received', label: received }, { value: 'paid', label: paid }] }]}
      searchPlaceholder={t('flexmatica.payments.search', 'Search by order, bill or supplier')}
      rowHref={(row) => linkOf(row) ?? '/backend/payments'}
      rowActions={(row) => {
        const href = linkOf(row)
        return href ? [{ id: 'open', label: row.direction === 'received' ? t('flexmatica.payments.openOrder', 'Open order') : t('flexmatica.payments.openBill', 'Open bill'), href }] : []
      }}
      loadError={t('flexmatica.payments.loadError', 'We could not load your payments.')}
      noMatches={{ title: t('flexmatica.payments.noMatches', 'No payments match your search'), description: t('flexmatica.payments.noMatchesHint', 'Try another search, or clear the filters.') }}
      empty={{ picture: 'coins', title: t('flexmatica.payments.empty', 'No payments yet'), description: t('flexmatica.payments.emptyHint', 'Customer and supplier payments appear here once they are recorded.') }}
    />
  )
}
