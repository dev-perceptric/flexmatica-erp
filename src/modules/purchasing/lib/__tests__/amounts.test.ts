import { describe, expect, it } from '@jest/globals'
import { landedCosts, lineAmount, totalsOf } from '../../../../lib/amounts'
import { averagesOf, type CostStep } from '../average'

const line = (quantity: string, unitCost: string, taxRate = '0') => ({ quantity, unitCost, taxRate })

describe('order amounts', () => {
  it('adds lines, tax and shipping', () => {
    expect(totalsOf([line('10', '4.50', '10'), line('3', '2')], '15', 'USD')).toEqual({ subtotal: '51', tax: '4.5', total: '70.5' })
  })

  it('rounds to what the currency can pay', () => {
    expect(lineAmount(line('3', '33.335'), 'USD')).toBe('100.01')
    expect(lineAmount(line('3', '33.4'), 'JPY')).toBe('100')
  })

  it('has no float errors', () => {
    expect(totalsOf([line('1', '0.1'), line('1', '0.2')], '0', 'USD').total).toBe('0.3')
  })
})

describe('what a product costs with shipping', () => {
  it('shares shipping by value', () => {
    // 100 and 300 of goods share 40 of shipping: 10 and 30.
    const costs = landedCosts([{ id: 'a', quantity: '10', unitCost: '10' }, { id: 'b', quantity: '10', unitCost: '30' }], '40', '1')
    expect([costs.get('a'), costs.get('b')]).toEqual(['11', '33'])
  })

  it('shares shipping by quantity when the goods are free', () => {
    const costs = landedCosts([{ id: 'a', quantity: '1', unitCost: '0' }, { id: 'b', quantity: '3', unitCost: '0' }], '8', '1')
    expect([costs.get('a'), costs.get('b')]).toEqual(['2', '2'])
  })

  it('uses the exchange rate of the order', () => {
    expect(landedCosts([{ id: 'a', quantity: '4', unitCost: '10' }], '0', '1.085').get('a')).toBe('10.85')
  })

  it('keeps six decimals', () => {
    expect(landedCosts([{ id: 'a', quantity: '3', unitCost: '0' }], '1', '1').get('a')).toBe('0.333333')
  })
})

describe('average cost', () => {
  const at = (minute: number) => new Date(Date.UTC(2026, 0, 1, 10, minute))
  const step = (id: string, minute: number, values: Partial<CostStep>): CostStep => ({
    id, kind: 'receipt', quantity: '0', unitCost: '0', stockBefore: '0', createdAt: at(minute), voidedAt: null, ...values,
  })

  it('weighs old stock against new', () => {
    const averages = averagesOf([
      step('first', 1, { quantity: '10', unitCost: '4' }),
      step('second', 2, { quantity: '30', unitCost: '8', stockBefore: '10' }),
    ])
    expect([averages.get('first'), averages.get('second')]).toEqual(['4', '7'])
  })

  it('takes the new cost when the shelf was empty or oversold', () => {
    const averages = averagesOf([
      step('first', 1, { quantity: '10', unitCost: '4' }),
      step('second', 2, { quantity: '5', unitCost: '9', stockBefore: '0' }),
      step('third', 3, { quantity: '5', unitCost: '6', stockBefore: '-2' }),
    ])
    expect([averages.get('second'), averages.get('third')]).toEqual(['9', '6'])
  })

  it('takes old stock of unknown cost to cost the same as the first receipt', () => {
    expect(averagesOf([step('first', 1, { quantity: '10', unitCost: '4', stockBefore: '90' })]).get('first')).toBe('4')
  })

  it('starts again from a cost someone typed in', () => {
    const averages = averagesOf([
      step('set', 1, { kind: 'set', unitCost: '3' }),
      step('receipt', 2, { quantity: '10', unitCost: '5', stockBefore: '10' }),
    ])
    expect(averages.get('receipt')).toBe('4')
  })

  it('leaves out a canceled receipt, also from the stock that later receipts saw', () => {
    const averages = averagesOf([
      step('first', 1, { quantity: '10', unitCost: '4' }),
      step('wrong', 2, { quantity: '90', unitCost: '40', stockBefore: '10', voidedAt: at(5) }),
      step('third', 3, { quantity: '10', unitCost: '6', stockBefore: '100' }),
      step('later', 6, { quantity: '20', unitCost: '8', stockBefore: '20' }),
    ])
    expect([averages.get('wrong'), averages.get('third'), averages.get('later')]).toEqual(['4', '5', '6.5'])
  })
})
