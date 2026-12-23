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
      <PageHeader title={t('accounting.months.title', 'Months')} description={t('accounting.months.description', 'Lock a month once its numbers went to your accountant or the tax office, so they can’t change anymore.')} />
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
      title: t('accounting.months.unlockTitle', 'Unlock {month}?', { month: name }),
      text: t('accounting.months.unlockText', 'This month and the ones after it can change again. If you already sent these numbers to someone, please tell them.'),
      confirmText: t('accounting.months.unlock', 'Unlock'),
      cancelText: t('app.actions.close', 'Close'),
    } : {
      title: t('accounting.months.lockTitle', 'Lock {month}?', { month: name }),
      text: t('accounting.months.lockText', 'This month and the ones before it stay as they are. A later change to one of their documents counts in the next open month.'),
      confirmText: t('accounting.months.lock', 'Lock'),
      cancelText: t('app.actions.close', 'Close'),
    })
    if (sure) await send({ method: 'PUT', url: `/api/accounting/months/${month.id}`, body: { locked: !month.locked }, resourceKind: 'accounting.month' }, month.locked ? t('accounting.months.unlocked', 'Month unlocked.') : t('accounting.months.lockedDone', 'Month locked.'))
  }

  return (
    <div className="overflow-x-auto rounded-lg border bg-card">
      <table className="w-full text-sm">
        <caption className="sr-only">{t('accounting.months.title', 'Months')}</caption>
        <thead>
          <tr className="border-b text-left text-muted-foreground">
            <th scope="col" className="px-4 py-3 font-medium">{t('accounting.fields.month', 'Month')}</th>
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
              <td className="px-4 py-3">{month.locked ? <StatusBadge variant="neutral">{t('accounting.months.isLocked', 'Locked')}</StatusBadge> : <StatusBadge variant="success">{t('accounting.months.isOpen', 'Open')}</StatusBadge>}</td>
              <td className="px-4 py-2 text-right">
                {may('manage') && (month.locked || month.to < today) ? <Button type="button" variant="outline" size="sm" disabled={busy} aria-label={`${month.locked ? t('accounting.months.unlock', 'Unlock') : t('accounting.months.lock', 'Lock')} ${nameOf(month)}`} onClick={() => { void change(month) }}>{month.locked ? t('accounting.months.unlock', 'Unlock') : t('accounting.months.lock', 'Lock')}</Button> : null}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {ConfirmDialogElement}
    </div>
  )
}
