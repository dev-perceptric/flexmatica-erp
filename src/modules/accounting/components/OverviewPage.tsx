"use client"

import * as React from 'react'
import Link from 'next/link'
import { ArrowRight, CircleAlert, CircleCheck } from 'lucide-react'
import { useLocale, useT } from '@open-mercato/shared/lib/i18n/context'
import { Page, PageBody, PageHeader } from '@open-mercato/ui/backend/Page'
import { Alert, AlertDescription } from '@open-mercato/ui/primitives/alert'
import { Button } from '@open-mercato/ui/primitives/button'
import { PictureEmptyState } from '../../../components/pictures/PictureEmptyState'
import { Section } from '../../../components/records/Facts'
import { formatDay, formatMoney, formatQuantity } from '../../../lib/format'
import type { Overview } from '../types'
import { Started } from './Started'
import { StartForm } from './StartForm'
import { useBooks, useMay } from './useBooks'
import { kindName, problemFix, problemText } from './words'

export function OverviewPage() {
  const t = useT()
  const overview = useBooks<Overview>('overview')
  const may = useMay()
  return (
    <Page>
      <PageHeader title={t('accounting.title', 'Accounting')} description={t('accounting.description', 'Your books, kept up to date by what happens in your company.')} />
      <PageBody>
        <Started from={overview}>
          {(data) => {
            if (data.started) return <Books overview={data} />
            if (!may('manage')) {
              return <PictureEmptyState picture="papers" title={t('accounting.off.title', 'Accounting isn’t on yet')} description={t('accounting.off.ask', 'Someone who manages accounting in your company can turn it on.')} />
            }
            return <StartForm />
          }}
        </Started>
      </PageBody>
    </Page>
  )
}

type Task = { id: string; text: string; href: string; action: string }

function Books({ overview: { currency, settings, figures, waiting, problems, checks, bank, hasOpening, unsorted } }: { overview: Overview }) {
  const t = useT()
  const locale = useLocale()
  const may = useMay()
  const money = (amount: string) => formatMoney(amount, currency ?? 'USD', locale)
  const count = (value: number) => formatQuantity(String(value), locale)
  const { accounts } = settings ?? {}

  const tiles = figures && accounts ? [
    { label: t('accounting.figures.cash', 'Cash and bank'), value: figures.cash, href: '/backend/accounting/bank' },
    { label: t('accounting.figures.owedToYou', 'Customers owe you'), value: figures.owedToYou, href: `/backend/accounting/accounts/${accounts.receivable}` },
    { label: t('accounting.figures.youOwe', 'You owe suppliers'), value: figures.youOwe, href: `/backend/accounting/accounts/${accounts.payable}` },
    { label: t('accounting.figures.profitThisMonth', 'Profit this month'), value: figures.profitThisMonth, href: '/backend/accounting/profit-and-loss' },
    { label: t('accounting.figures.profitThisYear', 'Profit this financial year'), value: figures.profitThisYear, href: '/backend/accounting/profit-and-loss' },
  ] : []

  const tasks: Task[] = [
    ...(!hasOpening && may('post') ? [{ id: 'opening', text: t('accounting.tasks.opening', 'Add what you had when the books started, like money in the bank and stock.'), href: '/backend/accounting/journal/create?opening=true', action: t('accounting.tasks.openingAction', 'Add opening balances') }] : []),
    ...(unsorted.count && unsorted.accountId ? [{ id: 'unsorted', text: t('accounting.tasks.unsorted', 'Bill lines without an expense account: {count}', { count: count(unsorted.count) }), href: `/backend/accounting/accounts/${unsorted.accountId}`, action: t('accounting.tasks.unsortedAction', 'Sort them out') }] : []),
    ...(bank.open ? [{ id: 'bank', text: t('accounting.tasks.bank', 'Bank lines that wait for a match: {count}', { count: count(bank.open) }), href: '/backend/accounting/bank', action: t('accounting.tasks.bankAction', 'Match them') }] : []),
  ]
  const checkNames = {
    receivable: t('accounting.checks.receivable', 'What customers owe, compared with your invoices'),
    payable: t('accounting.checks.payable', 'What you owe, compared with your supplier bills'),
    inventory: t('accounting.checks.inventory', 'Stock, compared with your product costs'),
  }

  return (
    <div className="space-y-6">
      {waiting ? <Alert variant="info"><AlertDescription>{t('accounting.waiting', 'Still adding documents to the books. Left to do: {count}. You can keep working, and the numbers follow.', { count: count(waiting) })}</AlertDescription></Alert> : null}

      <dl className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
        {tiles.map(({ label, value, href }) => (
          <div key={label} className="relative space-y-1 rounded-lg border bg-card p-4 hover:bg-muted/50">
            <dt className="text-sm text-muted-foreground"><Link href={href} className="after:absolute after:inset-0">{label}</Link></dt>
            <dd className="text-xl font-semibold tabular-nums">{money(value)}</dd>
          </div>
        ))}
      </dl>

      {problems.total ? (
        <Section title={t('accounting.problems.title', 'Needs your help')}>
          <p className="text-sm text-muted-foreground">{t('accounting.problems.hint', 'These aren’t in the books yet, or not with their latest changes. Fix the reason, and they go in by themselves.')}</p>
          <ul className="divide-y">
            {problems.items.map((problem) => {
              const fix = problemFix(t, problem.code)
              const name = [kindName(t, problem.kind), problem.number].filter(Boolean).join(' ')
              return (
                <li key={problem.id} className="flex flex-wrap items-center justify-between gap-3 py-3 text-sm">
                  <div className="min-w-0 space-y-1">
                    <p className="font-medium">{problem.href ? <Link href={problem.href} className="underline-offset-4 hover:underline">{name}</Link> : name}{problem.day ? <span className="font-normal text-muted-foreground">{` · ${formatDay(problem.day, locale)}`}</span> : null}</p>
                    <p className="text-muted-foreground">{problemText(t, problem)}</p>
                  </div>
                  {fix ? <Button asChild variant="outline" size="sm"><Link href={fix.href}>{fix.label}</Link></Button> : null}
                </li>
              )
            })}
          </ul>
          {problems.total > problems.items.length ? <p className="text-sm text-muted-foreground">{t('accounting.problems.more', 'And {count} more.', { count: count(problems.total - problems.items.length) })}</p> : null}
        </Section>
      ) : null}

      {tasks.length ? (
        <Section title={t('accounting.tasks.title', 'To do')}>
          <ul className="divide-y">
            {tasks.map((task) => (
              <li key={task.id} className="flex flex-wrap items-center justify-between gap-3 py-3 text-sm">
                <p>{task.text}</p>
                <Button asChild variant="outline" size="sm"><Link href={task.href}>{task.action}<ArrowRight className="size-4" aria-hidden="true" /></Link></Button>
              </li>
            ))}
          </ul>
        </Section>
      ) : null}

      <Section title={t('accounting.checks.title', 'Do the books match your documents?')}>
        <ul className="divide-y">
          {checks.map((check) => (
            <li key={check.id} className="flex flex-wrap items-center justify-between gap-3 py-3 text-sm">
              <span className="flex min-w-0 items-center gap-2">
                {check.ok ? <CircleCheck className="size-4 shrink-0 text-status-success-icon" aria-hidden="true" /> : <CircleAlert className="size-4 shrink-0 text-status-warning-icon" aria-hidden="true" />}
                <Link href={check.href} className="underline-offset-4 hover:underline">{checkNames[check.id]}</Link>
              </span>
              <span className="tabular-nums text-muted-foreground">
                {check.ok ? t('accounting.checks.ok', '{amount}, all good', { amount: money(check.books) }) : t('accounting.checks.off', '{books} in the books, {documents} in your documents', { books: money(check.books), documents: money(check.documents) })}
              </span>
            </li>
          ))}
        </ul>
        {checks.some((check) => !check.ok) ? (
          <p className="text-sm text-muted-foreground">{hasOpening ? t('accounting.checks.offHint', 'A difference often comes from an entry added by hand, or from something under “Needs your help”.') : t('accounting.checks.offOpening', 'The opening balances are still missing, so some differences are normal.')}</p>
        ) : null}
      </Section>
    </div>
  )
}
