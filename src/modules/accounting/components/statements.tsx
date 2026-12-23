"use client"

import { useT, type TranslateFn } from '@open-mercato/shared/lib/i18n/context'
import { StatementPage } from './StatementPage'

const nothing = (t: TranslateFn) => ({
  picture: 'bars' as const,
  title: t('accounting.statements.empty', 'Nothing in the books for these dates'),
  description: t('accounting.statements.emptyHint', 'Invoices, bills and payments show up here by themselves. Try other dates.'),
})

export function ProfitAndLoss() {
  const t = useT()
  return (
    <StatementPage
      name="profit-and-loss"
      title={t('accounting.pl.title', 'Profit and loss')}
      description={t('accounting.pl.description', 'What you earned and what it cost, so you can see what is left.')}
      first="year"
      choice={{
        key: 'compare',
        label: t('accounting.fields.compare', 'Compare with'),
        options: [
          { value: 'none', label: t('accounting.compare.none', 'No comparison') },
          { value: 'before', label: t('accounting.compare.before', 'The period before') },
          { value: 'year', label: t('accounting.compare.year', 'A year earlier') },
          { value: 'months', label: t('accounting.compare.months', 'Month by month') },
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
      description={t('accounting.bs.description', 'What your company owns and owes on one day. Both sides are always equal.')}
      first="today"
      choice={{ key: 'compare', label: t('accounting.fields.compare', 'Compare with'), options: [{ value: 'false', label: t('accounting.compare.none', 'No comparison') }, { value: 'true', label: t('accounting.compare.year', 'A year earlier') }] }}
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
      description={t('accounting.tb.description', 'Every account with its balance before and after the period, and what moved in between. Your accountant will ask for this one.')}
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
      description={t('accounting.tax.description', 'The tax on your sales and purchases, ready for your tax return.')}
      first="lastQuarter"
      choice={{ key: 'by', label: t('accounting.tax.show', 'Show'), options: [{ value: 'rate', label: t('accounting.tax.byRate', 'Totals by tax rate') }, { value: 'document', label: t('accounting.tax.byDocument', 'Every invoice and bill') }] }}
      empty={nothing(t)}
    />
  )
}
