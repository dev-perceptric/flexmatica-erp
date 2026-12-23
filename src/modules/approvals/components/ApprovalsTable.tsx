"use client"

import * as React from 'react'
import type { LegacyColumnDef as ColumnDef } from '@tanstack/react-table/legacy'
import { useLocale, useT, type TranslateFn } from '@open-mercato/shared/lib/i18n/context'
import { StatusBadge, type StatusBadgeVariant } from '@open-mercato/ui/primitives/status-badge'
import { RecordTable } from '../../../components/records/RecordTable'
import type { ApprovalKind } from '../../../lib/approvalGate'
import { formatDay, formatMoney } from '../../../lib/format'
import { REQUEST_STATUSES, type RequestStatus, type RequestSummary } from '../types'
import { DeclineDialog } from './NoteDialog'
import { APPROVALS_KEY, useApprovalActions } from './useApprovals'

const STATUS_VARIANTS: Record<RequestStatus, StatusBadgeVariant> = { waiting: 'warning', approved: 'success', declined: 'error', withdrawn: 'neutral' }
const PAGES: Record<ApprovalKind, string> = { sales_order: '/backend/sales/orders', purchase_order: '/backend/purchase-orders' }

const statusLabel = (t: TranslateFn, status: RequestStatus): string => ({
  waiting: t('approvals.status.waiting', 'Waiting'),
  approved: t('approvals.status.approved', 'Approved'),
  declined: t('approvals.status.declined', 'Declined'),
  withdrawn: t('approvals.status.withdrawn', 'Taken back'),
}[status])

const kindLabel = (t: TranslateFn, kind: ApprovalKind): string =>
  kind === 'sales_order' ? t('approvals.kind.sales_order', 'Sales order') : t('approvals.kind.purchase_order', 'Purchase order')

export default function ApprovalsTable() {
  const t = useT()
  const locale = useLocale()
  const { busy, send } = useApprovalActions()
  const [declining, setDeclining] = React.useState<RequestSummary | null>(null)

  const columns = React.useCallback((): ColumnDef<RequestSummary>[] => [
    { accessorKey: 'number', header: t('approvals.fields.order', 'Order'), meta: { priority: 1, truncate: false }, cell: ({ row }) => <span className="font-medium">{row.original.number}</span> },
    { accessorKey: 'kind', header: t('approvals.fields.kind', 'Type'), enableSorting: false, meta: { priority: 3 }, cell: ({ row }) => kindLabel(t, row.original.kind) },
    { accessorKey: 'party', header: t('approvals.fields.party', 'Customer or supplier'), enableSorting: false, meta: { priority: 2 }, cell: ({ row }) => row.original.party ?? '—' },
    { accessorKey: 'total', header: t('approvals.fields.total', 'Total'), meta: { priority: 1 }, cell: ({ row }) => <span className="tabular-nums">{formatMoney(row.original.total, row.original.currencyCode, locale)}</span> },
    { accessorKey: 'status', header: t('approvals.fields.status', 'Status'), enableSorting: false, meta: { priority: 1 }, cell: ({ row }) => <StatusBadge variant={STATUS_VARIANTS[row.original.status]} dot>{statusLabel(t, row.original.status)}</StatusBadge> },
    { accessorKey: 'requestedBy', header: t('approvals.fields.requestedBy', 'Asked by'), enableSorting: false, meta: { priority: 2 }, cell: ({ row }) => row.original.requestedBy ?? '—' },
    { accessorKey: 'requestedAt', header: t('approvals.fields.requestedAt', 'Asked on'), meta: { priority: 3 }, cell: ({ row }) => formatDay(row.original.requestedAt.slice(0, 10), locale) },
    { accessorKey: 'decidedBy', header: t('approvals.fields.decidedBy', 'Answered by'), enableSorting: false, meta: { priority: 4 }, cell: ({ row }) => row.original.decidedBy ?? '—' },
  ], [locale, t])

  const answer = (request: RequestSummary, body: Record<string, unknown>, message: string) =>
    send({ method: 'PUT', url: `/api/approvals/requests/${request.id}`, body: { ...body, amount: request.total }, updatedAt: request.updatedAt, resourceKind: 'approvals.request' }, message)
  const hrefOf = (request: RequestSummary) => `${PAGES[request.kind]}/${request.recordId}`

  return (
    <>
      <RecordTable<RequestSummary>
        title={t('approvals.title', 'Approvals')}
        queryKey={APPROVALS_KEY}
        url="/api/approvals/requests"
        tableId="approvals.requests"
        columns={columns}
        defaultSort={{ id: 'requestedAt', desc: true }}
        filters={[
          { id: 'status', label: t('approvals.fields.status', 'Status'), type: 'select', options: REQUEST_STATUSES.map((value) => ({ value, label: statusLabel(t, value) })) },
          { id: 'kind', label: t('approvals.fields.kind', 'Type'), type: 'select', options: (['sales_order', 'purchase_order'] as const).map((value) => ({ value, label: kindLabel(t, value) })) },
        ]}
        searchPlaceholder={t('approvals.search', 'Search by order number')}
        rowHref={hrefOf}
        rowActions={(row) => [
          { id: 'open', label: t('approvals.actions.open', 'Open order'), href: hrefOf(row) },
          ...(row.canDecide ? [
            { id: 'approve', label: t('approvals.actions.approve', 'Approve'), onSelect: () => { void answer(row, { decision: 'approve' }, t('approvals.approved', 'Order approved.')) } },
            { id: 'decline', label: t('approvals.actions.decline', 'Decline'), destructive: true, onSelect: () => setDeclining(row) },
          ] : []),
        ]}
        loadError={t('approvals.loadError', 'We could not load the approvals.')}
        noMatches={{ title: t('approvals.noMatches', 'No approvals match your search'), description: t('approvals.noMatchesHint', 'Try another search, or clear the filters.') }}
        empty={{ picture: 'stamp', title: t('approvals.empty', 'Nothing to approve yet'), description: t('approvals.emptyHint', 'When an order is above the amount in your approval rules, the request shows up here.') }}
      />
      {declining ? (
        <DeclineDialog
          number={declining.number}
          busy={busy}
          onSave={(reason) => { void answer(declining, { decision: 'decline', reason }, t('approvals.declined', 'Order declined.')).then((saved) => { if (saved) setDeclining(null) }) }}
          onClose={() => setDeclining(null)}
        />
      ) : null}
    </>
  )
}
