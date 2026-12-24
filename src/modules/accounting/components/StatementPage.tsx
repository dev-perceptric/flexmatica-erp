"use client"

import * as React from 'react'
import Link from 'next/link'
import { useRouter, useSearchParams } from 'next/navigation'
import { Download, Printer } from 'lucide-react'
import { useT } from '@open-mercato/shared/lib/i18n/context'
import { Page, PageBody, PageHeader } from '@open-mercato/ui/backend/Page'
import { Alert, AlertDescription } from '@open-mercato/ui/primitives/alert'
import { Button } from '@open-mercato/ui/primitives/button'
import { DatePicker } from '@open-mercato/ui/primitives/date-picker'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@open-mercato/ui/primitives/select'
import { PictureEmptyState } from '../../../components/pictures/PictureEmptyState'
import type { PictureName } from '../../../components/pictures/names'
import { fromDay, toDay } from '../../../lib/format'
import type { Statement } from '../types'
import { PeriodPicker } from './PeriodPicker'
import { rangeOf, type PeriodName } from './periods'
import { Started } from './Started'
import { StatementTable } from './StatementTable'
import { useBooks } from './useBooks'

type Props = {
  /** The last part of the address, both for the page and for the API. */
  name: string
  title: string
  description: string
  /** Most statements are about a period. A balance sheet is about one day. */
  first: PeriodName | 'today'
  choice: { key: string; label: string; options: Array<{ value: string; label: string }> } | null
  empty: { picture: PictureName; title: string; description: string }
}

export function StatementPage({ name, title, description, first, choice, empty }: Props) {
  const t = useT()
  const router = useRouter()
  const params = useSearchParams()
  const started = useBooks<{ yearStartMonth: number }>('year')
  const year = started.data

  // The choices live in the address, so going back or sharing a link shows the same numbers.
  const isDay = first === 'today'
  const usual = isDay ? { day: toDay(new Date()) } : rangeOf(first, year?.yearStartMonth)
  const dates: Record<string, string> = isDay
    ? { day: params?.get('day') ?? (usual as { day: string }).day }
    : params?.get('from') && params.get('to') ? { from: params.get('from') as string, to: params.get('to') as string } : usual as Record<string, string>
  const chosen = choice?.options.find((option) => option.value === params?.get(choice.key))?.value ?? choice?.options[0].value
  const choices = { ...dates, ...(choice && chosen ? { [choice.key]: chosen } : {}) }
  const query = new URLSearchParams(choices).toString()
  const choose = (change: Record<string, string>) => router.replace(`?${new URLSearchParams({ ...choices, ...change })}`, { scroll: false })
  const statement = useBooks<Statement>(year ? `${name}?${query}` : null)
  const hasRows = Boolean(statement.data?.rows.length)

  return (
    <Page>
      <PageHeader
        title={title}
        description={description}
        actions={hasRows ? (
          <div className="flex flex-wrap gap-2 print:hidden">
            <Button type="button" variant="outline" onClick={() => window.print()}><Printer className="size-4" aria-hidden="true" />{t('accounting.actions.print', 'Print')}</Button>
            <Button asChild variant="outline"><a href={`/api/accounting/${name}?${query}&format=csv`} download><Download className="size-4" aria-hidden="true" />{t('accounting.actions.download', 'Download CSV')}</a></Button>
          </div>
        ) : null}
      />
      <PageBody>
        <Started from={started}>
          {({ yearStartMonth }) => (
            <>
              <div className="flex flex-wrap items-center gap-3 print:hidden">
                {isDay ? (
                  <div className="w-full sm:w-52"><DatePicker aria-label={t('accounting.fields.day', 'Date')} value={fromDay(dates.day)} onChange={(day) => { if (day) choose({ day: toDay(day) }) }} footer="none" /></div>
                ) : <PeriodPicker value={{ from: dates.from, to: dates.to }} onChange={choose} yearStartMonth={yearStartMonth} />}
                {choice ? (
                  <div className="w-full sm:w-64">
                    <Select value={chosen} onValueChange={(value) => choose({ [choice.key]: value })}>
                      <SelectTrigger aria-label={choice.label}><SelectValue /></SelectTrigger>
                      <SelectContent>{choice.options.map((option) => <SelectItem key={option.value} value={option.value}>{option.label}</SelectItem>)}</SelectContent>
                    </Select>
                  </div>
                ) : null}
              </div>
              <Started from={statement}>
                {(data) => (
                  <div className={`space-y-4 ${statement.isFetching ? 'opacity-60' : ''}`} aria-busy={statement.isFetching}>
                    {data.rows.length ? <StatementTable statement={data} title={title} /> : <PictureEmptyState {...empty} />}
                    {data.notes.map(({ text, link }) => (
                      <Alert key={text} variant="info"><AlertDescription>{text} {link ? <Link href={link.href} className="font-medium underline">{link.label}</Link> : null}</AlertDescription></Alert>
                    ))}
                  </div>
                )}
              </Started>
            </>
          )}
        </Started>
      </PageBody>
    </Page>
  )
}
