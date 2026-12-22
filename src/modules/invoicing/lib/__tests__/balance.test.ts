import { describe, expect, it } from '@jest/globals'
import { shareReceived } from '../balance'

const invoice = (id: string, total: string, tied = '0') => ({ id, total, tied })
const share = (...args: Parameters<typeof shareReceived>) => Object.fromEntries(shareReceived(...args))

describe('shareReceived', () => {
  it('leaves the full amount due when nothing was paid', () => {
    expect(share([invoice('a', '114')], '0')).toEqual({ a: { paid: '0', due: '114' } })
  })

  it('never goes below zero when too much was paid', () => {
    expect(share([invoice('a', '114')], '200')).toEqual({ a: { paid: '114', due: '0' } })
  })

  it('fills the first invoice before the next one', () => {
    expect(share([invoice('a', '50'), invoice('b', '64')], '60')).toEqual({ a: { paid: '50', due: '0' }, b: { paid: '10', due: '54' } })
  })

  it('counts a tied payment on its own invoice first', () => {
    expect(share([invoice('a', '50'), invoice('b', '64', '20')], '80')).toEqual({ a: { paid: '50', due: '0' }, b: { paid: '30', due: '34' } })
  })

  it('moves the extra of a tied payment to the other invoices', () => {
    expect(share([invoice('a', '50'), invoice('b', '64', '100')], '100')).toEqual({ a: { paid: '36', due: '14' }, b: { paid: '64', due: '0' } })
  })

  it('lowers a tied payment when money was refunded', () => {
    expect(share([invoice('a', '64', '64')], '50')).toEqual({ a: { paid: '50', due: '14' } })
  })

  it('treats a refund larger than the payments as nothing received', () => {
    expect(share([invoice('a', '10')], '-5')).toEqual({ a: { paid: '0', due: '10' } })
  })

  it('keeps cents exact', () => {
    expect(share([invoice('a', '0.3')], '0.1')).toEqual({ a: { paid: '0.1', due: '0.2' } })
  })
})
