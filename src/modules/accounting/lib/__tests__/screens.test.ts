import { describe, expect, it } from '@jest/globals'
import { entryLineProblem, entryTotals, newEntryLine } from '../../components/entryLines'
import { rangeOf } from '../../components/periods'
import { nextNumber } from '../accounts'

describe('periods people pick', () => {
  const now = new Date(2026, 1, 15)
  it('follows the calendar', () => {
    expect(rangeOf('month', 1, now)).toEqual({ from: '2026-02-01', to: '2026-02-28' })
    expect(rangeOf('lastMonth', 1, new Date(2026, 0, 31))).toEqual({ from: '2025-12-01', to: '2025-12-31' })
    expect(rangeOf('lastQuarter', 1, now)).toEqual({ from: '2025-10-01', to: '2025-12-31' })
  })
  it('follows the financial year of the company', () => {
    expect(rangeOf('year', 4, now)).toEqual({ from: '2025-04-01', to: '2026-03-31' })
    expect(rangeOf('year', 2, now)).toEqual({ from: '2026-02-01', to: '2027-01-31' })
    expect(rangeOf('lastYear', 1, now)).toEqual({ from: '2025-01-01', to: '2025-12-31' })
  })
})

describe('entries while they are typed', () => {
  it('adds up without rounding errors', () => {
    const lines = [newEntryLine({ debit: '0.1' }), newEntryLine({ debit: '0.2' }), newEntryLine({ credit: '0.3' })]
    expect(entryTotals(lines).balanced).toBe(true)
    expect(entryTotals([newEntryLine()]).balanced).toBe(false)
  })
  it('names what is missing in a line', () => {
    expect(entryLineProblem(newEntryLine({ debit: '1' }), false)).toBe('account')
    expect(entryLineProblem(newEntryLine({ accountId: 'a' }), false)).toBe('amount')
    expect(entryLineProblem(newEntryLine({ accountId: 'a', debit: '1', credit: '1' }), false)).toBe('amount')
    expect(entryLineProblem(newEntryLine({ accountId: 'a', debit: '1' }), true)).toBe('foreign')
    expect(entryLineProblem(newEntryLine({ accountId: 'a', debit: '1', foreign: '2' }), true)).toBeNull()
  })
})

describe('the number of a new account', () => {
  it('takes the next free one of its kind', () => {
    expect(nextNumber('600', ['6000', '6010'], ['600', '690'])).toBe('6020')
    expect(nextNumber('100', [], ['100', '110'])).toBe('1000')
  })
})
