import {
  addDecimals,
  compareDecimals,
  decimalToString,
  divideDecimals,
  multiplyDecimals,
  resolveIsoCurrencyDecimalPlaces,
  roundDecimal,
  subtractDecimals,
  sumDecimals,
} from '@open-mercato/shared/lib/decimal'

export type AmountLine = { quantity: string; unitCost: string; taxRate: string }

/** Unit costs keep more decimals than money does, because a cent on one unit adds up over a pallet. */
export const COST_PLACES = 6

export const placesOf = (currency: string): number => resolveIsoCurrencyDecimalPlaces(currency) ?? 2

export const isAbove = (left: string, right: string): boolean => compareDecimals(left, right) > 0
export const differs = (left: string, right: string): boolean => compareDecimals(left, right) !== 0
export const isPositive = (value: string): boolean => compareDecimals(value, '0') > 0
export const minus = (left: string, right: string): string => decimalToString(subtractDecimals(left, right))
export const plus = (left: string, right: string): string => decimalToString(addDecimals(left, right))
export const atLeastZero = (value: string): string => (isPositive(value) ? value : '0')

export const lineAmount = (line: Pick<AmountLine, 'quantity' | 'unitCost'>, currency: string): string =>
  decimalToString(roundDecimal(multiplyDecimals(line.quantity, line.unitCost), placesOf(currency)))

export function totalsOf(lines: AmountLine[], shipping: string, currency: string): { subtotal: string; tax: string; total: string } {
  const places = placesOf(currency)
  const subtotal = sumDecimals(lines.map((line) => lineAmount(line, currency)))
  const tax = roundDecimal(
    sumDecimals(lines.map((line) => divideDecimals(multiplyDecimals(lineAmount(line, currency), line.taxRate), 100))),
    places,
  )
  return {
    subtotal: decimalToString(subtotal),
    tax: decimalToString(tax),
    total: decimalToString(addDecimals(addDecimals(subtotal, tax), shipping)),
  }
}

/**
 * What one unit of each product really costs, in the company's own currency. Shipping is shared between the products
 * by what they cost, or by quantity when they were free. Tax is left out, because it is usually claimed back.
 */
export function landedCosts(
  products: Array<{ id: string; quantity: string; unitCost: string }>,
  shipping: string,
  exchangeRate: string,
): Map<string, string> {
  const values = products.map((line) => multiplyDecimals(line.quantity, line.unitCost))
  const total = sumDecimals(values)
  const units = sumDecimals(products.map((line) => line.quantity))
  return new Map(products.map((line, index) => {
    const part = total.gt(0) ? divideDecimals(values[index], total) : units.gt(0) ? divideDecimals(line.quantity, units) : 0
    const share = multiplyDecimals(shipping, part)
    const perUnit = isPositive(line.quantity) ? divideDecimals(addDecimals(values[index], share), line.quantity) : line.unitCost
    return [line.id, decimalToString(roundDecimal(multiplyDecimals(perUnit, exchangeRate), COST_PLACES))]
  }))
}

/** The cost of one unit when the same product came in at different costs. */
export function weightedCost(parts: Array<{ quantity: string; unitCost: string }>): string {
  if (parts.length === 1) return parts[0].unitCost
  const value = sumDecimals(parts.map((part) => multiplyDecimals(part.quantity, part.unitCost)))
  return decimalToString(roundDecimal(divideDecimals(value, sumDecimals(parts.map((part) => part.quantity))), COST_PLACES))
}
