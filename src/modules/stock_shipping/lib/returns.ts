import type { EntityManager } from '@mikro-orm/postgresql'
import { InventoryBalance } from '@open-mercato/core/modules/wms/data/entities'
import { CrudHttpError } from '@open-mercato/shared/lib/crud/errors'
import { findWithDecryption } from '@open-mercato/shared/lib/encryption/find'
import { resolveTranslations } from '@open-mercato/shared/lib/i18n/server'
import { E } from '@/.mercato/generated/entities.ids.generated'
import { withOrderLock } from '../../../lib/orderLock'
import { StockReturnCheck, type CheckedLine } from '../data/entities'
import { hasLeftWarehouse, isMore, quantityByVariant, round, roundReference, stillOut, stockLines, takeFrom, toNumber, type BucketQuantity, type OrderLine, type ShippedItem } from './rules'
import { readAll, readOrderLines, readShipmentItems, type Resolver, type Scope, type Shipment } from './sales'
import { adjust, loadHistory } from './stock'
import { isShippingStockOn } from './sync'

const SYSTEM_USER = '00000000-0000-0000-0000-000000000000'

export type ReturnRecord = { id: string; order_id: string; return_number: string; returned_at?: string | Date | null }
export type ReturnLine = { id: string; return_id: string; order_line_id: string; quantity_returned: string | number }

const emOf = (ctx: Resolver) => ctx.resolve<EntityManager>('em')
const RETURN_FIELDS = ['id', 'order_id', 'return_number', 'returned_at']

export async function readReturn(ctx: Resolver, id: string, scope: Scope): Promise<ReturnRecord | null> {
  return (await readAll<ReturnRecord>(ctx, E.sales.sales_return, scope, { id: { $eq: id } }, RETURN_FIELDS))[0] ?? null
}

const readReturnsOf = (ctx: Resolver, orderId: string, scope: Scope) =>
  readAll<ReturnRecord>(ctx, E.sales.sales_return, scope, { order_id: { $eq: orderId } }, RETURN_FIELDS)

const readReturnLines = async (ctx: Resolver, returnIds: string[], scope: Scope): Promise<ReturnLine[]> =>
  returnIds.length
    ? readAll<ReturnLine>(ctx, E.sales.sales_return_line, scope, { return_id: { $in: returnIds } }, ['id', 'return_id', 'order_line_id', 'quantity_returned'])
    : []

export const findCheck = (ctx: Resolver, returnId: string, scope: Scope) => emOf(ctx).fork().findOne(StockReturnCheck, { returnId, ...scope })

async function trackedVariants(ctx: Resolver, lines: OrderLine[], scope: Scope): Promise<Set<string>> {
  const ids = [...new Set(stockLines(lines).map((line) => line.product_variant_id as string))]
  if (!ids.length || !(await isShippingStockOn(ctx, scope.tenantId))) return new Set()
  const balances = await findWithDecryption(emOf(ctx).fork(), InventoryBalance, { ...scope, catalogVariantId: { $in: ids }, deletedAt: null }, {}, scope)
  return new Set(balances.map((balance) => balance.catalogVariantId))
}

export type ReturnedGoods = {
  id: string
  number: string
  returnedAt: string | null
  checked: boolean
  lines: Array<{ id: string; name: string | null; returned: string; restocked: string | null }>
}

/** The returns of an order with goods that are counted in stock. Services and uncounted products need no check. */
export async function listReturnedGoods(ctx: Resolver, orderId: string, scope: Scope): Promise<ReturnedGoods[]> {
  const returns = await readReturnsOf(ctx, orderId, scope)
  if (!returns.length) return []
  const [returnLines, orderLines, checks] = await Promise.all([
    readReturnLines(ctx, returns.map((entry) => entry.id), scope),
    readAll<OrderLine & { name?: string | null }>(ctx, E.sales.sales_order_line, scope, { order_id: { $eq: orderId } }, ['id', 'kind', 'name', 'product_variant_id', 'quantity', 'normalized_quantity']),
    emOf(ctx).fork().find(StockReturnCheck, { orderId, ...scope }),
  ])
  const tracked = await trackedVariants(ctx, orderLines, scope)
  const byId = new Map(orderLines.map((line) => [line.id, line]))
  return returns.flatMap((entry) => {
    const check = checks.find((item) => item.returnId === entry.id)
    const lines = returnLines.flatMap((line) => {
      const orderLine = byId.get(line.order_line_id)
      if (line.return_id !== entry.id || !orderLine?.product_variant_id || !tracked.has(orderLine.product_variant_id)) return []
      return [{
        id: line.id,
        name: orderLine.name ?? null,
        returned: String(toNumber(line.quantity_returned)),
        restocked: check ? String(toNumber(check.lines.find((item) => item.returnLineId === line.id)?.restocked)) : null,
      }]
    })
    if (!lines.length) return []
    return [{ id: entry.id, number: entry.return_number, returnedAt: entry.returned_at ? new Date(entry.returned_at).toISOString() : null, checked: Boolean(check), lines }]
  })
}

/** Where goods go back to: the shelf they were shipped from, or else where most of that product is. */
async function shelvesFor(ctx: Resolver, orderId: string, variantId: string, quantity: number, scope: Scope): Promise<BucketQuantity[]> {
  const em = emOf(ctx)
  const shipments = await readAll<Shipment>(ctx, E.sales.sales_shipment, scope, { order_id: { $eq: orderId } }, ['id', 'order_id', 'status'])
  // Goods that earlier returns put back are not out anymore. That keeps serial numbers and lots right.
  const returns = await readReturnsOf(ctx, orderId, scope)
  const sources = [...shipments.map((shipment) => shipment.id), ...returns.map((entry) => `return:${entry.id}`)]
  const histories = await Promise.all(sources.map((source) => loadHistory(em, source, scope)))
  const taken = takeFrom(stillOut(histories.flatMap((history) => history.entries.filter((entry) => entry.variantId === variantId))), quantity)
  const left = round(quantity - taken.reduce((total, bucket) => total + bucket.quantity, 0))
  if (!isMore(left, 0)) return taken
  const [balance] = await findWithDecryption(em.fork(), InventoryBalance, { ...scope, catalogVariantId: variantId, deletedAt: null }, { orderBy: { quantityOnHand: 'desc' }, limit: 1 }, scope)
  if (!balance) return taken
  const idOf = (relation: unknown) => (typeof relation === 'string' ? relation : ((relation as { id?: string } | null | undefined)?.id ?? null))
  return [...taken, {
    warehouseId: idOf(balance.warehouse) as string,
    locationId: idOf(balance.location) as string,
    lotId: idOf(balance.lot),
    serialNumber: balance.serialNumber ?? null,
    quantity: left,
  }]
}

type Ref = Scope & { returnId: string; orderId: string; number: string; userId: string | null }

/** Makes stock show exactly `wanted` of each product back from this return. Running it again changes nothing. */
async function syncReturnStock(ctx: Resolver, ref: Ref, wanted: Map<string, number>): Promise<void> {
  const scope: Scope = { tenantId: ref.tenantId, organizationId: ref.organizationId }
  const history = await loadHistory(emOf(ctx), `return:${ref.returnId}`, scope)
  const change = {
    referenceId: roundReference(`return:${ref.returnId}`, history.nextRound),
    performedBy: ref.userId ?? SYSTEM_USER,
    metadata: { source: 'stock_shipping', returnId: ref.returnId, orderId: ref.orderId },
  }
  for (const variantId of new Set([...wanted.keys(), ...history.entries.map((entry) => entry.variantId)])) {
    const inStock = stillOut(history.entries.filter((entry) => entry.variantId === variantId).map((entry) => ({ ...entry, quantity: -entry.quantity })))
    const difference = round((wanted.get(variantId) ?? 0) - inStock.reduce((total, bucket) => total + bucket.quantity, 0))
    if (isMore(difference, 0)) {
      for (const bucket of await shelvesFor(ctx, ref.orderId, variantId, difference, scope)) {
        await adjust(ctx, scope, { ...change, ...bucket, variantId, reason: `Return ${ref.number}: restocked` })
      }
    } else if (isMore(0, difference)) {
      for (const bucket of takeFrom(inStock, -difference)) {
        await adjust(ctx, scope, { ...change, ...bucket, quantity: -bucket.quantity, variantId, reason: `Return ${ref.number}: inspection reopened` })
      }
    }
  }
}

async function fail(key: string, fallback: string, status = 422): Promise<never> {
  const { translate } = await resolveTranslations()
  throw new CrudHttpError(status, { error: translate(key, fallback) })
}

async function loadReturn(ctx: Resolver, returnId: string, scope: Scope): Promise<{ record: ReturnRecord; lines: ReturnLine[]; orderLines: OrderLine[] }> {
  const record = await readReturn(ctx, returnId, scope)
  if (!record) return fail('stock_shipping.errors.returnNotFound', 'We could not find this return.', 404)
  const [lines, orderLines] = await Promise.all([readReturnLines(ctx, [returnId], scope), readOrderLines(ctx, record.order_id, scope)])
  return { record, lines, orderLines }
}

const itemsOf = (lines: ReturnLine[], checked: CheckedLine[]): ShippedItem[] =>
  checked.flatMap(({ returnLineId, restocked }) => {
    const line = lines.find((entry) => entry.id === returnLineId)
    return line ? [{ orderLineId: line.order_line_id, quantity: toNumber(restocked) }] : []
  })

export type CheckInput = { returnId: string; lines: CheckedLine[] }
type Actor = { scope: Scope; userId: string | null }

/** Saves the decision and puts the good items back on the shelf. */
export async function checkReturn(ctx: Resolver, input: CheckInput, { scope, userId }: Actor): Promise<StockReturnCheck> {
  const first = await readReturn(ctx, input.returnId, scope)
  if (!first) return fail('stock_shipping.errors.returnNotFound', 'We could not find this return.', 404)
  return withOrderLock(ctx, `stock_shipping:${first.order_id}`, async () => {
    const { record, lines, orderLines } = await loadReturn(ctx, input.returnId, scope)
    if (await findCheck(ctx, input.returnId, scope)) return fail('stock_shipping.errors.alreadyChecked', 'This return has already been inspected. Reload the page to see the result.')
    const seen = new Set<string>()
    for (const { returnLineId, restocked } of input.lines) {
      const line = lines.find((entry) => entry.id === returnLineId)
      if (!line || seen.has(returnLineId) || isMore(toNumber(restocked), toNumber(line.quantity_returned))) {
        return fail('stock_shipping.errors.tooManyRestocked', 'You can’t restock more than the returned quantity.')
      }
      seen.add(returnLineId)
    }
    const tracked = await trackedVariants(ctx, orderLines, scope)
    const wanted = new Map([...quantityByVariant(orderLines, itemsOf(lines, input.lines))].filter(([variantId]) => tracked.has(variantId)))
    // Open Mercato lets people return goods from a shipment that never left, or was canceled. Those are still on the shelf.
    const [sent, back] = await Promise.all([sentByVariant(ctx, record.order_id, orderLines, scope), restockedByVariant(ctx, record.order_id, scope)])
    if ([...wanted].some(([variantId, quantity]) => isMore(quantity, 0) && isMore(quantity + (back.get(variantId) ?? 0), sent.get(variantId) ?? 0))) {
      return fail('stock_shipping.errors.neverLeft', 'Some of these items were never shipped, so they are still in inventory. Restock only shipped quantities.')
    }
    const ref: Ref = { ...scope, returnId: record.id, orderId: record.order_id, number: record.return_number, userId }
    const em = emOf(ctx).fork()
    const check = em.create(StockReturnCheck, {
      ...scope,
      returnId: record.id,
      orderId: record.order_id,
      lines: lines.map((line) => ({ returnLineId: line.id, restocked: String(toNumber(input.lines.find((entry) => entry.returnLineId === line.id)?.restocked)) })),
      checkedBy: userId,
      createdAt: new Date(),
      updatedAt: new Date(),
    })
    try {
      await syncReturnStock(ctx, ref, wanted)
      await em.persist(check).flush()
    } catch (err) {
      await syncReturnStock(ctx, ref, new Map())
      throw err
    }
    return check
  })
}

/** Takes the goods off the shelf again and forgets the decision, so the return can be checked once more. */
export async function reopenReturn(ctx: Resolver, returnId: string, { scope, userId }: Actor): Promise<StockReturnCheck> {
  const first = await findCheck(ctx, returnId, scope)
  if (!first) return fail('stock_shipping.errors.notChecked', 'This return has not been inspected yet.')
  return withOrderLock(ctx, `stock_shipping:${first.orderId}`, async () => {
    const em = emOf(ctx).fork()
    const check = await em.findOne(StockReturnCheck, { returnId, ...scope })
    if (!check) return fail('stock_shipping.errors.notChecked', 'This return has not been inspected yet.')
    const { record, lines, orderLines } = await loadReturn(ctx, returnId, scope)
    const ref: Ref = { ...scope, returnId, orderId: check.orderId, number: record.return_number, userId }
    const saved = { ...check, lines: check.lines }
    try {
      await syncReturnStock(ctx, ref, new Map())
      await em.remove(check).flush()
    } catch (err) {
      const tracked = await trackedVariants(ctx, orderLines, scope)
      await syncReturnStock(ctx, ref, new Map([...quantityByVariant(orderLines, itemsOf(lines, saved.lines))].filter(([variantId]) => tracked.has(variantId))))
      const isGone = err instanceof CrudHttpError && (err.body as { error?: string } | null)?.error === 'insufficient_stock'
      if (isGone) return fail('stock_shipping.errors.returnedGoodsGone', 'Some of the restocked items have since been sold, reserved or transferred. Release them first, then try again.')
      throw err
    }
    return saved as StockReturnCheck
  })
}

/** What this order's returns have put back on the shelf, per product, in stock units. */
export async function restockedByVariant(ctx: Resolver, orderId: string, scope: Scope): Promise<Map<string, number>> {
  const checks = await emOf(ctx).fork().find(StockReturnCheck, { orderId, ...scope })
  if (!checks.length) return new Map()
  const [lines, orderLines] = await Promise.all([readReturnLines(ctx, checks.map((check) => check.returnId), scope), readOrderLines(ctx, orderId, scope)])
  return quantityByVariant(orderLines, itemsOf(lines, checks.flatMap((check) => check.lines)))
}

/** What left the warehouse for an order, per product, in stock units. */
async function sentByVariant(ctx: Resolver, orderId: string, orderLines: OrderLine[], scope: Scope): Promise<Map<string, number>> {
  const shipments = await readAll<Shipment>(ctx, E.sales.sales_shipment, scope, { order_id: { $eq: orderId } }, ['id', 'order_id', 'status'])
  return quantityByVariant(orderLines, await readShipmentItems(ctx, shipments.filter((entry) => hasLeftWarehouse(entry.status)).map((entry) => entry.id), scope))
}

/** True when a shipment change would leave fewer goods sent out than came back, so the same goods would count twice. */
export async function undercutsReturns(
  ctx: Resolver,
  plan: { orderId: string; shipmentId: string; items: ShippedItem[] },
  scope: Scope,
  hasLeft: (status: string | null | undefined) => boolean,
): Promise<boolean> {
  const restocked = await restockedByVariant(ctx, plan.orderId, scope)
  if (![...restocked.values()].some((quantity) => isMore(quantity, 0))) return false
  const [orderLines, shipments] = await Promise.all([
    readOrderLines(ctx, plan.orderId, scope),
    readAll<Shipment>(ctx, E.sales.sales_shipment, scope, { order_id: { $eq: plan.orderId } }, ['id', 'order_id', 'status']),
  ])
  const others = await readShipmentItems(ctx, shipments.filter((entry) => entry.id !== plan.shipmentId && hasLeft(entry.status)).map((entry) => entry.id), scope)
  const sent = quantityByVariant(orderLines, [...others, ...plan.items])
  return [...restocked].some(([variantId, quantity]) => isMore(quantity, sent.get(variantId) ?? 0))
}
