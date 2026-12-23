"use client"

import * as React from 'react'
import Link from 'next/link'
import type { LegacyColumnDef as ColumnDef } from '@tanstack/react-table/legacy'
import { useLocale, useT } from '@open-mercato/shared/lib/i18n/context'
import { Button } from '@open-mercato/ui/primitives/button'
import { StatusBadge } from '@open-mercato/ui/primitives/status-badge'
import { RecordTable } from '../../../components/records/RecordTable'
import { formatDay, formatMoney } from '../../../lib/format'
import { POSTING_KINDS, type EntryList, type EntrySummary } from '../types'
import { Started } from './Started'
import { ACCOUNTING_KEY, useBooks, useMay } from './useBooks'
import { aboutEntry, kindName } from './words'

const URL = '/backend/accounting/journal'

export function EntryBadge({ entry }: { entry: Pick<EntrySummary, 'type' | 'reversedBy'> }) {
  const t = useT()
  if (entry.type === 'REVERSAL') return <StatusBadge variant="neutral">{t('accounting.entries.reversal', 'Reversal')}</StatusBadge>
  if (entry.reversedBy) return <StatusBadge variant="warning">{t('accounting.entries.reversed', 'Reversed')}</StatusBadge>
  if (entry.type === 'OPENING') return <StatusBadge variant="info">{t('accounting.entries.opening', 'Opening balances')}</StatusBadge>
  return null
}

export default function JournalTable() {
  const t = useT()
  const locale = useLocale()
  const may = useMay()
  const started = useBooks<{ startDay: string }>('year')

  const columns = React.useCallback((list: EntryList | undefined): ColumnDef<EntrySummary>[] => [
    { accessorKey: 'number', header: t('accounting.fields.number', 'Number'), meta: { priority: 2 }, cell: ({ row }) => <span className="tabular-nums">{row.original.number}</span> },
    { accessorKey: 'day', header: t('accounting.fields.day', 'Day'), meta: { priority: 1 }, cell: ({ row }) => formatDay(row.original.day, locale) },
    { accessorKey: 'description', header: t('accounting.fields.what', 'What for'), enableSorting: false, meta: { priority: 1 }, cell: ({ row }) => (
      <span className="flex flex-wrap items-center gap-2"><span className="font-medium">{aboutEntry(t, row.original)}</span><EntryBadge entry={row.original} /></span>
    ) },
    { accessorKey: 'amount', header: t('accounting.fields.amount', 'Amount'), enableSorting: false, meta: { priority: 1 }, cell: ({ row }) => <span className="tabular-nums">{list ? formatMoney(row.original.amount, list.currency, locale) : ''}</span> },
  ], [locale, t])

  return (
    <Started from={started}>
      {() => (
        <RecordTable<EntrySummary, EntryList>
          title={t('accounting.entries.title', 'Journal')}
          queryKey={ACCOUNTING_KEY}
          url="/api/accounting/entries"
          tableId="accounting.entries"
          columns={columns}
          defaultSort={{ id: 'number', desc: true }}
          filters={[{
            id: 'kind',
            label: t('accounting.fields.kind', 'Kind'),
            type: 'select',
            options: [{ value: 'manual', label: kindName(t, null) }, ...POSTING_KINDS.map((kind) => ({ value: kind, label: kindName(t, kind) }))],
          }]}
          searchPlaceholder={t('accounting.entries.search', 'Search by document or text')}
          actions={may('post') ? <Button asChild><Link href={`${URL}/create`}>{t('accounting.entries.add', 'Add entry')}</Link></Button> : null}
          rowHref={(row) => `${URL}/${row.id}`}
          rowActions={(row) => [
            { id: 'open', label: t('accounting.actions.open', 'Open'), href: `${URL}/${row.id}` },
            ...(row.href ? [{ id: 'document', label: t('accounting.entries.openDocument', 'Open document'), href: row.href }] : []),
          ]}
          loadError={t('accounting.errors.load', 'We could not load your books.')}
          noMatches={{ title: t('accounting.entries.noMatches', 'No entries match your search'), description: t('accounting.list.noMatchesHint', 'Try another search, or clear the filters.') }}
          empty={{ picture: 'papers', title: t('accounting.entries.empty', 'No entries yet'), description: t('accounting.entries.emptyHint', 'They show up by themselves once you send an invoice, receive goods or add a bill.') }}
        />
      )}
    </Started>
  )
}
