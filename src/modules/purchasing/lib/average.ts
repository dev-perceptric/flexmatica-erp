import { addDecimals, decimalToString, divideDecimals, multiplyDecimals, roundDecimal, subtractDecimals, sumDecimals } from '@open-mercato/shared/lib/decimal'
import { atLeastZero, COST_PLACES, isPositive } from '../../../lib/amounts'

export type CostStep = {
  id: string
  kind: 'receipt' | 'set'
  quantity: string
  unitCost: string
  /** In stock right before this step. */
  stockBefore: string
  createdAt: Date
  voidedAt: Date | null
}

function nextAverage(average: string | null, step: CostStep, stockBefore: string): string {
  // Stock that was there before anything was known about its cost is taken to cost the same.
  if (step.kind === 'set' || average === null || !isPositive(stockBefore)) return step.unitCost
  const value = addDecimals(multiplyDecimals(stockBefore, average), multiplyDecimals(step.quantity, step.unitCost))
  return decimalToString(roundDecimal(divideDecimals(value, addDecimals(stockBefore, step.quantity)), COST_PLACES))
}

/**
 * The average cost after each step, oldest first. A canceled receipt counts for nothing: it does not change the
 * average, and its goods are taken off the stock that later steps saw before the cancelation.
 */
export function averagesOf(steps: CostStep[]): Map<string, string> {
  const averages = new Map<string, string>()
  let average: string | null = null
  for (const step of steps) {
    if (!step.voidedAt) {
      const gone = sumDecimals(steps
        .filter((other) => other.voidedAt && other.createdAt < step.createdAt && other.voidedAt > step.createdAt)
        .map((other) => other.quantity))
      average = nextAverage(average, step, atLeastZero(decimalToString(subtractDecimals(step.stockBefore, gone))))
    }
    averages.set(step.id, average ?? step.unitCost)
  }
  return averages
}
