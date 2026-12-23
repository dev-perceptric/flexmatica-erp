"use client"

import * as React from 'react'
import Link from 'next/link'
import { useLocale } from '@open-mercato/shared/lib/i18n/context'
import { formatDay, formatMoney } from '../../../lib/format'
import type { Statement, StatementColumn } from '../types'

const LOOKS = {
  heading: 'pt-6 pb-2 font-semibold',
  line: 'py-2',
  total: 'border-t py-2 font-medium',
  result: 'border-y bg-muted/50 py-3 font-semibold',
} as const

const nameOf = ({ label, from, to }: StatementColumn, locale: string): string => label || [from, to].filter(Boolean).map((day) => formatDay(day, locale)).join(' – ')

export function StatementTable({ statement: { columns, rows, currency }, title }: { statement: Statement; title: string }) {
  const locale = useLocale()
  const hasDays = rows.some((row) => row.day)
  return (
    <div className="overflow-x-auto rounded-lg border bg-card">
      <table className="w-full text-sm">
        <caption className="sr-only">{title}</caption>
        <thead>
          <tr className="border-b text-muted-foreground">
            <td className="px-4 py-3" />
            {hasDays ? <td className="px-4 py-3" /> : null}
            {columns.map((column) => <th key={nameOf(column, locale)} scope="col" className="whitespace-nowrap px-4 py-3 text-right font-medium">{nameOf(column, locale)}</th>)}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.id}>
              <th scope={row.look === 'heading' ? 'rowgroup' : 'row'} colSpan={row.look === 'heading' ? columns.length + (hasDays ? 2 : 1) : undefined} className={`px-4 text-left font-normal ${LOOKS[row.look]} ${row.look === 'line' ? 'sm:pl-8' : ''}`}>
                {row.href ? <Link href={row.href} className="underline-offset-4 hover:underline">{row.label}</Link> : row.label}
              </th>
              {row.look !== 'heading' && hasDays ? <td className={`whitespace-nowrap px-4 text-muted-foreground ${LOOKS[row.look]}`}>{row.day ? formatDay(row.day, locale) : ''}</td> : null}
              {row.look === 'heading' ? null : columns.map((column, index) => {
                const value = row.values[index]
                const isZero = Number(value ?? 0) === 0
                return (
                  <td key={nameOf(column, locale)} className={`whitespace-nowrap px-4 text-right tabular-nums ${LOOKS[row.look]} ${isZero && row.look === 'line' ? 'text-muted-foreground' : ''}`}>
                    {value === null || value === undefined ? '' : formatMoney(value, currency, locale)}
                  </td>
                )
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}
