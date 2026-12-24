"use client"

import * as React from 'react'
import Link from 'next/link'
import { useRouter, useSearchParams } from 'next/navigation'
import { useLocale, useT } from '@open-mercato/shared/lib/i18n/context'
import { FormHeader } from '@open-mercato/ui/backend/forms'
import { Button } from '@open-mercato/ui/primitives/button'
import { PictureEmptyState } from '../../../components/pictures/PictureEmptyState'
import { formatDay, formatMoney } from '../../../lib/format'
import type { AccountLedger } from '../types'
import { PeriodPicker } from './PeriodPicker'
import { rangeOf } from './periods'
import { Started } from './Started'
import { useBooks } from './useBooks'
import { aboutEntry } from './words'

const PAGE_SIZE = 100
const LIST = '/backend/accounting/accounts'

/** Everything that moved an account in a period, with the balance after each line. */
export default function AccountDetail({ id }: { id: string }) {
  const t = useT()
  const locale = useLocale()
  const router = useRouter()
  const params = useSearchParams()
  const started = useBooks<{ yearStartMonth: number }>('year')
  const usual = rangeOf('year', started.data?.yearStartMonth)
  const range = params?.get('from') && params.get('to') ? { from: params.get('from') as string, to: params.get('to') as string } : usual
  const page = Math.max(1, Number(params?.get('page')) || 1)
  const query = new URLSearchParams({ ...range, page: String(page), pageSize: String(PAGE_SIZE) }).toString()
  const ledger = useBooks<AccountLedger>(started.data ? `accounts/${encodeURIComponent(id)}/lines?${query}` : null)
  const go = (change: Record<string, string>) => router.replace(`?${new URLSearchParams({ ...range, ...change })}`, { scroll: false })

  return (
    <Started from={started}>
      {({ yearStartMonth }) => (
        <Started from={ledger}>
          {({ account, currency, opening, closing, items, total }) => {
            const money = (amount: string) => (Number(amount) ? formatMoney(amount, currency, locale) : '')
            const pages = Math.max(1, Math.ceil(total / PAGE_SIZE))
            const balance = (label: string, amount: string) => (
              <tr className="font-medium">
                <th scope="row" colSpan={4} className="px-4 py-3 text-left font-medium">{label}</th>
                <td className="whitespace-nowrap px-4 py-3 text-right tabular-nums">{formatMoney(amount, currency, locale)}</td>
              </tr>
            )
            return (
              <div className="space-y-6">
                <FormHeader mode="detail" backHref={LIST} backLabel={t('accounting.accounts.back', 'Back to chart of accounts')} entityTypeLabel={t('accounting.fields.account', 'Account')} title={`${account.number} ${account.name}`} />
                <div className="flex flex-wrap items-center gap-3"><PeriodPicker value={range} onChange={go} yearStartMonth={yearStartMonth} /></div>
                {total ? (
                  <div className={`overflow-x-auto rounded-lg border bg-card ${ledger.isFetching ? 'opacity-60' : ''}`} aria-busy={ledger.isFetching}>
                    <table className="w-full text-sm">
                      <caption className="sr-only">{`${account.number} ${account.name}`}</caption>
                      <thead>
                        <tr className="border-b text-left text-muted-foreground">
                          <th scope="col" className="px-4 py-3 font-medium">{t('accounting.fields.day', 'Date')}</th>
                          <th scope="col" className="px-4 py-3 font-medium">{t('accounting.fields.what', 'Description')}</th>
                          <th scope="col" className="px-4 py-3 text-right font-medium">{t('accounting.fields.debit', 'Debit')}</th>
                          <th scope="col" className="px-4 py-3 text-right font-medium">{t('accounting.fields.credit', 'Credit')}</th>
                          <th scope="col" className="px-4 py-3 text-right font-medium">{t('accounting.fields.balance', 'Balance')}</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y">
                        {page === 1 ? balance(t('accounting.accounts.before', 'Opening balance'), opening) : null}
                        {items.map((line) => (
                          <tr key={line.id}>
                            <td className="whitespace-nowrap px-4 py-3">{formatDay(line.day, locale)}</td>
                            <td className="px-4 py-3"><Link href={`/backend/accounting/journal/${line.entryId}`} className="underline-offset-4 hover:underline">{aboutEntry(t, line)}</Link></td>
                            <td className="whitespace-nowrap px-4 py-3 text-right tabular-nums">{money(line.debit)}</td>
                            <td className="whitespace-nowrap px-4 py-3 text-right tabular-nums">{money(line.credit)}</td>
                            <td className="whitespace-nowrap px-4 py-3 text-right tabular-nums">{formatMoney(line.balance, currency, locale)}</td>
                          </tr>
                        ))}
                        {page === pages ? balance(t('accounting.accounts.after', 'Closing balance'), closing) : null}
                      </tbody>
                    </table>
                  </div>
                ) : (
                  <PictureEmptyState picture="papers" title={t('accounting.accounts.nothing', 'No transactions in this period')} description={t('accounting.accounts.nothingHint', 'The balance is unchanged at {amount}. Try another date range.', { amount: formatMoney(opening, currency, locale) })} />
                )}
                {pages > 1 ? (
                  <div className="flex items-center justify-between gap-3 text-sm">
                    <Button type="button" variant="outline" size="sm" disabled={page <= 1} onClick={() => go({ page: String(page - 1) })}>{t('accounting.list.previous', 'Previous')}</Button>
                    <span className="text-muted-foreground">{t('accounting.list.page', 'Page {page} of {pages}', { page, pages })}</span>
                    <Button type="button" variant="outline" size="sm" disabled={page >= pages} onClick={() => go({ page: String(page + 1) })}>{t('accounting.list.next', 'Next')}</Button>
                  </div>
                ) : null}
              </div>
            )
          }}
        </Started>
      )}
    </Started>
  )
}
