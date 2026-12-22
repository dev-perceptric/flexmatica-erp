import { createHash } from 'node:crypto'

const EPSILON = 0.000001

/** Goods in these shipments are still in the warehouse, so they still count as stock. */
const NOT_LEFT_YET = new Set(['pending', 'packed', 'canceled', 'cancelled'])

export function hasLeftWarehouse(status: string | null | undefined): boolean {
  return !NOT_LEFT_YET.has((status ?? '').trim().toLowerCase())
}

export function isCancelled(status: string | null | undefined): boolean {
  return ['canceled', 'cancelled'].includes((status ?? '').trim().toLowerCase())
}

export function toNumber(value: unknown): number {
  const parsed = typeof value === 'number' ? value : Number(value ?? 0)
  return Number.isFinite(parsed) ? parsed : 0
}

/** Stock is stored with four decimals. */
export function round(value: number): number {
  return Math.round(value * 10_000) / 10_000
}

export function isMore(left: number, right: number): boolean {
  return left - right > EPSILON
}

export type OrderLine = {
  id: string
  kind?: string | null
  product_variant_id?: string | null
  quantity?: string | number | null
  normalized_quantity?: string | number | null
}

export type ShippedItem = { orderLineId: string; quantity: number }

/** Stock units in one sold unit, for example 12 for a box of 12. */
export function unitsPerSold(line: OrderLine): number {
  const sold = toNumber(line.quantity)
  const units = toNumber(line.normalized_quantity)
  return sold > 0 && units > 0 ? units / sold : 1
}

function add(totals: Map<string, number>, key: string, quantity: number) {
  totals.set(key, round((totals.get(key) ?? 0) + quantity))
}

export function stockLines(lines: OrderLine[]): OrderLine[] {
  return lines.filter((line) => line.kind === 'product' && line.product_variant_id)
}

/** What these items take out of stock, per product variant. */
export function quantityByVariant(lines: OrderLine[], items: ShippedItem[]): Map<string, number> {
  const byId = new Map(stockLines(lines).map((line) => [line.id, line]))
  const totals = new Map<string, number>()
  for (const item of items) {
    const line = byId.get(item.orderLineId)
    if (line?.product_variant_id) add(totals, line.product_variant_id, item.quantity * unitsPerSold(line))
  }
  return totals
}

/** What each order line still has to send, in stock units. */
export function unshippedByLine(lines: OrderLine[], shipped: ShippedItem[]): Map<string, number> {
  const sent = new Map<string, number>()
  for (const item of shipped) add(sent, item.orderLineId, item.quantity)
  return new Map(
    lines.map((line) => [
      line.id,
      round(Math.max(0, toNumber(line.quantity) - (sent.get(line.id) ?? 0)) * unitsPerSold(line)),
    ]),
  )
}

export type Bucket = {
  warehouseId: string
  locationId: string
  lotId: string | null
  serialNumber: string | null
}

export type BucketQuantity = Bucket & { quantity: number }

const bucketKey = (bucket: Bucket) =>
  [bucket.warehouseId, bucket.locationId, bucket.lotId ?? '', bucket.serialNumber ?? ''].join('|')

/** Takes `quantity` from the buckets in order, with at most one entry per bucket. */
export function takeFrom(buckets: BucketQuantity[], quantity: number): BucketQuantity[] {
  const taken = new Map<string, BucketQuantity>()
  let left = quantity
  for (const bucket of buckets) {
    if (!isMore(left, 0)) break
    const amount = Math.min(bucket.quantity, left)
    if (!isMore(amount, 0)) continue
    const entry = taken.get(bucketKey(bucket)) ?? { ...bucket, quantity: 0 }
    entry.quantity = round(entry.quantity + amount)
    taken.set(bucketKey(bucket), entry)
    left = round(left - amount)
  }
  return [...taken.values()]
}

/** What a shipment has out of each bucket right now, given its stock history (minus is out, plus is back in). */
export function stillOut(history: BucketQuantity[]): BucketQuantity[] {
  const totals = new Map<string, BucketQuantity>()
  for (const entry of history) {
    const total = totals.get(bucketKey(entry)) ?? { ...entry, quantity: 0 }
    total.quantity = round(total.quantity - entry.quantity)
    totals.set(bucketKey(entry), total)
  }
  return [...totals.values()].filter((entry) => isMore(entry.quantity, 0))
}

/**
 * The stock history refuses two entries with the same reference, bucket and quantity. That is good for repeats,
 * but a shipment can go out, come back and go out again. So every change to a shipment gets its own reference,
 * always the same one for the same shipment and round.
 */
export function roundReference(shipmentId: string, roundNumber: number): string {
  const hex = createHash('sha256').update(`stock_shipping:${shipmentId}:${roundNumber}`).digest('hex')
  const variant = ((parseInt(hex[16], 16) & 0x3) | 0x8).toString(16)
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-5${hex.slice(13, 16)}-${variant}${hex.slice(17, 20)}-${hex.slice(20, 32)}`
}
