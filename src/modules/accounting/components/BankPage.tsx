"use client"

import * as React from 'react'
import Link from 'next/link'
import { useRouter, useSearchParams } from 'next/navigation'
import { useLocale, useT } from '@open-mercato/shared/lib/i18n/context'
import { useConfirmDialog } from '@open-mercato/ui/backend/confirm-dialog'
import { ActionsDropdown } from '@open-mercato/ui/backend/forms'
import { Page, PageBody, PageHeader } from '@open-mercato/ui/backend/Page'
import { Button } from '@open-mercato/ui/primitives/button'
import { SegmentedControl, SegmentedControlItem } from '@open-mercato/ui/primitives/segmented-control'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@open-mercato/ui/primitives/select'
import { StatusBadge } from '@open-mercato/ui/primitives/status-badge'
import { PictureEmptyState } from '../../../components/pictures/PictureEmptyState'
import { formatDay, formatMoney, formatQuantity } from '../../../lib/format'
import type { BankAccount, BankCandidate, BankLine, BankLineList, BankLineStatus } from '../types'
import { BankFileDialog } from './BankFileDialog'
import { MatchDialog } from './MatchDialog'
import { Started } from './Started'
import { useBooks, useBooksActions, useMay } from './useBooks'
import { aboutEntry } from './words'

const PAGE_SIZE = 50
const STATUSES: BankLineStatus[] = ['open', 'matched', 'ignored']

export function BankPage() {
  const t = useT()
  const banks = useBooks<{ items: BankAccount[] }>('bank')
  return (
    <Page>
      <PageHeader title={t('accounting.bank.title', 'Bank')} description={t('accounting.bank.description', 'Compare your books with your bank. Add a file from your bank, and Flexmatica finds the payments that belong together.')} />
      <PageBody><Started from={banks}>{({ items }) => <Bank banks={items} />}</Started></PageBody>
    </Page>
  )
}

function Bank({ banks }: { banks: BankAccount[] }) {
  const t = useT()
  const locale = useLocale()
  const router = useRouter()
  const params = useSearchParams()
  const may = useMay()
  const { busy, send } = useBooksActions()
  const { confirm, ConfirmDialogElement } = useConfirmDialog()
  const [isAdding, setAdding] = React.useState(false)
  const bank = banks.find((entry) => entry.id === params?.get('account')) ?? banks[0]
  const status = STATUSES.find((entry) => entry === params?.get('status')) ?? 'open'
  const page = Math.max(1, Number(params?.get('page')) || 1)
  const lines = useBooks<BankLineList>(bank ? `bank/lines?accountId=${bank.id}&status=${status}&page=${page}&pageSize=${PAGE_SIZE}` : null)
  const go = (change: Record<string, string>) => router.replace(`?${new URLSearchParams({ ...(bank ? { account: bank.id } : {}), status, ...change })}`, { scroll: false })
  if (!bank) return <PictureEmptyState picture="coins" title={t('accounting.bank.none', 'No bank account yet')} description={t('accounting.bank.noneHint', 'Add one under Accounts first.')} />

  const money = (amount: string) => formatMoney(amount, bank.currency, locale)
  const names: Record<BankLineStatus, string> = {
    open: t('accounting.bank.open', 'To match'),
    matched: t('accounting.bank.matched', 'Matched'),
    ignored: t('accounting.bank.ignored', 'Left out'),
  }
  const clear = async () => {
    const sure = await confirm({
      title: t('accounting.bank.clearTitle', 'Remove all lines that wait for a match?'),
      text: t('accounting.bank.clearText', 'Helpful after choosing the wrong file. Matched lines stay, and you can add the file again.'),
      confirmText: t('accounting.bank.clear', 'Remove lines'),
      cancelText: t('app.actions.close', 'Close'),
      variant: 'destructive',
    })
    if (sure) await send({ method: 'DELETE', url: '/api/accounting/bank', body: { accountId: bank.id }, resourceKind: 'accounting.account' }, t('accounting.bank.cleared', 'Lines removed.'))
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3">
          {banks.length > 1 ? (
            <div className="w-full sm:w-64">
              <Select value={bank.id} onValueChange={(account) => go({ account })}>
                <SelectTrigger aria-label={t('accounting.fields.account', 'Account')}><SelectValue /></SelectTrigger>
                <SelectContent>{banks.map((entry) => <SelectItem key={entry.id} value={entry.id}>{`${entry.number} ${entry.name}`}</SelectItem>)}</SelectContent>
              </Select>
            </div>
          ) : null}
          <SegmentedControl value={status} onValueChange={(value) => go({ status: value })} aria-label={t('accounting.fields.status', 'Status')}>
            {STATUSES.map((entry) => <SegmentedControlItem key={entry} value={entry}>{names[entry]}</SegmentedControlItem>)}
          </SegmentedControl>
        </div>
        {may('post') ? (
          <div className="flex items-center gap-2">
            <Button type="button" onClick={() => setAdding(true)}>{t('accounting.bank.add', 'Add bank file')}</Button>
            {bank.open ? <ActionsDropdown items={[{ id: 'clear', label: t('accounting.bank.clear', 'Remove lines'), destructive: true, disabled: busy, onSelect: () => { void clear() } }]} /> : null}
          </div>
        ) : null}
      </div>

      <Started from={lines}>
        {(list) => (
          <>
            {bank.lastDay ? <Summary list={list} lastDay={bank.lastDay} /> : null}
            {list.items.length ? (
              <ul className={`divide-y rounded-lg border bg-card ${lines.isFetching ? 'opacity-60' : ''}`} aria-busy={lines.isFetching}>
                {list.items.map((line) => <Line key={line.id} line={line} money={money} busy={busy} send={send} />)}
              </ul>
            ) : <Nothing status={status} isNew={!bank.lastDay} />}
            {list.totalPages > 1 ? (
              <div className="flex items-center justify-between gap-3 text-sm">
                <Button type="button" variant="outline" size="sm" disabled={page <= 1} onClick={() => go({ page: String(page - 1) })}>{t('accounting.list.previous', 'Previous')}</Button>
                <span className="text-muted-foreground">{t('accounting.list.page', 'Page {page} of {pages}', { page: formatQuantity(String(page), locale), pages: formatQuantity(String(list.totalPages), locale) })}</span>
                <Button type="button" variant="outline" size="sm" disabled={page >= list.totalPages} onClick={() => go({ page: String(page + 1) })}>{t('accounting.list.next', 'Next')}</Button>
              </div>
            ) : null}
          </>
        )}
      </Started>
      {isAdding ? <BankFileDialog bank={bank} onClose={() => setAdding(false)} /> : null}
      {ConfirmDialogElement}
    </div>
  )
}

function Nothing({ status, isNew }: { status: BankLineStatus; isNew: boolean }) {
  const t = useT()
  if (status === 'open' && !isNew) return <PictureEmptyState picture="stamp" title={t('accounting.bank.done', 'Everything is matched')} description={t('accounting.bank.doneHint', 'Nice work. Add the next file from your bank whenever you like.')} />
  if (status === 'ignored' && !isNew) return <PictureEmptyState picture="coins" title={t('accounting.bank.noIgnored', 'Nothing is left out')} description={t('accounting.bank.noIgnoredHint', 'Lines you leave out show up here, so you can bring them back.')} />
  return <PictureEmptyState picture="coins" title={t('accounting.bank.empty', 'No bank lines yet')} description={t('accounting.bank.emptyHint', 'Download your transactions from your online banking, as CSV, OFX or QFX, and add the file here.')} />
}

/** How to get from the balance in the books to the balance at the bank. */
function Summary({ list: { summary, currency }, lastDay }: { list: BankLineList; lastDay: string }) {
  const t = useT()
  const locale = useLocale()
  const money = (amount: string) => formatMoney(amount, currency, locale)
  const opposite = (amount: string) => (Number(amount) ? (amount.startsWith('-') ? amount.slice(1) : `-${amount}`) : amount)
  const rows = [
    { label: t('accounting.bank.inBooks', 'Balance in your books'), value: summary.books },
    { label: t('accounting.bank.notInBank', 'In your books, without a bank line'), value: opposite(summary.notInBank) },
    { label: t('accounting.bank.notInBooks', 'At the bank, without an entry'), value: summary.notInBooks },
  ]
  return (
    <section className="space-y-3 rounded-lg border bg-card p-4 sm:p-6">
      <dl className="space-y-2 text-sm sm:max-w-md">
        {rows.map(({ label, value }) => <div key={label} className="flex justify-between gap-6"><dt className="text-muted-foreground">{label}</dt><dd className="tabular-nums">{money(value)}</dd></div>)}
        <div className="flex justify-between gap-6 border-t pt-2 font-semibold"><dt>{t('accounting.bank.expected', 'Your bank should show')}</dt><dd className="tabular-nums">{money(summary.bank)}</dd></div>
      </dl>
      <p className="text-sm text-muted-foreground">{t('accounting.bank.expectedHint', 'Compare this with your bank statement of {day}. If it differs, a line or an opening balance is still missing.', { day: formatDay(lastDay, locale) })}</p>
    </section>
  )
}

type LineProps = { line: BankLine; money: (amount: string) => string; busy: boolean; send: ReturnType<typeof useBooksActions>['send'] }

function Line({ line, money, busy, send }: LineProps) {
  const t = useT()
  const locale = useLocale()
  const may = useMay()
  const [mode, setMode] = React.useState<'match' | 'record' | null>(null)
  const change = (body: Record<string, unknown>, message: string) => send({ method: 'PUT', url: `/api/accounting/bank/lines/${line.id}`, body, resourceKind: 'accounting.bank_line' }, message)
  const matched = t('accounting.bank.matchedDone', 'Line matched.')
  const entry = (candidate: BankCandidate) => (
    <Link href={`/backend/accounting/journal/${candidate.entryId}`} className="underline-offset-4 hover:underline">{`${aboutEntry(t, candidate)} · ${formatDay(candidate.day, locale)}`}</Link>
  )

  return (
    <li className="space-y-3 p-4">
      <div className="flex items-start justify-between gap-4">
        <div className="min-w-0 space-y-1">
          <p className="break-words font-medium">{line.description}</p>
          <p className="text-sm text-muted-foreground">{formatDay(line.day, locale)}</p>
        </div>
        <p className="whitespace-nowrap font-medium tabular-nums">{money(line.amount)}</p>
      </div>
      {line.status === 'open' ? (
        <>
          {line.suggestions.length ? (
            <ul className="space-y-2">
              {line.suggestions.map((candidate) => (
                <li key={candidate.id} className="flex flex-wrap items-center justify-between gap-2 rounded-md bg-muted px-3 py-2 text-sm">
                  <span className="min-w-0">{entry(candidate)}</span>
                  {may('post') ? <Button type="button" size="sm" disabled={busy} onClick={() => { void change({ action: 'match', entryLineIds: [candidate.id] }, matched) }}>{t('accounting.bank.thisOne', 'This is it')}</Button> : null}
                </li>
              ))}
            </ul>
          ) : null}
          {may('post') ? (
            <div className="flex flex-wrap gap-2">
              <Button type="button" variant="outline" size="sm" disabled={busy} onClick={() => setMode('record')}>{t('accounting.bank.record', 'Add to the books')}</Button>
              <Button type="button" variant="outline" size="sm" disabled={busy} onClick={() => setMode('match')}>{t('accounting.bank.find', 'Find entries')}</Button>
              <Button type="button" variant="ghost" size="sm" disabled={busy} onClick={() => { void change({ action: 'ignore' }, t('accounting.bank.ignoredDone', 'Line left out.')) }}>{t('accounting.bank.ignore', 'Leave out')}</Button>
            </div>
          ) : null}
        </>
      ) : (
        <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
          <div className="flex min-w-0 flex-wrap items-center gap-2">
            {line.matches.map((candidate) => <span key={candidate.id}>{entry(candidate)}</span>)}
            {line.recorded ? <StatusBadge variant="info">{t('accounting.bank.fromBank', 'Added from the bank')}</StatusBadge> : null}
          </div>
          {may('post') ? <Button type="button" variant="ghost" size="sm" disabled={busy} onClick={() => { void change({ action: 'reopen' }, t('accounting.bank.reopened', 'Line is open again.')) }}>{t('accounting.bank.reopen', 'Open again')}</Button> : null}
        </div>
      )}
      {mode ? <MatchDialog line={line} mode={mode} money={money} busy={busy} onSave={async (body) => { if (await change(body, matched)) setMode(null) }} onClose={() => setMode(null)} /> : null}
    </li>
  )
}
