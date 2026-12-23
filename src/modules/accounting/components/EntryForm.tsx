"use client"

import * as React from 'react'
import { useRouter, useSearchParams } from 'next/navigation'
import { Plus, Trash2 } from 'lucide-react'
import { useQueryClient } from '@tanstack/react-query'
import { useLocale, useT } from '@open-mercato/shared/lib/i18n/context'
import { CrudForm, type CrudField, type CrudFormGroup } from '@open-mercato/ui/backend/CrudForm'
import { flash } from '@open-mercato/ui/backend/FlashMessages'
import { apiCallOrThrow } from '@open-mercato/ui/backend/utils/apiCall'
import { createCrudFormError } from '@open-mercato/ui/backend/utils/serverErrors'
import { Button } from '@open-mercato/ui/primitives/button'
import { IconButton } from '@open-mercato/ui/primitives/icon-button'
import { Input } from '@open-mercato/ui/primitives/input'
import { formatDay, formatMoney, toDay } from '../../../lib/format'
import type { Account, AccountList, Opening } from '../types'
import { AccountSelect } from './AccountSelect'
import { entryLineProblem, entryTotals, isEmptyLine, newEntryLine, type DraftEntryLine } from './entryLines'
import { Started } from './Started'
import { ACCOUNTING_KEY, useBooks } from './useBooks'

const LIST = '/backend/accounting/journal'
const linesOf = (values: Record<string, unknown>): DraftEntryLine[] => (values.lines as DraftEntryLine[] | undefined) ?? []
const typed = (value: string): string => value.replace(',', '.').trim()

export default function EntryForm() {
  const isOpening = useSearchParams()?.get('opening') === 'true'
  const accounts = useBooks<AccountList>('accounts')
  const opening = useBooks<Opening>(isOpening ? 'opening' : null)
  return (
    <Started from={accounts}>
      {(list) => (isOpening ? <Started from={opening}>{(suggested) => <Form list={list} opening={suggested} />}</Started> : <Form list={list} opening={null} />)}
    </Started>
  )
}

function Form({ list, opening }: { list: AccountList; opening: Opening | null }) {
  const t = useT()
  const locale = useLocale()
  const router = useRouter()
  const queryClient = useQueryClient()

  const fields = React.useMemo<CrudField[]>(() => (opening ? [] : [
    { id: 'day', type: 'date', label: t('accounting.fields.day', 'Day'), required: true },
    { id: 'description', type: 'text', label: t('accounting.fields.what', 'What for'), required: true, maxLength: 500 },
    { id: 'number', type: 'text', label: t('accounting.fields.documentNumber', 'Document number'), description: t('accounting.entries.numberHint', 'If there is a paper or file behind this, so you can find it again.'), maxLength: 100 },
  ]), [opening, t])

  const groups = React.useMemo<CrudFormGroup[]>(() => [
    {
      id: 'lines',
      title: t('accounting.entries.lines', 'Accounts and amounts'),
      column: 1,
      component: ({ values, setValue, errors }) => <EntryLines lines={linesOf(values)} onChange={(lines) => setValue('lines', lines)} list={list} opening={opening} error={errors.lines} />,
    },
    ...(opening ? [{
      id: 'help',
      title: t('accounting.opening.help', 'How this works'),
      column: 2 as const,
      component: () => (
        <div className="space-y-3 text-sm text-muted-foreground">
          <p>{t('accounting.opening.what', 'Your books start on {day}. This tells them what your company had and owed the evening before.', { day: formatDay(opening.day, locale) })}</p>
          <p>{t('accounting.opening.filled', 'We filled in what we know from your documents. Please add the money in your bank, and anything else like loans or equipment. Your last balance sheet has these numbers.')}</p>
          <p>{t('accounting.opening.rest', 'You don’t need to make both sides equal. The difference goes to “{account}”, and your accountant can move it from there.', { account: list.items.find((account) => account.id === opening.balanceId)?.name ?? '' })}</p>
        </div>
      ),
    }] : [{ id: 'details', title: t('accounting.entries.details', 'Details'), column: 2 as const, fields: ['day', 'description', 'number'] }]),
  ], [list, locale, opening, t])

  const initialValues = React.useMemo(() => ({
    day: toDay(new Date()),
    description: '',
    number: '',
    lines: opening
      ? [newEntryLine({ accountId: opening.bankId }), ...opening.lines.map((line) => newEntryLine({ accountId: line.accountId, [line.side]: String(Number(line.amount)) })), newEntryLine()]
      : [newEntryLine(), newEntryLine()],
  }), [opening])

  const save = async (values: Record<string, unknown>) => {
    const lines = linesOf(values).filter((line) => !isEmptyLine(line) && !(opening && !line.debit && !line.credit))
    const fail = (message: string, field = 'lines') => { throw createCrudFormError(message, { [field]: message }) }
    if (!opening && !values.day) fail(t('accounting.entries.dayMissing', 'Choose a day.'), 'day')
    if (!opening && !String(values.description ?? '').trim()) fail(t('accounting.entries.descriptionMissing', 'Write what this is for, so it makes sense a year from now.'), 'description')
    if (lines.length < (opening ? 1 : 2)) fail(t('accounting.entries.linesMissing', 'Fill in at least two lines.'))
    lines.forEach((line, index) => {
      const problem = entryLineProblem(line, isForeign(list.items.find((account) => account.id === line.accountId), list))
      const params = { number: index + 1 }
      if (problem === 'account') fail(t('accounting.entries.accountMissing', 'Choose an account in line {number}.', params))
      if (problem === 'amount') fail(t('accounting.entries.amountWrong', 'Enter one amount in line {number}, as debit or as credit.', params))
      if (problem === 'foreign') fail(t('accounting.entries.foreignMissing', 'Enter the amount in the currency of the account in line {number}.', params))
    })
    const totals = entryTotals(lines)
    if (!opening && !totals.balanced) fail(t('accounting.entries.unbalanced', 'Debit and credit need to be equal. They differ by {amount}.', { amount: formatMoney(totals.difference.replace('-', ''), list.currency, locale) }))
    const body = lines.map(({ accountId, debit, credit, foreign }) => ({ accountId, debit: debit || '0', credit: credit || '0', foreign: foreign || null }))
    if (opening && Number(totals.difference)) {
      const rest = totals.difference.replace('-', '')
      body.push({ accountId: opening.balanceId, debit: totals.difference.startsWith('-') ? rest : '0', credit: totals.difference.startsWith('-') ? '0' : rest, foreign: null })
    }

    const { result } = await apiCallOrThrow<{ id: string }>('/api/accounting/entries', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(opening
        ? { day: opening.day, description: t('accounting.entries.opening', 'Opening balances'), opening: true, lines: body }
        : { day: values.day, description: values.description, number: values.number || null, lines: body }),
    })
    await queryClient.invalidateQueries({ queryKey: [ACCOUNTING_KEY] })
    flash(t('accounting.entries.saved', 'Entry added.'), 'success')
    router.push(`${LIST}/${result?.id}`)
  }

  return (
    <CrudForm
      title={opening ? t('accounting.opening.title', 'Opening balances') : t('accounting.entries.add', 'Add entry')}
      titleHeadingLevel={1}
      backHref={opening ? '/backend/accounting' : LIST}
      cancelHref={opening ? '/backend/accounting' : LIST}
      fields={fields}
      groups={groups}
      initialValues={initialValues}
      submitLabel={t('accounting.entries.save', 'Add to the books')}
      onSubmit={save}
      disableOptimisticLock
    />
  )
}

const isForeign = (account: Account | undefined, list: AccountList): boolean => Boolean(account?.currency && account.currency !== list.currency)

type LinesProps = { lines: DraftEntryLine[]; onChange: (lines: DraftEntryLine[]) => void; list: AccountList; opening: Opening | null; error?: string }

const GRID = 'grid grid-cols-2 gap-2 sm:grid-cols-12 sm:items-start'
const heading = 'text-xs font-medium text-muted-foreground'

function EntryLines({ lines, onChange, list, opening, error }: LinesProps) {
  const t = useT()
  const locale = useLocale()
  const totals = entryTotals(lines)
  const set = (key: string, change: Partial<DraftEntryLine>) => onChange(lines.map((line) => (line.key === key ? { ...line, ...change } : line)))
  const labels = { debit: t('accounting.fields.debit', 'Debit'), credit: t('accounting.fields.credit', 'Credit') }
  const money = (amount: string) => formatMoney(amount, list.currency, locale)

  return (
    <div className="space-y-4">
      <p className="text-sm text-muted-foreground">{t('accounting.entries.sidesHint', 'What you own and what you spend goes up with a debit. What you owe and what you earn goes up with a credit.')}</p>
      <div className="space-y-3">
        <div className={`${GRID} hidden sm:grid`} aria-hidden="true">
          <span className={`${heading} sm:col-span-5`}>{t('accounting.fields.account', 'Account')}</span>
          <span className={`${heading} text-right sm:col-span-3`}>{labels.debit}</span>
          <span className={`${heading} text-right sm:col-span-3`}>{labels.credit}</span>
        </div>
        {lines.map((line, index) => {
          const account = list.items.find((entry) => entry.id === line.accountId)
          const name = t('accounting.entries.line', 'line {number}', { number: index + 1 })
          const amount = (side: 'debit' | 'credit') => (
            <label className="min-w-0 space-y-1 sm:col-span-3">
              <span className={`${heading} sm:sr-only`}>{`${labels[side]}, ${name}`}</span>
              <Input inputMode="decimal" className="text-right tabular-nums" value={line[side]} onChange={(event) => set(line.key, { [side]: typed(event.target.value), ...(event.target.value ? { [side === 'debit' ? 'credit' : 'debit']: '' } : {}) })} />
            </label>
          )
          return (
            <div key={line.key} className={GRID}>
              <div className="col-span-2 space-y-2 sm:col-span-5">
                <AccountSelect choices={list.items.filter((entry) => !opening || entry.id !== opening.balanceId)} value={line.accountId} onChange={(accountId) => set(line.key, { accountId, foreign: '' })} label={`${t('accounting.fields.account', 'Account')}, ${name}`} />
                {account && isForeign(account, list) ? (
                  <label className="block space-y-1">
                    <span className={heading}>{t('accounting.entries.foreignLabel', 'The same amount in {currency}', { currency: account.currency ?? '' })}</span>
                    <Input inputMode="decimal" value={line.foreign} onChange={(event) => set(line.key, { foreign: typed(event.target.value) })} />
                  </label>
                ) : null}
              </div>
              {amount('debit')}
              {amount('credit')}
              <div className="col-span-2 flex justify-end sm:col-span-1">
                <IconButton type="button" variant="ghost" aria-label={t('accounting.entries.removeLine', 'Remove {line}', { line: name })} disabled={lines.length <= 2} onClick={() => onChange(lines.filter((entry) => entry.key !== line.key))}><Trash2 className="size-4" aria-hidden="true" /></IconButton>
              </div>
            </div>
          )
        })}
      </div>
      <Button type="button" variant="outline" size="sm" onClick={() => onChange([...lines, newEntryLine()])}><Plus className="size-4" aria-hidden="true" />{t('accounting.entries.addLine', 'Add line')}</Button>
      <dl className="ml-auto w-full space-y-1 border-t pt-3 text-sm sm:w-72" aria-live="polite">
        <div className="flex justify-between gap-6"><dt className="text-muted-foreground">{labels.debit}</dt><dd className="tabular-nums">{money(totals.debit)}</dd></div>
        <div className="flex justify-between gap-6"><dt className="text-muted-foreground">{labels.credit}</dt><dd className="tabular-nums">{money(totals.credit)}</dd></div>
        {Number(totals.difference) ? <div className="flex justify-between gap-6 font-medium"><dt>{t('accounting.fields.difference', 'Difference')}</dt><dd className="tabular-nums">{money(totals.difference.replace('-', ''))}</dd></div> : null}
      </dl>
      {error ? <p role="alert" className="text-sm text-status-error-text">{error}</p> : null}
    </div>
  )
}
