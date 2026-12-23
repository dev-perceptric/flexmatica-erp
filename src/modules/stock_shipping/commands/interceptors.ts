import type { EntityManager } from '@mikro-orm/postgresql'
import type { CommandInterceptor, CommandInterceptorBeforeResult, CommandInterceptorContext } from '@open-mercato/shared/lib/commands/command-interceptor'
import { resolveTranslations } from '@open-mercato/shared/lib/i18n/server'
import { createLogger } from '@open-mercato/shared/lib/logger'
import { E } from '@/.mercato/generated/entities.ids.generated'
import { personOf } from '../../../lib/commandScope'
import { resolveDictionaryEntryValue } from '@open-mercato/core/modules/sales/lib/dictionaries'
import { emitStockShippingEvent } from '../events'
import { findCheck, undercutsReturns } from '../lib/returns'
import { hasLeftWarehouse, toNumber, type ShippedItem } from '../lib/rules'
import { readAll, readShipment, readShipmentItems, type Resolver, type Scope } from '../lib/sales'
import { findStockGaps, restoreOrderHolds, syncShipmentStock, type ShipmentRef, type StockGap } from '../lib/sync'

const logger = createLogger('stock_shipping')

type ShipmentInput = Partial<Scope> & {
  id?: string
  orderId?: string
  statusEntryId?: string | null
  items?: Array<{ orderLineId: string; quantity: unknown }>
}
type ShipmentSnapshot = Scope & { id: string; orderId: string; status: string | null; items: Array<{ orderLineId: string; quantity: unknown }> }
type LogEntry = {
  resourceId?: string | null
  parentResourceId?: string | null
  tenantId?: string | null
  organizationId?: string | null
  snapshotBefore?: unknown
}

const resolverOf = (context: CommandInterceptorContext): Resolver => ({
  resolve: <T = unknown>(name: string) => context.container.resolve<T>(name),
})

const toItems = (items: Array<{ orderLineId: string; quantity: unknown }>): ShippedItem[] =>
  items.map((item) => ({ orderLineId: item.orderLineId, quantity: toNumber(item.quantity) }))

/** The company comes from the signed-in user. Companies they may not use get no answer here, and the command refuses them. */
function scopeOf(input: ShipmentInput, context: CommandInterceptorContext): Scope | null {
  const tenantId = context.auth?.tenantId ?? null
  const organizationId = input.organizationId ?? context.selectedOrganizationId
  if (!tenantId || !organizationId || (input.tenantId && input.tenantId !== tenantId)) return null
  const allowed = context.organizationScope?.allowedIds
  if (Array.isArray(allowed) && !allowed.includes(organizationId)) return null
  return { tenantId, organizationId }
}

async function refuse(ctx: Resolver, gaps: StockGap[], scope: Scope): Promise<CommandInterceptorBeforeResult | void> {
  if (!gaps.length) return
  const { translate } = await resolveTranslations()
  const [gap] = gaps
  const [variant] = await readAll<{ name?: string | null; sku?: string | null }>(ctx, E.catalog.catalog_product_variant, scope, { id: { $eq: gap.variantId } }, ['id', 'name', 'sku'])
  const message = translate(
    'stock_shipping.errors.notEnoughStock',
    'You can ship up to {available} of {product} right now. Add stock first, or ship fewer.',
    { available: gap.available, product: variant?.sku || variant?.name || gap.variantId },
  )
  return { ok: false, status: 422, message, body: { error: message } }
}

async function refuseWith(key: string, fallback: string): Promise<CommandInterceptorBeforeResult> {
  const { translate } = await resolveTranslations()
  const message = translate(key, fallback)
  return { ok: false, status: 422, message, body: { error: message } }
}

/** Goods that were returned and put back must not come back a second time by changing the shipment they left with. */
async function refuseIfReturned(ctx: Resolver, plan: { orderId: string; shipmentId: string; items: ShippedItem[] }, scope: Scope) {
  if (!(await undercutsReturns(ctx, plan, scope, hasLeftWarehouse))) return
  return refuseWith('stock_shipping.errors.shipmentReturned', 'Goods from this shipment were returned and are back on the shelf. Reopen the return check on this order first.')
}

/** Updates stock right away. If that fails, a background job tries again. */
async function sync(ref: ShipmentRef, ctx: Resolver): Promise<void> {
  try {
    await syncShipmentStock(ref, ctx)
  } catch (err) {
    logger.error('Stock did not follow the shipment, trying again in the background', { shipmentId: ref.shipmentId, err })
    await emitStockShippingEvent('stock_shipping.shipment.sync_requested', ref, { persistent: true })
  }
}

async function syncAfterUndo(undo: { logEntry: unknown }, context: CommandInterceptorContext): Promise<void> {
  const log = undo.logEntry as LogEntry
  if (!log.resourceId || !log.parentResourceId || !log.tenantId || !log.organizationId) return
  await sync(
    { shipmentId: log.resourceId, orderId: log.parentResourceId, tenantId: log.tenantId, organizationId: log.organizationId, userId: personOf(context.auth) },
    resolverOf(context),
  )
}

/** Undoing a change or a delete can send goods out again, so it needs the same check. */
async function checkBeforeUndo(undo: { logEntry: unknown }, context: CommandInterceptorContext): Promise<CommandInterceptorBeforeResult | void> {
  const before = (undo.logEntry as LogEntry).snapshotBefore as ShipmentSnapshot | null | undefined
  if (!before?.id || !before.orderId) return
  const ctx = resolverOf(context)
  const scope = { tenantId: before.tenantId, organizationId: before.organizationId }
  const items = toItems(before.items)
  return (await refuse(ctx, await findStockGaps(ctx, { orderId: before.orderId, shipmentId: before.id, status: before.status, items }, scope), scope))
    ?? refuseIfReturned(ctx, { orderId: before.orderId, shipmentId: before.id, items: hasLeftWarehouse(before.status) ? items : [] }, scope)
}

const onCreate: CommandInterceptor = {
  id: 'stock_shipping.shipment-created',
  targetCommand: 'sales.shipments.create',
  async beforeExecute(raw, context) {
    const input = (raw ?? {}) as ShipmentInput
    const scope = scopeOf(input, context)
    if (!scope || !input.orderId || !Array.isArray(input.items)) return
    const ctx = resolverOf(context)
    const status = await resolveDictionaryEntryValue(ctx.resolve<EntityManager>('em').fork(), input.statusEntryId, scope)
    return refuse(ctx, await findStockGaps(ctx, { orderId: input.orderId, status, items: toItems(input.items) }, scope), scope)
  },
  async afterExecute(raw, result, context) {
    const input = (raw ?? {}) as ShipmentInput
    const scope = scopeOf(input, context)
    const shipmentId = (result as { shipmentId?: string } | null)?.shipmentId
    if (!scope || !shipmentId || !input.orderId) return
    await sync({ ...scope, shipmentId, orderId: input.orderId, userId: personOf(context.auth) }, resolverOf(context))
  },
  async beforeUndo(undo, context) {
    const log = undo.logEntry as LogEntry
    if (!log.resourceId || !log.parentResourceId || !log.tenantId || !log.organizationId) return
    return refuseIfReturned(resolverOf(context), { orderId: log.parentResourceId, shipmentId: log.resourceId, items: [] }, { tenantId: log.tenantId, organizationId: log.organizationId })
  },
  afterUndo: syncAfterUndo,
}

const onUpdate: CommandInterceptor = {
  id: 'stock_shipping.shipment-updated',
  targetCommand: 'sales.shipments.update',
  async beforeExecute(raw, context) {
    const input = (raw ?? {}) as ShipmentInput
    const scope = scopeOf(input, context)
    if (!scope || !input.id) return
    const ctx = resolverOf(context)
    const saved = await readShipment(ctx, input.id, scope)
    if (!saved) return
    const status = input.statusEntryId === undefined
      ? saved.status
      : await resolveDictionaryEntryValue(ctx.resolve<EntityManager>('em').fork(), input.statusEntryId, scope)
    const items = Array.isArray(input.items) ? toItems(input.items) : await readShipmentItems(ctx, [saved.id], scope)
    const blocked = await refuse(ctx, await findStockGaps(ctx, { orderId: saved.order_id, shipmentId: saved.id, status, items }, scope), scope)
      ?? await refuseIfReturned(ctx, { orderId: saved.order_id, shipmentId: saved.id, items: hasLeftWarehouse(status) ? items : [] }, scope)
    return blocked ?? { ok: true, metadata: { ref: { ...scope, shipmentId: saved.id, orderId: saved.order_id } } }
  },
  async afterExecute(_input, _result, context) {
    const ref = context.metadata?.ref as ShipmentRef | undefined
    if (ref) await sync({ ...ref, userId: personOf(context.auth) }, resolverOf(context))
  },
  beforeUndo: checkBeforeUndo,
  afterUndo: syncAfterUndo,
}

const onDelete: CommandInterceptor = {
  id: 'stock_shipping.shipment-deleted',
  targetCommand: 'sales.shipments.delete',
  async beforeExecute(raw, context) {
    const input = (raw ?? {}) as ShipmentInput
    const scope = scopeOf(input, context)
    const ctx = resolverOf(context)
    const saved = scope && input.id ? await readShipment(ctx, input.id, scope) : null
    if (scope && saved) return refuseIfReturned(ctx, { orderId: saved.order_id, shipmentId: saved.id, items: [] }, scope)
  },
  async afterExecute(raw, result, context) {
    const input = (raw ?? {}) as ShipmentInput
    const scope = scopeOf(input, context)
    const shipmentId = (result as { shipmentId?: string } | null)?.shipmentId
    if (!scope || !shipmentId || !input.orderId) return
    await sync({ ...scope, shipmentId, orderId: input.orderId, userId: personOf(context.auth) }, resolverOf(context))
  },
  beforeUndo: checkBeforeUndo,
  afterUndo: syncAfterUndo,
}

/** A return whose goods are back on the shelf stays until the check is reopened. */
async function refuseIfChecked(returnId: string | null | undefined, scope: Scope | null, context: CommandInterceptorContext): Promise<CommandInterceptorBeforeResult | void> {
  if (!returnId || !scope || !(await findCheck(resolverOf(context), returnId, scope))) return
  return refuseWith('stock_shipping.errors.returnChecked', 'The goods from this return were already checked. Reopen the check on this order first.')
}

const onReturnDelete: CommandInterceptor = {
  id: 'stock_shipping.return-deleted',
  targetCommand: 'sales.returns.delete',
  async beforeExecute(raw, context) {
    const input = (raw ?? {}) as ShipmentInput
    return refuseIfChecked(input.id, scopeOf(input, context), context)
  },
}

const onReturnCreate: CommandInterceptor = {
  id: 'stock_shipping.return-created',
  targetCommand: 'sales.returns.create',
  async beforeUndo(undo, context) {
    const log = undo.logEntry as LogEntry
    return refuseIfChecked(log.resourceId, log.tenantId && log.organizationId ? { tenantId: log.tenantId, organizationId: log.organizationId } : null, context)
  },
}

// Open Mercato frees held stock when an order is cancelled, but not when it is deleted.
const onOrderDelete: CommandInterceptor = {
  id: 'stock_shipping.order-deleted',
  targetCommand: 'sales.orders.delete',
  async afterExecute(_input, result, context) {
    const orderId = (result as { orderId?: string } | null)?.orderId
    const tenantId = context.auth?.tenantId
    if (!orderId || !tenantId) return
    await emitStockShippingEvent('stock_shipping.order.release_requested', { orderId, tenantId }, { persistent: true })
  },
  async afterUndo(undo, context) {
    const log = undo.logEntry as LogEntry
    if (!log.resourceId || !log.tenantId || !log.organizationId) return
    await restoreOrderHolds(resolverOf(context), log.resourceId, { tenantId: log.tenantId, organizationId: log.organizationId })
  },
}

export const interceptors: CommandInterceptor[] = [onCreate, onUpdate, onDelete, onReturnCreate, onReturnDelete, onOrderDelete]
