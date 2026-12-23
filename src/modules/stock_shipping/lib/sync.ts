import type { EntityManager } from '@mikro-orm/postgresql'
import type { FeatureTogglesService } from '@open-mercato/core/modules/feature_toggles/lib/feature-flag-check'
import { resolveWmsIntegrationToggleEnabled, type WmsIntegrationToggleIdentifier } from '@open-mercato/core/modules/wms/lib/wmsIntegrationToggles'
import { withOrderLock } from '../../../lib/orderLock'
import { hasLeftWarehouse, isCancelled, isMore, quantityByVariant, round, roundReference, stillOut, stockLines, takeFrom, unshippedByLine, type ShippedItem } from './rules'
import { readOrder, readOrderLines, readShipment, readShipmentItems, readShippedItems, type Resolver, type Scope } from './sales'
import { adjust, freeStock, heldQuantity, hold, holdBuckets, loadHistory, loadHolds, loadHoldsOfOrder, release, wasEverHeld } from './stock'

export type ShipmentRef = Scope & {
  shipmentId: string
  orderId: string
  /** The person who saved the shipment. Shown in the stock history. */
  userId?: string | null
}

const SYSTEM_USER = '00000000-0000-0000-0000-000000000000'
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

function isOn(ctx: Resolver, name: WmsIntegrationToggleIdentifier, tenantId: string): Promise<boolean> {
  return resolveWmsIntegrationToggleEnabled(ctx.resolve<FeatureTogglesService>('featureTogglesService'), ctx.resolve<EntityManager>('em').fork(), name, tenantId)
}

export const isShippingStockOn = (ctx: Resolver, tenantId: string) => isOn(ctx, 'wms_integration_shipping_shipments', tenantId)
const isHoldingOn = (ctx: Resolver, tenantId: string) => isOn(ctx, 'wms_integration_sales_order_inventory', tenantId)

/** Tops the order's hold back up to what it still has to send. */
async function restoreHolds(ctx: Resolver, em: EntityManager, orderId: string, scope: Scope): Promise<void> {
  if (!(await isHoldingOn(ctx, scope.tenantId))) return
  const [lines, shipped, holds] = await Promise.all([
    readOrderLines(ctx, orderId, scope),
    readShippedItems(ctx, orderId, scope),
    loadHolds(em, orderId, scope),
  ])
  const unshipped = unshippedByLine(lines, shipped)
  const wanted = new Map<string, number>()
  for (const line of stockLines(lines)) {
    const variantId = line.product_variant_id as string
    wanted.set(variantId, round((wanted.get(variantId) ?? 0) + (unshipped.get(line.id) ?? 0)))
  }
  for (const [variantId, quantity] of wanted) {
    const missing = round(quantity - heldQuantity(holds, variantId))
    if (isMore(missing, 0)) await hold(ctx, em, orderId, variantId, missing, scope)
  }
}

/** An order keeps goods on hold once it has been confirmed, until it is cancelled or deleted. */
async function keepsHolds(ctx: Resolver, em: EntityManager, orderId: string, scope: Scope): Promise<boolean> {
  const order = await readOrder(ctx, orderId, scope)
  if (!order || isCancelled(order.status)) return false
  return order.status === 'confirmed' || wasEverHeld(em, orderId, scope)
}

export async function restoreOrderHolds(ctx: Resolver, orderId: string, scope: Scope): Promise<void> {
  const em = ctx.resolve<EntityManager>('em').fork()
  await withOrderLock(ctx, `stock_shipping:${orderId}`, async () => {
    if (await keepsHolds(ctx, em, orderId, scope)) await restoreHolds(ctx, em, orderId, scope)
  })
}

/** Gives goods that just came in to the confirmed orders that wait for them, the oldest order first. */
export async function holdForWaitingOrders(ctx: Resolver, variantIds: string[], scope: Scope): Promise<void> {
  if (!variantIds.length || !(await isHoldingOn(ctx, scope.tenantId))) return
  const orders = await ctx.resolve<EntityManager>('em').fork().execute<Array<{ id: string }>>(
    `select o.id from sales_orders o where o.tenant_id = ? and o.organization_id = ? and o.deleted_at is null and o.status in ('confirmed', 'in_fulfillment')
       and exists (select 1 from sales_order_lines l where l.order_id = o.id and l.deleted_at is null and l.product_variant_id in (${variantIds.map(() => '?').join(', ')}))
     order by o.placed_at nulls last, o.created_at`,
    [scope.tenantId, scope.organizationId, ...variantIds],
  )
  let failure: unknown = null
  for (const { id } of orders) {
    // One order that fails must not keep the others waiting. The job runs again afterwards, and skips what is held.
    await restoreOrderHolds(ctx, id, scope).catch((err) => { failure = err })
  }
  if (failure) throw failure
}

/** Frees what a deleted order still held. Does nothing if the delete was undone in the meantime. */
export async function releaseDeletedOrder(ctx: Resolver, orderId: string, tenantId: string): Promise<void> {
  await withOrderLock(ctx, `stock_shipping:${orderId}`, async () => {
    for (const entry of await loadHoldsOfOrder(ctx.resolve<EntityManager>('em').fork(), orderId, tenantId)) {
      const scope = { tenantId, organizationId: entry.organizationId }
      if (await readOrder(ctx, orderId, scope)) return
      await release(ctx, scope, entry.id, 'Order deleted')
    }
  })
}

/**
 * Makes stock match the shipment as it is saved now. It compares what the shipment says has left with what stock
 * history already shows for it, and saves only the difference. Running it again changes nothing.
 */
export async function syncShipmentStock(ref: ShipmentRef, ctx: Resolver): Promise<void> {
  const scope: Scope = { tenantId: ref.tenantId, organizationId: ref.organizationId }
  if (!(await isShippingStockOn(ctx, scope.tenantId))) return
  const em = ctx.resolve<EntityManager>('em').fork()

  await withOrderLock(ctx, `stock_shipping:${ref.orderId}`, async () => {
    // Deleting a whole order removes the record, not the goods: what was shipped stays shipped.
    if (!(await readOrder(ctx, ref.orderId, scope))) return
    const [shipment, lines, history] = await Promise.all([
      readShipment(ctx, ref.shipmentId, scope),
      readOrderLines(ctx, ref.orderId, scope),
      loadHistory(em, ref.shipmentId, scope),
    ])
    const items = shipment && hasLeftWarehouse(shipment.status) ? await readShipmentItems(ctx, [shipment.id], scope) : []
    const wanted = quantityByVariant(lines, items)
    const keepHolds = await keepsHolds(ctx, em, ref.orderId, scope)
    const change = {
      referenceId: roundReference(ref.shipmentId, history.nextRound),
      performedBy: ref.userId && UUID.test(ref.userId) ? ref.userId : SYSTEM_USER,
      metadata: { source: 'stock_shipping', shipmentId: ref.shipmentId, orderId: ref.orderId },
    }
    const name = shipment?.shipment_number ? `Shipment ${shipment.shipment_number}` : 'Shipment'
    const missing: string[] = []

    for (const variantId of new Set([...wanted.keys(), ...history.entries.map((entry) => entry.variantId)])) {
      const out = stillOut(history.entries.filter((entry) => entry.variantId === variantId))
      const difference = round((wanted.get(variantId) ?? 0) - out.reduce((total, bucket) => total + bucket.quantity, 0))

      if (isMore(0, difference)) {
        for (const bucket of takeFrom(out, -difference)) {
          await adjust(ctx, scope, { ...change, ...bucket, variantId, reason: `${name}: back in stock` })
        }
      } else if (isMore(difference, 0)) {
        if ((await freeStock(em, ref.orderId, variantId, scope)) === null) continue
        const held = heldQuantity(await loadHolds(em, ref.orderId, scope, variantId), variantId)
        if (isMore(difference, held)) await hold(ctx, em, ref.orderId, variantId, round(difference - held), scope)
        const holds = await loadHolds(em, ref.orderId, scope, variantId)
        const taken = takeFrom(holdBuckets(holds), difference)
        for (const entry of holds) await release(ctx, scope, entry.id, `${name}: shipped`)
        for (const bucket of taken) {
          await adjust(ctx, scope, { ...change, ...bucket, quantity: -bucket.quantity, variantId, reason: `${name}: shipped` })
        }
        if (isMore(difference, taken.reduce((total, bucket) => total + bucket.quantity, 0))) missing.push(variantId)
      }
    }

    if (keepHolds) await restoreHolds(ctx, em, ref.orderId, scope)
    if (missing.length) {
      throw new Error(`[internal] shipment ${ref.shipmentId} sent more than there is in stock of ${missing.join(', ')}`)
    }
  })
}

export type StockGap = { variantId: string; available: number; wanted: number }

/** Products this shipment would send more of than there is free, or on hold for the same order. */
export async function findStockGaps(
  ctx: Resolver,
  plan: { orderId: string; shipmentId?: string | null; status?: string | null; items: ShippedItem[] },
  scope: Scope,
): Promise<StockGap[]> {
  if (!hasLeftWarehouse(plan.status) || !(await isShippingStockOn(ctx, scope.tenantId))) return []
  const em = ctx.resolve<EntityManager>('em').fork()
  const [lines, history, holds] = await Promise.all([
    readOrderLines(ctx, plan.orderId, scope),
    plan.shipmentId ? loadHistory(em, plan.shipmentId, scope) : null,
    loadHolds(em, plan.orderId, scope),
  ])
  const gaps: StockGap[] = []
  for (const [variantId, wanted] of quantityByVariant(lines, plan.items)) {
    const free = await freeStock(em, plan.orderId, variantId, scope)
    if (!free) continue
    const out = stillOut((history?.entries ?? []).filter((entry) => entry.variantId === variantId))
    const available = round(
      free.reduce((total, entry) => total + entry.available, 0) +
        heldQuantity(holds, variantId) +
        out.reduce((total, bucket) => total + bucket.quantity, 0),
    )
    if (isMore(wanted, available)) gaps.push({ variantId, available, wanted })
  }
  return gaps
}
