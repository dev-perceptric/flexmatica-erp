"use client"

import * as React from 'react'
import { useT } from '@open-mercato/shared/lib/i18n/context'
import { DateRangePicker } from '@open-mercato/ui/primitives/date-range-picker'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@open-mercato/ui/primitives/select'
import { fromDay, toDay } from '../../../lib/format'
import { rangeOf, type PeriodName, type Range } from './periods'

const NAMES: PeriodName[] = ['month', 'lastMonth', 'quarter', 'lastQuarter', 'year', 'lastYear']

/** Common periods in one click, and any other one with the calendar. */
export function PeriodPicker({ value, onChange, yearStartMonth }: { value: Range; onChange: (range: Range) => void; yearStartMonth?: number }) {
  const t = useT()
  const words: Record<PeriodName, string> = {
    month: t('accounting.periods.month', 'This month'),
    lastMonth: t('accounting.periods.lastMonth', 'Last month'),
    quarter: t('accounting.periods.quarter', 'This quarter'),
    lastQuarter: t('accounting.periods.lastQuarter', 'Last quarter'),
    year: t('accounting.periods.year', 'This financial year'),
    lastYear: t('accounting.periods.lastYear', 'Last financial year'),
  }
  const known = NAMES.find((name) => { const range = rangeOf(name, yearStartMonth); return range.from === value.from && range.to === value.to })
  return (
    <>
      <div className="w-full sm:w-52">
        <Select value={known ?? ''} onValueChange={(name) => onChange(rangeOf(name as PeriodName, yearStartMonth))}>
          <SelectTrigger aria-label={t('accounting.fields.period', 'Period')}><SelectValue placeholder={t('accounting.periods.own', 'Own period')} /></SelectTrigger>
          <SelectContent>{NAMES.map((name) => <SelectItem key={name} value={name}>{words[name]}</SelectItem>)}</SelectContent>
        </Select>
      </div>
      <div className="w-full sm:w-72">
        <DateRangePicker
          aria-label={t('accounting.fields.period', 'Period')}
          value={{ start: fromDay(value.from) as Date, end: fromDay(value.to) as Date }}
          onChange={(range) => { if (range) onChange({ from: toDay(range.start), to: toDay(range.end) }) }}
        />
      </div>
    </>
  )
}
