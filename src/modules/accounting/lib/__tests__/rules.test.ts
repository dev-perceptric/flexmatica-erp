import { describe, expect, it } from '@jest/globals'
import { billLines, creditNoteLines, invoiceLines, isBalanced, leftoverLines, paymentLines, stockLines, valueOf } from '../rules'

const usd = { rate: '1', foreign: false, places: 2 }
const eur = { rate: '1.0837', foreign: true, places: 2 }

describe('posting rules', () => {
  it('splits an invoice into sales, shipping and tax', () => {
    expect(invoiceLines({ net: '110', gross: '132', shipping: '10' }, usd)).toEqual([
      { account: 'receivable', amount: '132' },
      { account: 'sales', amount: '-100' },
      { account: 'shippingIncome', amount: '-10' },
      { account: 'salesTax', amount: '-22' },
    ])
  })

  it('leaves out what is zero, and has no entry for a free order', () => {
    expect(invoiceLines({ net: '50', gross: '50', shipping: '0' }, usd)).toHaveLength(2)
    expect(invoiceLines({ net: '0', gross: '0', shipping: '0' }, usd)).toEqual([])
  })

  it('puts a rounded cent with the sales in the company currency', () => {
    const lines = invoiceLines({ net: '10.005', gross: '12.006', shipping: '0' }, usd)
    expect(lines).toEqual([{ account: 'receivable', amount: '12.01' }, { account: 'sales', amount: '-10.01' }, { account: 'salesTax', amount: '-2' }])
    expect(isBalanced(lines)).toBe(true)
  })

  it('puts a rounded cent with the exchange differences after a conversion', () => {
    const lines = invoiceLines({ net: '33.33', gross: '40.33', shipping: '3.33' }, eur)
    expect(isBalanced(lines)).toBe(true)
    expect(lines[0]).toEqual({ account: 'receivable', amount: '43.71', foreign: '40.33' })
    for (const line of lines.filter((entry) => entry.foreign)) expect(Math.abs(Number(line.foreign) * 1.0837 - Number(line.amount))).toBeLessThanOrEqual(0.005001)
  })

  it('takes a credit note off what the customer owes', () => {
    expect(creditNoteLines({ net: '20', gross: '24' }, usd)).toEqual([
      { account: 'salesCredits', amount: '20' }, { account: 'salesTax', amount: '4' }, { account: 'receivable', amount: '-24' },
    ])
  })

  it('keeps the bank in the company currency unless the account has its own', () => {
    expect(paymentLines('100', 'b', false, 'receivable', eur)).toEqual([{ account: { id: 'b' }, amount: '108.37' }, { account: 'receivable', amount: '-108.37', foreign: '-100' }])
    expect(paymentLines('-100', 'b', true, 'payable', eur)).toEqual([{ account: { id: 'b' }, amount: '-108.37', foreign: '-100' }, { account: 'payable', amount: '108.37', foreign: '100' }])
  })

  it('adds bill lines on the same account together', () => {
    const lines = billLines({
      parts: [
        { amount: '100', taxRate: '20', account: 'goodsReceived' },
        { amount: '10', taxRate: '20', account: 'goodsReceived' },
        { amount: '30', taxRate: '0', account: { id: 'rent' } },
      ],
      tax: '22',
      total: '162',
    }, usd)
    expect(lines).toEqual([
      { account: 'goodsReceived', amount: '110' }, { account: { id: 'rent' }, amount: '30' },
      { account: 'purchaseTax', amount: '22' }, { account: 'payable', amount: '-162' },
    ])
  })

  it('values stock at its cost and names what has none', () => {
    const { value, missing } = valueOf([{ variantId: 'a', quantity: '-3' }, { variantId: 'b', quantity: '-1' }], { a: '2.333333' })
    expect(missing).toEqual(['b'])
    expect(stockLines(value, 'costOfGoods', 2)).toEqual([{ account: 'inventory', amount: '-7' }, { account: 'costOfGoods', amount: '7' }])
  })

  it('moves what is left over', () => {
    expect(leftoverLines('goodsReceived', '-1.2', 'purchaseDifferences')).toEqual([{ account: 'goodsReceived', amount: '1.2' }, { account: 'purchaseDifferences', amount: '-1.2' }])
    expect(leftoverLines('receivable', '0', 'exchangeDifferences', 'EUR')).toEqual([])
  })
})
