/** Dates without a time must not shift with the reader's time zone. */
export function formatDay(day: string | null | undefined, locale?: string): string {
  if (!day) return '—'
  return new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeZone: 'UTC' }).format(new Date(`${day}T00:00:00Z`))
}

export const formatQuantity = (quantity: string, locale?: string): string =>
  new Intl.NumberFormat(locale, { maximumFractionDigits: 4 }).format(Number(quantity))

export function formatMoney(amount: string, currency: string, locale?: string): string {
  try {
    return new Intl.NumberFormat(locale, { style: 'currency', currency }).format(Number(amount))
  } catch {
    return `${amount} ${currency}`
  }
}

/** The price of one piece. It can have more decimals than money, for example $0.0125 for a screw. */
export function formatUnitCost(amount: string, currency: string, locale?: string): string {
  try {
    const { minimumFractionDigits } = new Intl.NumberFormat(locale, { style: 'currency', currency }).resolvedOptions()
    return new Intl.NumberFormat(locale, { style: 'currency', currency, minimumFractionDigits, maximumFractionDigits: 6 }).format(Number(amount))
  } catch {
    return `${amount} ${currency}`
  }
}

/** The amount as someone would pay it, so in whole cents for dollars and whole yen for yen. */
export function payableAmount(amount: string, currency: string): string {
  const { maximumFractionDigits } = new Intl.NumberFormat('en-US', { style: 'currency', currency }).resolvedOptions()
  return new Intl.NumberFormat('en-US', { useGrouping: false, maximumFractionDigits }).format(Number(amount))
}

/** What a date picker holds, as the plain day the API wants. */
export function toDay(date: Date): string {
  const pad = (value: number) => String(value).padStart(2, '0')
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
}
export const fromDay = (day: string | null | undefined): Date | null => (day ? new Date(`${day}T00:00:00`) : null)
