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
      <PageHeader title={t('accounting.title', 'Accounting')} description={t('accounting.description', 'Your general ledger, updated automatically from sales, purchasing and inventory.')} />
      <PageBody>
        <Started from={overview}>
          {(data) => {
            if (data.started) return <Books overview={data} />
            if (!may('manage')) {
              return <PictureEmptyState picture="papers" title={t('accounting.off.title', 'Accounting is not active')} description={t('accounting.off.ask', 'A user with accounting permissions can activate it.')} />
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
    { label: t('accounting.figures.cash', 'Cash balance'), value: figures.cash, href: '/backend/accounting/bank' },
    { label: t('accounting.figures.owedToYou', 'Accounts receivable'), value: figures.owedToYou, href: `/backend/accounting/accounts/${accounts.receivable}` },
    { label: t('accounting.figures.youOwe', 'Accounts payable'), value: figures.youOwe, href: `/backend/accounting/accounts/${accounts.payable}` },
    { label: t('accounting.figures.profitThisMonth', 'Net income this month'), value: figures.profitThisMonth, href: '/backend/accounting/profit-and-loss' },
    { label: t('accounting.figures.profitThisYear', 'Net income year to date'), value: figures.profitThisYear, href: '/backend/accounting/profit-and-loss' },
  ] : []

  const tasks: Task[] = [
    ...(!hasOpening && may('post') ? [{ id: 'opening', text: t('accounting.tasks.opening', 'Enter your opening balances, such as cash, inventory and loans.'), href: '/backend/accounting/journal/create?opening=true', action: t('accounting.tasks.openingAction', 'Enter opening balances') }] : []),
    ...(unsorted.count && unsorted.accountId ? [{ id: 'unsorted', text: t('accounting.tasks.unsorted', 'Uncategorized bill lines: {count}', { count: count(unsorted.count) }), href: `/backend/accounting/accounts/${unsorted.accountId}`, action: t('accounting.tasks.unsortedAction', 'Assign accounts') }] : []),
    ...(bank.open ? [{ id: 'bank', text: t('accounting.tasks.bank', 'Unreconciled bank transactions: {count}', { count: count(bank.open) }), href: '/backend/accounting/bank', action: t('accounting.tasks.bankAction', 'Reconcile') }] : []),
  ]
  const checkNames = {
    receivable: t('accounting.checks.receivable', 'Accounts receivable vs. customer invoices'),
    payable: t('accounting.checks.payable', 'Accounts payable vs. supplier bills'),
    inventory: t('accounting.checks.inventory', 'Inventory vs. inventory valuation'),
  }

  return (
    <div className="space-y-6">
      {waiting ? <Alert variant="info"><AlertDescription>{t('accounting.waiting', 'Posting existing documents. Remaining: {count}. You can keep working while this finishes.', { count: count(waiting) })}</AlertDescription></Alert> : null}

      <dl className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
        {tiles.map(({ label, value, href }) => (
          <div key={label} className="relative space-y-1 rounded-lg border bg-card p-4 hover:bg-muted/50">
            <dt className="text-sm text-muted-foreground"><Link href={href} className="after:absolute after:inset-0">{label}</Link></dt>
            <dd className="text-xl font-semibold tabular-nums">{money(value)}</dd>
          </div>
        ))}
      </dl>

      {problems.total ? (
        <Section title={t('accounting.problems.title', 'Posting exceptions')}>
          <p className="text-sm text-muted-foreground">{t('accounting.problems.hint', 'These documents are not posted, or not with their latest changes. Resolve the cause, and they are posted automatically.')}</p>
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

      <Section title={t('accounting.checks.title', 'Subledger reconciliation')}>
        <ul className="divide-y">
          {checks.map((check) => (
            <li key={check.id} className="flex flex-wrap items-center justify-between gap-3 py-3 text-sm">
              <span className="flex min-w-0 items-center gap-2">
                {check.ok ? <CircleCheck className="size-4 shrink-0 text-status-success-icon" aria-hidden="true" /> : <CircleAlert className="size-4 shrink-0 text-status-warning-icon" aria-hidden="true" />}
                <Link href={check.href} className="underline-offset-4 hover:underline">{checkNames[check.id]}</Link>
              </span>
              <span className="tabular-nums text-muted-foreground">
                {check.ok ? t('accounting.checks.ok', '{amount}, reconciled', { amount: money(check.books) }) : t('accounting.checks.off', 'Ledger {books}, subledger {documents}', { books: money(check.books), documents: money(check.documents) })}
              </span>
            </li>
          ))}
        </ul>
        {checks.some((check) => !check.ok) ? (
          <p className="text-sm text-muted-foreground">{hasOpening ? t('accounting.checks.offHint', 'A difference often comes from a manual entry, or from an item under “Posting exceptions”.') : t('accounting.checks.offOpening', 'Opening balances are not posted yet, so some differences are expected.')}</p>
        ) : null}
      </Section>
    </div>
  )
}
