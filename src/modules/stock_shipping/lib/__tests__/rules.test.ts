import { describe, expect, it } from '@jest/globals'
import { hasLeftWarehouse, quantityByVariant, roundReference, stillOut, takeFrom, unshippedByLine, type BucketQuantity } from '../rules'

const bucket = (locationId: string, quantity: number): BucketQuantity => ({ warehouseId: 'w', locationId, lotId: null, serialNumber: null, quantity })
const line = (id: string, quantity: number, extra = {}) => ({ id, kind: 'product', product_variant_id: 'v', quantity, ...extra })

describe('stock_shipping rules', () => {
  it('counts goods as gone unless the shipment is pending, packed or canceled', () => {
    for (const status of ['pending', 'Packed', 'canceled', 'cancelled']) expect(hasLeftWarehouse(status)).toBe(false)
    for (const status of [null, undefined, 'shipped', 'in_transit', 'delivered', 'returned', 'my own status']) expect(hasLeftWarehouse(status)).toBe(true)
  })

  it('adds up lines of the same product and skips services', () => {
    const lines = [line('a', 5), line('b', 5), { id: 'c', kind: 'service', product_variant_id: 'v', quantity: 1 }]
    const items = [{ orderLineId: 'a', quantity: 2 }, { orderLineId: 'b', quantity: 3 }, { orderLineId: 'c', quantity: 1 }]
    expect([...quantityByVariant(lines, items)]).toEqual([['v', 5]])
  })

  it('turns sold units into stock units', () => {
    const box = line('a', 2, { normalized_quantity: '24' })
    expect(quantityByVariant([box], [{ orderLineId: 'a', quantity: 1 }]).get('v')).toBe(12)
    expect(unshippedByLine([box], [{ orderLineId: 'a', quantity: 1 }]).get('a')).toBe(12)
  })

  it('never leaves less than nothing to ship', () => {
    expect(unshippedByLine([line('a', 5)], [{ orderLineId: 'a', quantity: 9 }]).get('a')).toBe(0)
  })

  it('takes from buckets in order and merges repeats', () => {
    expect(takeFrom([bucket('1', 3), bucket('2', 4), bucket('1', 5)], 9)).toEqual([bucket('1', 5), bucket('2', 4)])
    expect(takeFrom([bucket('1', 3)], 9)).toEqual([bucket('1', 3)])
    expect(takeFrom([bucket('1', 0.1), bucket('1', 0.2)], 0.3)).toEqual([bucket('1', 0.3)])
  })

  it('works out what is still out from the history', () => {
    expect(stillOut([bucket('1', -12), bucket('1', 12), bucket('1', -4), bucket('2', -1), bucket('2', 1)])).toEqual([bucket('1', 4)])
  })

  it('gives each round its own steady reference', () => {
    expect(roundReference('s', 0)).toBe(roundReference('s', 0))
    expect(roundReference('s', 0)).not.toBe(roundReference('s', 1))
    expect(roundReference('s', 0)).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-5[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/)
  })
})
