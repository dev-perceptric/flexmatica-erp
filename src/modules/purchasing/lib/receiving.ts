import type { EntityManager } from '@mikro-orm/postgresql'
import { InventoryBalance, InventoryLot, InventoryReservation } from '@open-mercato/core/modules/wms/data/entities'
import { isCrudHttpError } from '@open-mercato/shared/lib/crud/errors'
import { findOneWithDecryption, findWithDecryption } from '@open-mercato/shared/lib/encryption/find'
import type { Kit } from '../../../lib/documentCommands'
import { isMore, round, roundReference, stillOut, toNumber, type BucketQuantity } from '../../stock_shipping/lib/rules'
import { adjust, holdBuckets, loadHistory, release, run } from '../../stock_shipping/lib/stock'
import { restoreOrderHolds } from '../../stock_shipping/lib/sync'
import type { Receipt, ReceiptLine } from '../types'

const SYSTEM_USER = '00000000-0000-0000-0000-000000000000'

const historyKey = (receiptId: string) => `receipt:${receiptId}`

type Batch = { variantId: string; quantity: number; lotNumber: string | null; expiresOn: string | null; serialNumber: string | null }

/** Stock history refuses two identical entries, so the same product on two lines goes in as one. */
function batchesOf(lines: ReceiptLine[]): Batch[] {
  const batches = new Map<string, Batch>()
  for (const line of lines) {
    const serials = line.serialNumbers?.length ? line.serialNumbers : [null]
    for (const serialNumber of serials) {
      const key = [line.variantId, line.lotNumber ?? '', serialNumber ?? ''].join('|')
      const batch = batches.get(key) ?? { variantId: line.variantId, quantity: 0, lotNumber: line.lotNumber, expiresOn: line.expiresOn, serialNumber }
      batch.quantity = round(batch.quantity + (serialNumber ? 1 : toNumber(line.quantity)))
      batches.set(key, batch)
    }
  }
  return [...batches.values()]
}

const sum = (buckets: Array<{ quantity: number }>) => round(buckets.reduce((total, bucket) => total + bucket.quantity, 0))

async function situation({ em, scope, userId }: Kit, receipt: Receipt) {
  const history = await loadHistory(em, historyKey(receipt.id), scope, 'po')
  const change = {
    referenceId: roundReference(historyKey(receipt.id), history.nextRound),
    performedBy: userId ?? SYSTEM_USER,
    metadata: { source: 'purchasing', receiptId: receipt.id, orderId: receipt.orderId },
  }
  const inStock = (variantId: string) =>
    stillOut(history.entries.filter((entry) => entry.variantId === variantId).map((entry) => ({ ...entry, quantity: -entry.quantity })))
  return { change, inStock }
}

/** Writes the expiry date on a lot that does not have one yet. */
async function dateLot(kit: Kit, batch: Batch): Promise<void> {
  if (!batch.lotNumber || !batch.expiresOn) return
  const lot = await findOneWithDecryption(kit.em.fork(), InventoryLot, { ...kit.scope, catalogVariantId: batch.variantId, lotNumber: batch.lotNumber, deletedAt: null }, {}, kit.scope)
  if (lot && !lot.expiresAt) await run(kit.ctx, kit.scope, 'wms.lots.update', { id: lot.id, expiresAt: batch.expiresOn })
}

/** Puts the goods of a receipt on the shelf. Goods that are there already are skipped, so it can run again. */
async function putIn(kit: Kit, receipt: Receipt): Promise<void> {
  const { change, inStock } = await situation(kit, receipt)
  const done = new Map<string, number>()
  for (const batch of batchesOf(receipt.lines)) {
    const already = done.get(batch.variantId) ?? sum(inStock(batch.variantId))
    const skipped = Math.min(already, batch.quantity)
    done.set(batch.variantId, round(already - skipped))
    if (!isMore(batch.quantity, skipped)) continue
    await run(kit.ctx, kit.scope, 'wms.inventory.receive', {
      warehouseId: receipt.warehouseId,
      locationId: receipt.locationId,
      catalogVariantId: batch.variantId,
      lotNumber: batch.lotNumber ?? undefined,
      serialNumber: batch.serialNumber ?? undefined,
      quantity: round(batch.quantity - skipped),
      referenceType: 'po',
      reason: `Receipt ${receipt.number}`,
      ...change,
    })
    await dateLot(kit, batch)
  }
}

/** Frees goods that are on hold for sales orders on this shelf. Those orders get other goods afterwards, if there are any. */
async function freeUp(kit: Kit, variantId: string, bucket: BucketQuantity): Promise<void> {
  const { em, scope, ctx } = kit
  const balance = await em.fork().findOne(InventoryBalance, {
    ...scope, catalogVariantId: variantId, location: bucket.locationId, lot: bucket.lotId, serialNumber: bucket.serialNumber, deletedAt: null,
  })
  if (!balance) return
  let free = toNumber(balance.quantityOnHand) - toNumber(balance.quantityReserved) - toNumber(balance.quantityAllocated)
  if (!isMore(bucket.quantity, free)) return
  const holds = await findWithDecryption(
    em.fork(), InventoryReservation,
    { ...scope, catalogVariantId: variantId, sourceType: 'order', status: 'active', deletedAt: null },
    { orderBy: { createdAt: 'desc' } }, scope,
  )
  for (const hold of holds) {
    if (!isMore(bucket.quantity, free)) return
    const here = sum(holdBuckets([hold]).filter((entry) => entry.locationId === bucket.locationId && entry.lotId === bucket.lotId && entry.serialNumber === bucket.serialNumber))
    if (!isMore(here, 0)) continue
    await release(ctx, scope, hold.id, 'Receipt canceled')
    kit.later(() => restoreOrderHolds(ctx, hold.sourceId, scope))
    free += here
  }
}

/** Takes the goods of a receipt off the shelf again. Refuses when some of them are gone. */
async function takeOut(kit: Kit, receipt: Receipt): Promise<void> {
  const { change, inStock } = await situation(kit, receipt)
  for (const variantId of new Set(receipt.lines.map((line) => line.variantId))) {
    for (const bucket of inStock(variantId)) {
      await freeUp(kit, variantId, bucket)
      try {
        await adjust(kit.ctx, kit.scope, { ...change, ...bucket, quantity: -bucket.quantity, variantId, reason: `Receipt ${receipt.number} canceled` }, 'po')
      } catch (error) {
        if (!isCrudHttpError(error) || error.status !== 409) throw error
        kit.refuse('purchasing.errors.goodsGone', 'Some of these goods were already shipped or moved to another shelf, so this receipt can’t be canceled.', undefined, 409)
      }
    }
  }
}

/** Makes stock match a receipt that was saved, canceled or removed. When a step fails, stock goes back to how it was. */
export async function syncReceiptStock(kit: Kit, before: Receipt | null, after: Receipt | null): Promise<void> {
  const receipt = (after ?? before) as Receipt
  const wasIn = before !== null && !before.canceledAt
  const isIn = after !== null && !after.canceledAt
  if (wasIn === isIn) return
  const [change, back] = isIn ? [putIn, takeOut] : [takeOut, putIn]
  try {
    await change(kit, receipt)
  } catch (error) {
    await back(kit, receipt)
    throw error
  }
}

/** What to ask for when each product comes in, and the shelf most of it is on. */
export async function readTracking(em: EntityManager, scope: Kit['scope'], variantIds: string[]) {
  if (!variantIds.length) return []
  const marks = variantIds.map(() => '?').join(', ')
  return em.execute<Array<{ variant_id: string; lot: boolean; serial: boolean; expiry: boolean; warehouse_id: string | null; location_id: string | null }>>(
    `select v.id as variant_id, coalesce(p.track_lot, false) as lot, coalesce(p.track_serial, false) as serial, coalesce(p.track_expiration, false) as expiry,
       b.warehouse_id, b.location_id
     from catalog_product_variants v
     left join lateral (select * from wms_product_inventory_profiles p where p.catalog_variant_id = v.id and p.tenant_id = v.tenant_id
       and p.organization_id = v.organization_id and p.deleted_at is null limit 1) p on true
     left join lateral (select b.warehouse_id, b.location_id from wms_inventory_balances b
       join wms_warehouse_locations l on l.id = b.location_id and l.is_active and l.deleted_at is null
       where b.catalog_variant_id = v.id and b.tenant_id = v.tenant_id and b.organization_id = v.organization_id and b.deleted_at is null
       order by b.quantity_on_hand desc, b.updated_at desc limit 1) b on true
     where v.tenant_id = ? and v.organization_id = ? and v.id in (${marks})`,
    [scope.tenantId, scope.organizationId, ...variantIds],
  )
}
