import { formatAddressLines, type AddressValue } from '@open-mercato/ui/backend/detail/addressFormat'
import type { StatusBadgeVariant } from '@open-mercato/ui/primitives/status-badge'
import type { InvoiceStatus } from '../types'

export { formatDay, formatMoney, formatQuantity, payableAmount } from '../../../lib/format'

export const STATUS_VARIANTS: Record<InvoiceStatus, StatusBadgeVariant> = {
  unpaid: 'info',
  partly_paid: 'warning',
  overdue: 'error',
  paid: 'success',
  credited: 'neutral',
  canceled: 'neutral',
}

const CITY_REGION_POSTCODE = new Set(['US', 'CA', 'AU'])

/** Open Mercato writes the postal code before the city, which is wrong for a few countries. */
export function addressLines(address: AddressValue): string[] {
  if (!CITY_REGION_POSTCODE.has(address.country?.trim().toUpperCase() ?? '')) return formatAddressLines(address, 'line_first')
  const place = [address.city, [address.region, address.postalCode].filter(Boolean).join(' ')].filter(Boolean).join(', ')
  return formatAddressLines({ ...address, city: null, postalCode: null, region: place }, 'line_first')
}
