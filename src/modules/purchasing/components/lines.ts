import { payableAmount } from '../../../lib/format'
import { totalsOf } from '../../../lib/amounts'

/** One row while it is being typed. The numbers are still text, and can be wrong. */
export type DraftLine = {
  key: string
  id?: string
  variantId?: string | null
  orderLineId?: string | null
  kind?: 'item' | 'shipping'
  name: string
  sku?: string | null
  /** A small note under the name, for example how many are in stock. */
  hint?: string | null
  quantity: string
  unitCost: string
  taxRate: string
}

let lastKey = 0
export const newLine = (line: Partial<Omit<DraftLine, 'key'>> = {}): DraftLine => {
  lastKey += 1
  return { key: `line-${lastKey}`, name: '', quantity: '1', unitCost: '', taxRate: '0', ...line }
}

/** The API sends numbers like "4.250000". People should see "4.25". */
export const tidy = (value: string | null | undefined): string => {
  if (!value) return '0'
  return value.includes('.') ? value.replace(/0+$/, '').replace(/\.$/, '') : value
}

/** Lets people type a comma where their language uses one. */
export const typed = (value: string): string => value.replace(',', '.').trim()

export const isNumber = (value: string | null | undefined, places = 6): boolean => new RegExp(`^\\d{1,10}(\\.\\d{1,${places}})?$`).test(value ?? '')

export type LineProblem = 'name' | 'quantity' | 'unitCost' | 'taxRate'
export function problemOf(line: DraftLine): LineProblem | null {
  if (!line.variantId && !line.name.trim()) return 'name'
  if (!isNumber(line.quantity, 4) || Number(line.quantity) <= 0) return 'quantity'
  if (!isNumber(line.unitCost)) return 'unitCost'
  if (!isNumber(line.taxRate, 4) || Number(line.taxRate) > 100) return 'taxRate'
  return null
}

/** Totals of the rows that are filled in correctly, so they follow along while someone types. */
export function draftTotals(lines: DraftLine[], shipping: string, currency: string) {
  const ready = lines.filter((line) => isNumber(line.quantity, 4) && isNumber(line.unitCost) && isNumber(line.taxRate, 4))
  return totalsOf(ready, isNumber(shipping, 4) ? shipping : '0', currency)
}

export const lineTotal = (line: DraftLine, currency: string): string =>
  isNumber(line.quantity, 4) && isNumber(line.unitCost) ? payableAmount(totalsOf([{ ...line, taxRate: '0' }], '0', currency).subtotal, currency) : '0'
