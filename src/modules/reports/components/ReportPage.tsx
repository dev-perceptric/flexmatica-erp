"use client"

import * as React from 'react'
import Link from 'next/link'
import { useRouter, useSearchParams } from 'next/navigation'
import { Download } from 'lucide-react'
import { keepPreviousData, useQuery } from '@tanstack/react-query'
import type { LegacyColumnDef as ColumnDef } from '@tanstack/react-table/legacy'
import { useLocale, useT } from '@open-mercato/shared/lib/i18n/context'
import { useOrganizationScopeVersion } from '@open-mercato/shared/lib/frontend/useOrganizationScope'
import { BarChart } from '@open-mercato/ui/backend/charts/BarChart'
import { DataTable } from '@open-mercato/ui/backend/DataTable'
import { ErrorMessage, LoadingMessage } from '@open-mercato/ui/backend/detail'
import { Page, PageBody, PageHeader } from '@open-mercato/ui/backend/Page'
import { readApiResultOrThrow } from '@open-mercato/ui/backend/utils/apiCall'
import { Alert, AlertDescription } from '@open-mercato/ui/primitives/alert'
import { Button } from '@open-mercato/ui/primitives/button'
import { DateRangePicker } from '@open-mercato/ui/primitives/date-range-picker'
import { SegmentedControl, SegmentedControlItem } from '@open-mercato/ui/primitives/segmented-control'
import { PictureEmptyState } from '../../../components/pictures/PictureEmptyState'
import type { PictureName } from '../../../components/pictures/names'
import { fromDay, toDay } from '../../../lib/format'
import type { Report, ReportRow } from '../types'
import { formatShortMoney, formatValue, isNumeric } from './values'

type ReportPageProps = {
  /** The last part of the address of the report, both for the page and for the API. */
  report: string
  title: string
  description: string
  /** Ways to look at the numbers. The first one is used until someone picks another. */
  groups?: Array<{ value: string; label: string }>
  /** Set it for reports about a period. The amount is drawn as a chart when the rows are days or months. */
  chart?: { value: string; label: string }
  empty: { picture: PictureName; title: string; description: string }
}

function lastTwelveMonths(): { from: string; to: string } {
  const now = new Date()
  return { from: toDay(new Date(now.getFullYear(), now.getMonth() - 11, 1)), to: toDay(now) }
}

/** The page every report uses: choices on top, the main numbers, a chart for periods, and a table that can be downloaded. */
export function ReportPage({ report, title, description, groups = [], chart, empty }: ReportPageProps) {
  const t = useT()
  const locale = useLocale()
  const router = useRouter()
  const params = useSearchParams()
  const scopeVersion = useOrganizationScopeVersion()

  // The choices live in the address, so going back or sharing a link shows the same report.
  const chosen = groups.find((group) => group.value === params?.get('by'))?.value ?? groups[0]?.value
  const period = chart ? { ...lastTwelveMonths(), ...(params?.get('from') && params.get('to') ? { from: params.get('from') as string, to: params.get('to') as string } : {}) } : null
  const choices = { ...(chosen ? { by: chosen } : {}), ...period }
  const query = new URLSearchParams({ ...choices, ...(period ? { tz: Intl.DateTimeFormat().resolvedOptions().timeZone } : {}) }).toString()
  const choose = (change: Record<string, string>) => router.replace(`?${new URLSearchParams({ ...choices, ...change })}`, { scroll: false })

  const loadError = t('reports.errors.load', 'We could not load this report.')
  const { data, error, isFetching, refetch } = useQuery({
    queryKey: ['reports', report, query, scopeVersion],
    queryFn: () => readApiResultOrThrow<Report>(`/api/reports/${report}?${query}`, undefined, { errorMessage: loadError }),
    placeholderData: keepPreviousData,
  })

  const columns = React.useMemo(() => (data?.columns ?? []).map(({ key, label, kind }, index): ColumnDef<ReportRow> => ({
    id: key,
    header: label,
    accessorFn: ({ values }) => (isNumeric(kind) ? (values[key] === null || values[key] === undefined ? undefined : Number(values[key])) : values[key] ?? undefined),
    sortUndefined: 'last',
    meta: { priority: index < 2 ? 1 : 3, truncate: false },
    cell: ({ row: { original } }) => {
      const value = original.values[key]
      // Zeros step back, so the amounts that matter stand out.
      const look = isNumeric(kind) ? (Number(value ?? 0) === 0 ? 'tabular-nums text-muted-foreground' : 'tabular-nums') : index === 0 ? 'font-medium' : undefined
      return <span className={look}>{formatValue(value, kind, data?.currency ?? 'USD', locale)}</span>
    },
  })), [data, locale])

  const isPeriod = data?.columns[0]?.kind === 'month' || data?.columns[0]?.kind === 'day'
  const bars = chart && data && isPeriod ? data.rows.map(({ values }) => ({ date: formatValue(values.name, data.columns[0].kind, data.currency, locale), amount: Number(values[chart.value] ?? 0) })) : null
  // A period without any sales has rows with zeros. One message says it better.
  const hasNumbers = data?.rows.some(({ values }) => (isPeriod ? Number(values.orders ?? values.net) !== 0 : true)) ?? false

  return (
    <Page>
      <PageHeader
        title={title}
        description={description}
        actions={hasNumbers ? (
          <Button asChild variant="outline">
            <a href={`/api/reports/${report}?${query}&format=csv`} download>
              <Download className="size-4" aria-hidden="true" />
              {t('reports.actions.download', 'Download CSV')}
            </a>
          </Button>
        ) : null}
      />
      <PageBody>
        {groups.length || period ? (
          <div className="flex flex-wrap items-center gap-3">
            {period ? (
              <div className="w-full sm:w-72">
                <DateRangePicker
                  aria-label={t('reports.fields.period', 'Period')}
                  value={{ start: fromDay(period.from) as Date, end: fromDay(period.to) as Date }}
                  onChange={(range) => choose(range ? { from: toDay(range.start), to: toDay(range.end) } : lastTwelveMonths())}
                />
              </div>
            ) : null}
            {groups.length ? (
              <div className="max-w-full overflow-x-auto">
                <SegmentedControl value={chosen} onValueChange={(by) => choose({ by })} aria-label={t('reports.fields.groupBy', 'Show by')}>
                  {groups.map(({ value, label }) => <SegmentedControlItem key={value} value={value}>{label}</SegmentedControlItem>)}
                </SegmentedControl>
              </div>
            ) : null}
          </div>
        ) : null}

        {!data && error ? (
          <ErrorMessage label={error.message || loadError} action={<Button type="button" variant="outline" size="sm" onClick={() => { void refetch() }}>{t('app.actions.retry', 'Try again')}</Button>} />
        ) : !data ? (
          <LoadingMessage label={t('reports.loading', 'Working out the numbers…')} />
        ) : (
          <div className={`space-y-4 ${isFetching ? 'opacity-60' : ''}`} aria-busy={isFetching}>
            {data.notes.map(({ text, link }) => (
              <Alert key={text} variant="info">
                <AlertDescription>{text} {link ? <Link href={link.href} className="font-medium underline">{link.label}</Link> : null}</AlertDescription>
              </Alert>
            ))}
            {hasNumbers ? (
              <>
                <dl className="grid grid-cols-2 gap-px overflow-hidden rounded-lg border bg-border lg:flex">
                  {data.figures.map(({ key, label, kind, value }) => (
                    <div key={key} className="min-w-0 flex-1 space-y-1 bg-card p-4 last:odd:col-span-2">
                      <dt className="text-sm text-muted-foreground">{label}</dt>
                      <dd className="break-words text-base font-semibold sm:text-xl">{formatValue(value, kind, data.currency, locale)}</dd>
                    </div>
                  ))}
                </dl>
                {bars && bars.length > 1 && chart ? (
                  <section className="rounded-lg border bg-card p-4">
                    <h2 className="mb-3 text-sm font-medium">{chart.label}</h2>
                    <BarChart bare data={bars} index="date" categories={['amount']} categoryLabels={{ amount: chart.label }} colors={['blue']} valueFormatter={(value) => formatShortMoney(value, data.currency, locale)} animate={false} />
                  </section>
                ) : null}
                <DataTable<ReportRow>
                  columns={columns}
                  data={data.rows}
                  sortable
                  onRowClick={data.rows.some((row) => row.href) ? (row) => { if (row.href) router.push(row.href) } : undefined}
                />
                {data.total > data.rows.length ? (
                  <p className="text-sm text-muted-foreground">
                    {t('reports.more', 'This page shows the first {shown} of {total} rows. The CSV file has all of them.', { shown: data.rows.length, total: data.total })}
                  </p>
                ) : null}
              </>
            ) : <PictureEmptyState {...empty} />}
          </div>
        )}
      </PageBody>
    </Page>
  )
}
