"use client"

import * as React from 'react'
import { useLocale, useT } from '@open-mercato/shared/lib/i18n/context'
import { useConfirmDialog } from '@open-mercato/ui/backend/confirm-dialog'
import { Page, PageBody, PageHeader } from '@open-mercato/ui/backend/Page'
import { Button } from '@open-mercato/ui/primitives/button'
import { StatusBadge } from '@open-mercato/ui/primitives/status-badge'
import { formatQuantity, fromDay, toDay } from '../../../lib/format'
import type { Period } from '../types'
import { Started } from './Started'
import { useBooks, useBooksActions, useMay } from './useBooks'

export function MonthsPage() {
  const t = useT()
  const months = useBooks<{ items: Period[] }>('months')
  return (
    <Page>
      <PageHeader title={t('accounting.months.title', 'Accounting periods')} description={t('accounting.months.description', 'Close a period after you report its figures, so its balances can’t change.')} />
      <PageBody><Started from={months}>{({ items }) => <MonthsTable items={items} />}</Started></PageBody>
    </Page>
  )
}

function MonthsTable({ items }: { items: Period[] }) {
  const t = useT()
  const locale = useLocale()
  const may = useMay()
  const { busy, send } = useBooksActions()
  const { confirm, ConfirmDialogElement } = useConfirmDialog()
  const names = new Intl.DateTimeFormat(locale, { month: 'long', year: 'numeric' })
  const nameOf = (month: Period) => names.format(fromDay(month.from) as Date)
  const today = toDay(new Date())

  const change = async (month: Period) => {
    const name = nameOf(month)
    const sure = await confirm(month.locked ? {
      title: t('accounting.months.unlockTitle', 'Reopen {month}?', { month: name }),
      text: t('accounting.months.unlockText', 'This period and all later ones can change again. If you already reported these figures, please inform the recipients.'),
      confirmText: t('accounting.months.unlock', 'Reopen period'),
    } : {
      title: t('accounting.months.lockTitle', 'Close {month}?', { month: name }),
      text: t('accounting.months.lockText', 'This period and all earlier ones are closed. Later changes to their documents are posted to the next open period.'),
      confirmText: t('accounting.months.lock', 'Close period'),
    })
    if (sure) await send({ method: 'PUT', url: `/api/accounting/months/${month.id}`, body: { locked: !month.locked }, resourceKind: 'accounting.month' }, month.locked ? t('accounting.months.unlocked', 'Period reopened.') : t('accounting.months.lockedDone', 'Period closed.'))
  }

  return (
    <div className="overflow-x-auto rounded-lg border bg-card">
      <table className="w-full text-sm">
        <caption className="sr-only">{t('accounting.months.title', 'Accounting periods')}</caption>
        <thead>
          <tr className="border-b text-left text-muted-foreground">
            <th scope="col" className="px-4 py-3 font-medium">{t('accounting.fields.month', 'Period')}</th>
            <th scope="col" className="hidden px-4 py-3 text-right font-medium sm:table-cell">{t('accounting.fields.entries', 'Entries')}</th>
            <th scope="col" className="px-4 py-3 font-medium">{t('accounting.fields.status', 'Status')}</th>
            <td />
          </tr>
        </thead>
        <tbody className="divide-y">
          {items.map((month) => (
            <tr key={month.id}>
              <th scope="row" className="px-4 py-3 text-left font-medium">{nameOf(month)}</th>
              <td className="hidden px-4 py-3 text-right tabular-nums sm:table-cell">{formatQuantity(String(month.entries), locale)}</td>
              <td className="px-4 py-3">{month.locked ? <StatusBadge variant="neutral">{t('accounting.months.isLocked', 'Closed')}</StatusBadge> : <StatusBadge variant="success">{t('accounting.months.isOpen', 'Open')}</StatusBadge>}</td>
              <td className="px-4 py-2 text-right">
                {may('manage') && (month.locked || month.to < today) ? <Button type="button" variant="outline" size="sm" disabled={busy} aria-label={`${month.locked ? t('accounting.months.unlock', 'Reopen period') : t('accounting.months.lock', 'Close period')} ${nameOf(month)}`} onClick={() => { void change(month) }}>{month.locked ? t('accounting.months.unlock', 'Reopen period') : t('accounting.months.lock', 'Close period')}</Button> : null}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {ConfirmDialogElement}
    </div>
  )
}
