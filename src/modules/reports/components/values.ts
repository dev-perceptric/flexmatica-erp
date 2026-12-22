import { formatDay, formatMoney, formatQuantity, formatUnitCost } from '../../../lib/format'
import type { ValueKind } from '../types'

export const isNumeric = (kind: ValueKind): boolean => kind !== 'text' && kind !== 'day' && kind !== 'month'

const formatMonth = (month: string, locale: string): string =>
  new Intl.DateTimeFormat(locale, { month: 'short', year: 'numeric', timeZone: 'UTC' }).format(new Date(`${month}-01T00:00:00Z`))

export function formatValue(value: string | null | undefined, kind: ValueKind, currency: string, locale: string): string {
  if (value === null || value === undefined) return '—'
  switch (kind) {
    case 'money': return formatMoney(value, currency, locale)
    case 'unitCost': return formatUnitCost(value, currency, locale)
    case 'quantity': return formatQuantity(value, locale)
    case 'percent': return new Intl.NumberFormat(locale, { style: 'percent', maximumFractionDigits: 1 }).format(Number(value))
    case 'day': return formatDay(value, locale)
    case 'month': return formatMonth(value, locale)
    case 'text': return value
  }
}

/** Short amounts for the side of a chart, like $12K. */
export const formatShortMoney = (value: number, currency: string, locale: string): string =>
  new Intl.NumberFormat(locale, { style: 'currency', currency, notation: 'compact', maximumFractionDigits: 1 }).format(value)
