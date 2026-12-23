import { addDecimals, compareDecimals, decimalToString, isZeroDecimal, multiplyDecimals, roundDecimal, sumDecimals, toDecimal } from '@open-mercato/shared/lib/decimal'
import type { Role } from '../types'

/** Debit is positive and credit is negative. `amount` is in the company currency, `foreign` in the one of the document. */
export type DraftLine = { account: Role | { id: string }; amount: string; foreign?: string }

export type Money = {
  /** What one unit of the document currency is worth in the company currency. */
  rate: string
  /** False when the document is in the company currency. */
  foreign: boolean
  /** Decimals of the company currency. */
  places: number
}

const negate = (value: string): string => decimalToString(toDecimal(value).neg())
const minus = (left: string, right: string): string => decimalToString(addDecimals(left, negate(right)))
const sum = (values: string[]): string => decimalToString(sumDecimals(values))

/**
 * Turns amounts of a document into lines of an entry. Each amount is rounded by itself, so a cent can be left over,
 * and the lines must add up to nothing. After an exchange rate it goes to the exchange differences, and otherwise to
 * the part at `rest`.
 */
function convert(parts: Array<[Role | { id: string }, string]>, { rate, foreign, places }: Money, rest = 0): DraftLine[] {
  const lines = parts.flatMap(([account, value]): DraftLine[] => {
    const amount = decimalToString(roundDecimal(multiplyDecimals(value, rate), places))
    return isZeroDecimal(amount) ? [] : [foreign ? { account, amount, foreign: decimalToString(value) } : { account, amount }]
  })
  const left = sum(lines.map((line) => line.amount))
  if (isZeroDecimal(left)) return lines
  const own = foreign ? undefined : lines.find((line) => line.account === parts[rest]?.[0])
  if (!own) return [...lines, { account: 'exchangeDifferences', amount: negate(left) }]
  return lines.map((line) => (line === own ? { ...line, amount: minus(line.amount, left) } : line))
}

export function invoiceLines({ net, gross, shipping }: { net: string; gross: string; shipping: string }, money: Money): DraftLine[] {
  return convert([
    ['receivable', gross],
    ['sales', negate(minus(net, shipping))],
    ['shippingIncome', negate(shipping)],
    ['salesTax', negate(minus(gross, net))],
  ], money, 1)
}

export function creditNoteLines({ net, gross }: { net: string; gross: string }, money: Money): DraftLine[] {
  return convert([['salesCredits', net], ['salesTax', minus(gross, net)], ['receivable', negate(gross)]], money)
}

/** Money that moves on a bank account for a customer or a supplier. A positive amount comes in. */
export function paymentLines(amount: string, bankId: string, bankIsForeign: boolean, other: 'receivable' | 'payable', money: Money): DraftLine[] {
  const [bank, party] = convert([[{ id: bankId }, amount], [other, negate(amount)]], money)
  if (!bank || !party) return []
  // A bank account in the company currency gets the converted amount and nothing else.
  return [bankIsForeign ? bank : { account: bank.account, amount: bank.amount }, party]
}

export type BillPart = { amount: string; taxRate: string; account: Role | { id: string } }

export function billLines({ parts, tax, total }: { parts: BillPart[]; tax: string; total: string }, money: Money): DraftLine[] {
  const keyOf = (account: Role | { id: string }) => (typeof account === 'string' ? account : account.id)
  const byAccount = new Map<string, [Role | { id: string }, string]>()
  for (const { account, amount } of parts) {
    byAccount.set(keyOf(account), [account, sum([byAccount.get(keyOf(account))?.[1] ?? '0', amount])])
  }
  return convert([...byAccount.values(), ['purchaseTax', tax], ['payable', negate(total)]], money)
}

/** Goods that come in (positive) or go out, against the account that explains why. */
export function stockLines(value: string, other: Role, places: number): DraftLine[] {
  return convert([['inventory', value], [other, negate(value)]], { rate: '1', foreign: false, places })
}

export type StockMove = { variantId: string; quantity: string }

/** What the goods in a stock change are worth, and which of them have no known cost. */
export function valueOf(moves: StockMove[], costs: Record<string, string>): { value: string; missing: string[] } {
  const missing = [...new Set(moves.filter((move) => costs[move.variantId] === undefined && !isZeroDecimal(move.quantity)).map((move) => move.variantId))]
  return { value: sum(moves.map((move) => decimalToString(multiplyDecimals(move.quantity, costs[move.variantId] ?? '0')))), missing }
}

/** What is left on an account after everything is settled goes to another account. */
export function leftoverLines(from: Role, left: string, to: Role, currency?: string): DraftLine[] {
  if (isZeroDecimal(left)) return []
  return [{ account: from, amount: negate(left), ...(currency ? { foreign: '0' } : {}) }, { account: to, amount: left }]
}

export const isBalanced = (lines: DraftLine[]): boolean => isZeroDecimal(sum(lines.map((line) => line.amount)))
export const isDebit = (line: Pick<DraftLine, 'amount'>): boolean => compareDecimals(line.amount, '0') > 0
