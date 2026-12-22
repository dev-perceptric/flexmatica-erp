import { describe, expect, it } from '@jest/globals'
import { creditLines, type ReturnedItem } from '../credits'

const item = (gross: string, net = gross, quantity = '1'): ReturnedItem => ({
  returnId: 'r1', name: 'Coffee', sku: 'C-1', unit: null, quantity, unitNet: net, unitGross: gross, taxRate: '0', net, gross,
})
const totals = (lines: ReturnType<typeof creditLines>) => ({
  net: lines.reduce((sum, line) => sum + Number(line.totalNetAmount), 0),
  gross: lines.reduce((sum, line) => sum + Number(line.totalGrossAmount), 0),
})

describe('creditLines', () => {
  it('lists returned items when they explain the whole amount', () => {
    const lines = creditLines([item('20'), item('10')], { net: '30', gross: '30' })
    expect(lines).toHaveLength(2)
    expect(totals(lines)).toEqual({ net: 30, gross: 30 })
  })

  it('adds one line for the part returns do not explain', () => {
    const lines = creditLines([item('20')], { net: '25', gross: '25' })
    expect(lines).toHaveLength(2)
    expect(lines[1]).toMatchObject({ name: undefined, totalGrossAmount: '5' })
    expect(totals(lines)).toEqual({ net: 25, gross: 25 })
  })

  it('uses a single line when returns come to more than the amount', () => {
    const lines = creditLines([item('50')], { net: '30', gross: '30' })
    expect(lines).toHaveLength(1)
    expect(lines[0]).toMatchObject({ name: undefined, totalGrossAmount: '30' })
  })

  it('keeps tax apart from the net amount', () => {
    const lines = creditLines([], { net: '100', gross: '120' })
    expect(lines[0]).toMatchObject({ totalNetAmount: '100', totalGrossAmount: '120', taxAmount: '20', taxRate: '20' })
  })

  it('ignores a leftover smaller than half a cent', () => {
    expect(creditLines([item('19.998')], { net: '20', gross: '20' })).toHaveLength(1)
  })
})
