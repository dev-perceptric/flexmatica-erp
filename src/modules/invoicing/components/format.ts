import { formatAddressLines, type AddressValue } from '@open-mercato/ui/backend/detail/addressFormat'
import type { StatusBadgeVariant } from '@open-mercato/ui/primitives/status-badge'
import type { InvoiceStatus } from '../types'

export const STATUS_VARIANTS: Record<InvoiceStatus, StatusBadgeVariant> = {
  unpaid: 'info',
  partly_paid: 'warning',
  overdue: 'error',
  paid: 'success',
  credited: 'neutral',
  canceled: 'neutral',
}

export function formatMoney(amount: string, currency: string, locale?: string): string {
  try {
    return new Intl.NumberFormat(locale, { style: 'currency', currency }).format(Number(amount))
  } catch {
    return `${amount} ${currency}`
  }
}

/** Invoice dates have no time, so they must not shift with the reader's time zone. */
export function formatDay(day: string | null, locale?: string): string {
  if (!day) return '—'
  return new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeZone: 'UTC' }).format(new Date(`${day}T00:00:00Z`))
}

export const formatQuantity = (quantity: string, locale?: string): string =>
  new Intl.NumberFormat(locale, { maximumFractionDigits: 4 }).format(Number(quantity))

/** The amount as someone would pay it, so in whole cents for dollars and whole yen for yen. */
export function payableAmount(amount: string, currency: string): string {
  const { maximumFractionDigits } = new Intl.NumberFormat('en-US', { style: 'currency', currency }).resolvedOptions()
  return new Intl.NumberFormat('en-US', { useGrouping: false, maximumFractionDigits }).format(Number(amount))
}

const CITY_REGION_POSTCODE = new Set(['US', 'CA', 'AU'])

/** Open Mercato writes the postal code before the city, which is wrong for a few countries. */
export function addressLines(address: AddressValue): string[] {
  if (!CITY_REGION_POSTCODE.has(address.country?.trim().toUpperCase() ?? '')) return formatAddressLines(address, 'line_first')
  const place = [address.city, [address.region, address.postalCode].filter(Boolean).join(' ')].filter(Boolean).join(', ')
  return formatAddressLines({ ...address, city: null, postalCode: null, region: place }, 'line_first')
}
