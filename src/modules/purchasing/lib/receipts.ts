import type { EntityManager } from '@mikro-orm/postgresql'
import { findOneWithDecryption, findWithDecryption } from '@open-mercato/shared/lib/encryption/find'
import type { Resolver, Scope } from '../../../lib/commandScope'
import type { Kit } from '../../../lib/documentCommands'
import { PurchasingCostEntry, PurchasingReceipt, PurchasingReceiptLine } from '../data/entities'
import type { ReceiptInput } from '../data/validators'
import type { Order, Receipt, ReceiptView, ReceivingNeeds } from '../types'
import { differs, isAbove, landedCosts, minus, plus, weightedCost } from '../../../lib/amounts'
import { recalculate, stockOnHand } from './costs'
import { isReceivable, orderOrRefuse } from './orders'
import { readTracking } from './receiving'
import { iso } from '../../../lib/lists'
import { nextNumber } from './shared'

const viewOf = (receipt: PurchasingReceipt, lines: PurchasingReceiptLine[]): Receipt => ({
  id: receipt.id,
  orderId: receipt.orderId,
  number: receipt.number,
  warehouseId: receipt.warehouseId,
  locationId: receipt.locationId,
  note: receipt.note ?? null,
  createdBy: receipt.createdBy ?? null,
  createdAt: iso(receipt.createdAt),
  canceledAt: iso(receipt.canceledAt),
  updatedAt: iso(receipt.updatedAt),
  lines: lines.filter((line) => line.receiptId === receipt.id).map((line) => ({
    id: line.id,
    orderLineId: line.orderLineId,
    variantId: line.variantId,
    quantity: line.quantity,
    unitCost: line.unitCost,
    lotNumber: line.lotNumber ?? null,
    expiresOn: line.expiresOn ?? null,
    serialNumbers: line.serialNumbers ?? null,
  })),
})

export async function loadReceipt({ em, scope }: Kit, id: string): Promise<Receipt | null> {
  const receipt = await findOneWithDecryption(em, PurchasingReceipt, { id, ...scope }, {}, scope)
  return receipt ? viewOf(receipt, await em.find(PurchasingReceiptLine, { receiptId: id, ...scope }, { orderBy: { id: 'asc' } })) : null
}

export async function readReceipts(ctx: Resolver, orderId: string, scope: Scope): Promise<ReceiptView[]> {
  const em = ctx.resolve<EntityManager>('em').fork()
  const receipts = await findWithDecryption(em, PurchasingReceipt, { orderId, ...scope }, { orderBy: { createdAt: 'desc' } }, scope)
  if (!receipts.length) return []
  const [lines, places] = await Promise.all([
    em.fork().find(PurchasingReceiptLine, { receiptId: { $in: receipts.map((receipt) => receipt.id) }, ...scope }),
    em.fork().execute<Array<{ id: string; place: string }>>(
      `select r.id, concat_ws(' · ', w.name, l.code) as place from purchasing_receipts r
       left join wms_warehouses w on w.id = r.warehouse_id left join wms_warehouse_locations l on l.id = r.location_id
       where r.order_id = ? and r.tenant_id = ? and r.organization_id = ?`,
      [orderId, scope.tenantId, scope.organizationId],
    ),
  ])
  return receipts.map((receipt) => ({ ...viewOf(receipt, lines), place: places.find((entry) => entry.id === receipt.id)?.place ?? null }))
}

/** Puts a receipt and the cost of its goods in the database exactly as given, or takes both away. */
export async function restoreReceipt(kit: Kit, id: string, receipt: Receipt | null, now: Receipt | null): Promise<void> {
  const { em, scope } = kit
  if (!receipt) {
    // The step in the cost history stays, as canceled: goods received after it were counted on top of these.
    await em.nativeUpdate(PurchasingCostEntry, { receiptId: id, ...scope }, { receiptId: null, voidedAt: new Date() })
    await em.nativeDelete(PurchasingReceiptLine, { receiptId: id, ...scope })
    await em.nativeDelete(PurchasingReceipt, { id, ...scope })
  } else {
    const saved = await em.findOneOrFail(PurchasingReceipt, { id, ...scope })
    saved.canceledAt = receipt.canceledAt ? new Date(receipt.canceledAt) : null
    saved.updatedAt = new Date()
    for (const entry of await em.find(PurchasingCostEntry, { receiptId: id, ...scope })) entry.voidedAt = saved.canceledAt
  }
  await recalculate(kit, [...(receipt?.lines ?? []), ...(now?.lines ?? [])].map((line) => line.variantId))
}

function checkTracking(kit: Kit, name: string, needs: { lot: boolean; serial: boolean; expiry: boolean } | undefined, line: ReceiptInput['lines'][number]): void {
  if (!needs) return
  const serials = line.serialNumbers ?? []
  if (needs.lot && !line.lotNumber) kit.refuse('purchasing.errors.lotNeeded', '{name}: type the lot number.', { name })
  if (needs.expiry && !line.expiresOn) kit.refuse('purchasing.errors.expiryNeeded', '{name}: pick the expiry date.', { name })
  if (needs.serial && (differs(String(serials.length), line.quantity) || new Set(serials).size !== serials.length)) {
    kit.refuse('purchasing.errors.serialsNeeded', '{name}: type a different serial number for each of the {count} pieces.', { name, count: line.quantity })
  }
}

/** Saves what came in, and what it cost. The goods go on the shelf after this is saved. */
export async function writeReceipt(kit: Kit, input: ReceiptInput): Promise<string> {
  const { em, scope } = kit
  const order = await orderOrRefuse(kit, input.orderId)
  if (!isReceivable(order)) kit.refuse('purchasing.errors.notReceivable', 'This purchase order is not waiting for goods.')

  const byId = new Map(order.lines.map((line) => [line.id, line]))
  const arrived = new Map<string, string>()
  const variantIds = order.lines.flatMap((line) => (line.variantId ? [line.variantId] : []))
  const [tracking, stock] = await Promise.all([readTracking(em.fork(), scope, variantIds), stockOnHand(em.fork(), scope, variantIds)])
  for (const line of input.lines) {
    const ordered = byId.get(line.orderLineId)
    if (!ordered?.variantId) {
      kit.refuse('purchasing.errors.lineNotFound', 'This order was changed by someone else. Reload the page and try again.', undefined, 409)
      return ''
    }
    const total = plus(arrived.get(ordered.id) ?? '0', line.quantity)
    arrived.set(ordered.id, total)
    const left = minus(ordered.quantity, ordered.received)
    if (isAbove(total, left)) {
      kit.refuse('purchasing.errors.tooMany', '{name}: {left} still have to come in. If the supplier sent more, raise the quantity on the order first.', { name: ordered.name, left })
    }
    checkTracking(kit, ordered.name, tracking.find((entry) => entry.variant_id === ordered.variantId), line)
  }

  const costs = landedCosts(order.lines.filter((line) => line.variantId), order.shipping, order.exchangeRate)
  const id = crypto.randomUUID()
  const createdAt = new Date()
  em.persist(em.create(PurchasingReceipt, {
    id, ...scope, orderId: order.id, number: await nextNumber(em, scope, 'receipt'), warehouseId: input.warehouseId, locationId: input.locationId,
    note: input.note ?? null, createdBy: kit.userId, createdAt, updatedAt: createdAt,
  }))
  const perProduct = new Map<string, Array<{ quantity: string; unitCost: string }>>()
  for (const line of input.lines) {
    const ordered = byId.get(line.orderLineId) as Order['lines'][number]
    const variantId = ordered.variantId as string
    const unitCost = costs.get(ordered.id) as string
    em.persist(em.create(PurchasingReceiptLine, {
      ...scope, receiptId: id, orderLineId: ordered.id, variantId, quantity: line.quantity, unitCost,
      lotNumber: line.lotNumber ?? null, expiresOn: line.expiresOn ?? null, serialNumbers: line.serialNumbers?.length ? line.serialNumbers : null,
    }))
    perProduct.set(variantId, [...(perProduct.get(variantId) ?? []), { quantity: line.quantity, unitCost }])
  }
  // One step per product, so two lines of the same product do not count each other as old stock.
  for (const [variantId, parts] of perProduct) {
    const quantity = parts.reduce((total, part) => plus(total, part.quantity), '0')
    em.persist(em.create(PurchasingCostEntry, {
      ...scope, variantId, kind: 'receipt', receiptId: id, quantity,
      unitCost: weightedCost(parts), stockBefore: stock.get(variantId) ?? '0', averageAfter: '0', createdBy: kit.userId, createdAt,
    }))
  }
  await recalculate(kit, perProduct.keys())
  return id
}

/** What the "Receive goods" form needs: warehouses with their shelves, and what to ask for each product. */
export async function readReceivingNeeds(ctx: Resolver, scope: Scope, variantIds: string[]): Promise<ReceivingNeeds> {
  const em = ctx.resolve<EntityManager>('em').fork()
  const [shelves, tracking] = await Promise.all([
    em.execute<Array<{ warehouse_id: string; warehouse: string; is_primary: boolean; id: string; code: string }>>(
      `select w.id as warehouse_id, w.name as warehouse, w.is_primary, l.id, l.code
       from wms_warehouses w join wms_warehouse_locations l on l.warehouse_id = w.id and l.is_active and l.deleted_at is null
       where w.tenant_id = ? and w.organization_id = ? and w.is_active and w.deleted_at is null
       order by w.is_primary desc, w.name, l.code`,
      [scope.tenantId, scope.organizationId],
    ),
    readTracking(em.fork(), scope, variantIds),
  ])
  const places = new Map<string, ReceivingNeeds['places'][number]>()
  for (const shelf of shelves) {
    const place = places.get(shelf.warehouse_id) ?? { warehouseId: shelf.warehouse_id, warehouse: shelf.warehouse, isPrimary: shelf.is_primary, locations: [] }
    place.locations.push({ id: shelf.id, code: shelf.code })
    places.set(shelf.warehouse_id, place)
  }
  return {
    places: [...places.values()],
    tracking: Object.fromEntries(tracking.map((entry) => [entry.variant_id, { lot: entry.lot, serial: entry.serial, expiry: entry.expiry }])),
    usual: Object.fromEntries(tracking.flatMap((entry) => (entry.warehouse_id && entry.location_id ? [[entry.variant_id, { warehouseId: entry.warehouse_id, locationId: entry.location_id }]] : []))),
  }
}
