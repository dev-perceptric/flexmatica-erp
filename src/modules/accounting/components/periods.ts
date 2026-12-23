import { toDay } from '../../../lib/format'

export type Range = { from: string; to: string }
export type PeriodName = 'month' | 'lastMonth' | 'quarter' | 'lastQuarter' | 'year' | 'lastYear'

/** The periods people ask for most, on the calendar of the person who looks. */
export function rangeOf(name: PeriodName, yearStartMonth = 1, now = new Date()): Range {
  const between = (year: number, month: number, months: number): Range => ({ from: toDay(new Date(year, month, 1)), to: toDay(new Date(year, month + months, 0)) })
  const [year, month] = [now.getFullYear(), now.getMonth()]
  const quarter = month - (month % 3)
  const started = month + 1 >= yearStartMonth ? year : year - 1
  switch (name) {
    case 'month': return between(year, month, 1)
    case 'lastMonth': return between(year, month - 1, 1)
    case 'quarter': return between(year, quarter, 3)
    case 'lastQuarter': return between(year, quarter - 3, 3)
    case 'year': return between(started, yearStartMonth - 1, 12)
    case 'lastYear': return between(started - 1, yearStartMonth - 1, 12)
  }
}
