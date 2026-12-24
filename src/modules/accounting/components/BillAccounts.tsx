"use client"

import * as React from 'react'
import Link from 'next/link'
import { useLocale, useT } from '@open-mercato/shared/lib/i18n/context'
import { Button } from '@open-mercato/ui/primitives/button'
import { Section } from '../../../components/records/Facts'
import { formatMoney } from '../../../lib/format'
import type { BillAccounts as BillAccountsView } from '../types'
import { AccountSelect } from './AccountSelect'
import { useBooks, useBooksActions, useMay } from './useBooks'

/** On a supplier bill: where each line goes in the books. It shows nothing to people who can't see the books. */
export function BillAccounts({ billId, version }: { billId: string; version: string }) {
  const t = useT()
  const locale = useLocale()
  const may = useMay()
  const { busy, send } = useBooksActions()
  const { data } = useBooks<BillAccountsView>(may('view') ? `bills/${billId}?version=${encodeURIComponent(version)}` : null)
  if (!data?.started || !data.lines.length) return null

  const choose = (billLineId: string, accountId: string) => send({
    method: 'PUT', url: `/api/accounting/bills/${billId}`, body: { lines: [{ billLineId, accountId }] }, resourceKind: 'accounting.bill',
  }, t('accounting.bills.saved', 'Account saved. The next bill from this supplier uses it by default.'))

  return (
    <Section
      title={t('accounting.bills.title', 'Expense accounts')}
      action={data.entryId ? <Button asChild variant="outline" size="sm"><Link href={`/backend/accounting/journal/${data.entryId}`}>{t('accounting.bills.entry', 'View journal entry')}</Link></Button> : undefined}
    >
      <ul className="divide-y">
        {data.lines.map((line) => (
          <li key={line.id} className="grid gap-2 py-3 text-sm sm:grid-cols-2 sm:items-center">
            <span className="min-w-0"><span className="font-medium">{line.name}</span><span className="text-muted-foreground">{` · ${formatMoney(line.amount, line.currency, locale)}`}</span></span>
            {line.canChoose && may('post')
              ? <AccountSelect choices={data.choices} value={line.accountId} onChange={(accountId) => { void choose(line.id, accountId) }} label={t('accounting.bills.accountFor', 'Account for {line}', { line: line.name })} disabled={busy} />
              : <span className="text-muted-foreground sm:text-right">{line.accountName ?? '—'}</span>}
          </li>
        ))}
      </ul>
    </Section>
  )
}
