import { decimalToString, isZeroDecimal, negateDecimal, sumDecimals } from '@open-mercato/shared/lib/decimal'

/** One row of an entry while it is being typed. Only one of the two amounts is filled in. */
export type DraftEntryLine = { key: string; accountId: string | null; debit: string; credit: string; foreign: string }

let lastKey = 0
export const newEntryLine = (line: Partial<Omit<DraftEntryLine, 'key'>> = {}): DraftEntryLine => {
  lastKey += 1
  return { key: `entry-line-${lastKey}`, accountId: null, debit: '', credit: '', foreign: '', ...line }
}

export const isAmount = (value: string): boolean => /^\d{1,12}(\.\d{1,4})?$/.test(value)
export const isEmptyLine = ({ accountId, debit, credit }: DraftEntryLine): boolean => !accountId && !debit && !credit

/** Totals of the amounts that are typed correctly, and how much one side is still short. */
export function entryTotals(lines: DraftEntryLine[]): { debit: string; credit: string; difference: string; balanced: boolean } {
  const total = (side: 'debit' | 'credit') => sumDecimals(lines.map((line) => line[side]).filter(isAmount))
  const [debit, credit] = [total('debit'), total('credit')]
  const difference = sumDecimals([debit, negateDecimal(credit)])
  return { debit: decimalToString(debit), credit: decimalToString(credit), difference: decimalToString(difference), balanced: isZeroDecimal(difference) && !isZeroDecimal(debit) }
}

export type EntryLineProblem = 'account' | 'amount' | 'foreign'
export function entryLineProblem(line: DraftEntryLine, needsForeign: boolean): EntryLineProblem | null {
  if (!line.accountId) return 'account'
  const filled = [line.debit, line.credit].filter(Boolean)
  if (filled.length !== 1 || !isAmount(filled[0]) || Number(filled[0]) === 0) return 'amount'
  if (needsForeign && (!isAmount(line.foreign) || Number(line.foreign) === 0)) return 'foreign'
  return null
}
