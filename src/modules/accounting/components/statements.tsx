"use client"

import { useT, type TranslateFn } from '@open-mercato/shared/lib/i18n/context'
import { StatementPage } from './StatementPage'

const nothing = (t: TranslateFn) => ({
  picture: 'bars' as const,
  title: t('accounting.statements.empty', 'No postings in this period'),
  description: t('accounting.statements.emptyHint', 'Invoices, bills and payments are posted automatically. Try another date range.'),
})

export function ProfitAndLoss() {
  const t = useT()
  return (
    <StatementPage
      name="profit-and-loss"
      title={t('accounting.pl.title', 'Profit and loss')}
      description={t('accounting.pl.description', 'Your revenue, cost of goods sold, expenses and net income for a period.')}
      first="year"
      choice={{
        key: 'compare',
        label: t('accounting.fields.compare', 'Compare with'),
        options: [
          { value: 'none', label: t('accounting.compare.none', 'No comparison') },
          { value: 'before', label: t('accounting.compare.before', 'Previous period') },
          { value: 'year', label: t('accounting.compare.year', 'Prior year') },
          { value: 'months', label: t('accounting.compare.months', 'By month') },
        ],
      }}
      empty={nothing(t)}
    />
  )
}

export function BalanceSheet() {
  const t = useT()
  return (
    <StatementPage
      name="balance-sheet"
      title={t('accounting.bs.title', 'Balance sheet')}
      description={t('accounting.bs.description', 'Your assets, liabilities and equity on a given date.')}
      first="today"
      choice={{ key: 'compare', label: t('accounting.fields.compare', 'Compare with'), options: [{ value: 'false', label: t('accounting.compare.none', 'No comparison') }, { value: 'true', label: t('accounting.compare.year', 'Prior year') }] }}
      empty={nothing(t)}
    />
  )
}

export function TrialBalance() {
  const t = useT()
  return (
    <StatementPage
      name="trial-balance"
      title={t('accounting.tb.title', 'Trial balance')}
      description={t('accounting.tb.description', 'Opening balance, period activity and closing balance of every account.')}
      first="year"
      choice={null}
      empty={nothing(t)}
    />
  )
}

export function TaxReport() {
  const t = useT()
  return (
    <StatementPage
      name="tax"
      title={t('accounting.tax.title', 'Tax report')}
      description={t('accounting.tax.description', 'Output and input tax for your tax return.')}
      first="lastQuarter"
      choice={{ key: 'by', label: t('accounting.tax.show', 'Show'), options: [{ value: 'rate', label: t('accounting.tax.byRate', 'Summary by tax rate') }, { value: 'document', label: t('accounting.tax.byDocument', 'Detail by document') }] }}
      empty={nothing(t)}
    />
  )
}
