import { CatalogProductVariant } from '@open-mercato/core/modules/catalog/data/entities'
import { escapeLikePattern } from '@open-mercato/shared/lib/db/escapeLikePattern'
import { findOneWithDecryption, findWithDecryption } from '@open-mercato/shared/lib/encryption/find'
import type { Resolver, Scope } from '../../../lib/commandScope'
import { customFieldsOf, type Kit } from '../../../lib/documentCommands'
import type { Reach } from '../../../lib/http'
import { PurchasingBill, PurchasingOrder, PurchasingOrderLine, PurchasingSupplier } from '../data/entities'
import type { OrderInput } from '../data/validators'
import type { Order, OrderLine, OrderList, OrderProgress, OrderSummary } from '../types'
import { differs, isAbove, isPositive, totalsOf } from '../../../lib/amounts'
import { valuesByRecord } from './customValues'
import { iso, readPage } from '../../../lib/lists'
import { moneyFor, nextNumber } from './shared'

export const ORDER_ENTITY = 'purchasing:purchasing_order'

/** What was received and billed on every line of purchase orders, not counting anything canceled. */
export const RECEIVED = `(select coalesce(sum(rl.quantity), 0) from purchasing_receipt_lines rl
  join purchasing_receipts r on r.id = rl.receipt_id and r.canceled_at is null where rl.order_line_id = l.id)`
const BILLED = `(select coalesce(sum(bl.quantity), 0) from purchasing_bill_lines bl
  join purchasing_bills b on b.id = bl.bill_id and b.canceled_at is null and b.deleted_at is null where bl.order_line_id = l.id)`

/** The status people see. An order with goods is received once every product on it is. */
const PROGRESS = `case when o.status <> 'ordered' then o.status else coalesce((
  select case when bool_and(p.received >= p.quantity) then 'received' when bool_or(p.received > 0) then 'partly_received' end
  from (select l.quantity, ${RECEIVED} as received from purchasing_order_lines l where l.order_id = o.id and l.variant_id is not null) p
), 'ordered') end`

type LineState = { id: string; received: string; billed: string }

export async function loadOrder(kit: Kit, id: string): Promise<Order | null> {
  const order = await findOneWithDecryption(kit.em, PurchasingOrder, { id, ...kit.scope, deletedAt: null }, {}, kit.scope)
  if (!order) return null
  const [lines, states, [state], custom] = await Promise.all([
    kit.em.fork().find(PurchasingOrderLine, { orderId: id, ...kit.scope }, { orderBy: { position: 'asc' } }),
    kit.em.fork().execute<LineState[]>(`select l.id, ${RECEIVED}::text as received, ${BILLED}::text as billed from purchasing_order_lines l where l.order_id = ?`, [id]),
    kit.em.fork().execute<Array<{ status: OrderProgress; shipping_billed: boolean }>>(
      `select ${PROGRESS} as status, exists (select 1 from purchasing_bill_lines bl join purchasing_bills b on b.id = bl.bill_id
         where b.order_id = o.id and bl.kind = 'shipping' and b.canceled_at is null and b.deleted_at is null) as shipping_billed
       from purchasing_orders o where o.id = ?`,
      [id],
    ),
    customFieldsOf(kit, ORDER_ENTITY, id),
  ])
  const byId = new Map(states.map((entry) => [entry.id, entry]))
  return {
    id: order.id,
    number: order.number,
    supplierId: order.supplierId,
    supplierName: order.supplierName,
    status: state.status,
    currencyCode: order.currencyCode,
    exchangeRate: order.exchangeRate,
    expectedOn: order.expectedOn ?? null,
    subtotal: order.subtotal,
    shipping: order.shipping,
    tax: order.tax,
    total: order.total,
    note: order.note ?? null,
    orderedAt: iso(order.orderedAt),
    createdAt: iso(order.createdAt),
    updatedAt: iso(order.updatedAt),
    shippingBilled: state.shipping_billed,
    lines: lines.map((line) => ({
      id: line.id,
      position: line.position,
      variantId: line.variantId ?? null,
      name: line.name,
      sku: line.sku ?? null,
      quantity: line.quantity,
      unitCost: line.unitCost,
      taxRate: line.taxRate,
      received: byId.get(line.id)?.received ?? '0',
      billed: byId.get(line.id)?.billed ?? '0',
    })),
    custom,
  }
}

export async function orderOrRefuse(kit: Kit, id: string): Promise<Order> {
  return (await loadOrder(kit, id)) ?? kit.refuse('purchasing.errors.orderNotFound', 'This purchase order no longer exists.', undefined, 404)
}

export const isReceivable = (order: Order): boolean => ['ordered', 'partly_received'].includes(order.status)
/** Ordered and not finished, whatever came in so far. */
export const isPlaced = (order: Order): boolean => ['ordered', 'partly_received', 'received'].includes(order.status)
export const hasReceipts = (order: Order): boolean => order.lines.some((line) => isPositive(line.received))

/** Any bill that still counts, also one without a line of the order on it. */
export async function hasBills({ em, scope }: Kit, orderId: string): Promise<boolean> {
  return (await em.fork().count(PurchasingBill, { orderId, ...scope, canceledAt: null, deletedAt: null })) > 0
}

/** Puts an order in the database exactly as given, or takes it away. Undo uses this too. */
export async function restoreOrder(kit: Kit, id: string, order: Order | null): Promise<void> {
  const { em, scope } = kit
  const saved = await em.findOne(PurchasingOrder, { id, ...scope })
  if (!order) {
    if (saved) saved.deletedAt = new Date()
    return
  }
  const values = {
    number: order.number,
    supplierId: order.supplierId,
    supplierName: order.supplierName,
    status: isPlaced(order) ? 'ordered' as const : order.status as PurchasingOrder['status'],
    currencyCode: order.currencyCode,
    exchangeRate: order.exchangeRate,
    expectedOn: order.expectedOn,
    subtotal: order.subtotal,
    shipping: order.shipping,
    tax: order.tax,
    total: order.total,
    note: order.note,
    orderedAt: order.orderedAt ? new Date(order.orderedAt) : null,
    deletedAt: null,
  }
  if (saved) em.assign(saved, { ...values, updatedAt: new Date() })
  else em.persist(em.create(PurchasingOrder, { id, ...scope, ...values, createdBy: kit.userId, createdAt: new Date(), updatedAt: new Date() }))
  await saveLines(kit, id, order.lines)
}

/** Lines keep their id when they are changed, because receipts and bills point at them. */
async function saveLines({ em, scope }: Kit, orderId: string, lines: OrderLine[]): Promise<void> {
  const saved = await em.find(PurchasingOrderLine, { orderId, ...scope })
  const wanted = new Set(lines.map((line) => line.id))
  for (const line of saved) if (!wanted.has(line.id)) em.remove(line)
  for (const { received: _received, billed: _billed, ...line } of lines) {
    const existing = saved.find((entry) => entry.id === line.id)
    if (existing) em.assign(existing, line)
    else em.persist(em.create(PurchasingOrderLine, { ...line, orderId, ...scope }))
  }
}

type ProductFacts = { name: string; sku: string | null }

/** Names for products the user picked. Refuses products of another company. */
export async function productsOf(kit: Kit, variantIds: string[]): Promise<Map<string, ProductFacts>> {
  const ids = [...new Set(variantIds)]
  if (!ids.length) return new Map()
  const variants = await findWithDecryption(kit.em.fork(), CatalogProductVariant, { id: { $in: ids }, ...kit.scope, deletedAt: null }, { populate: ['product'] }, kit.scope)
  if (variants.length !== ids.length) kit.refuse('purchasing.errors.productNotFound', 'One of these products no longer exists. Remove it and pick it again.')
  return new Map(variants.map((variant) => [variant.id, { name: productName((variant.product as { title: string }).title, variant.name), sku: variant.sku ?? null }]))
}

/** Most products have one version with the same name, which would read twice. */
export function productName(title: string, variant: string | null | undefined): string {
  const extra = variant?.trim()
  return !extra || extra.toLowerCase() === title.trim().toLowerCase() || extra.toLowerCase() === 'default' ? title : `${title} · ${extra}`
}

export async function supplierOrRefuse(kit: Kit, id: string): Promise<PurchasingSupplier> {
  const supplier = await findOneWithDecryption(kit.em.fork(), PurchasingSupplier, { id, ...kit.scope, deletedAt: null }, {}, kit.scope)
  return supplier ?? kit.refuse('purchasing.errors.supplierNotFound', 'This supplier no longer exists. Pick another one.')
}

/** Saves what the person typed. With `before`, it keeps the parts of the order that were already received or billed. */
export async function writeOrder(kit: Kit, id: string, input: OrderInput, before: Order | null): Promise<void> {
  const received = before !== null && hasReceipts(before)
  const billed = before !== null && (await hasBills(kit, before.id))
  const supplier = await supplierOrRefuse(kit, input.supplierId)
  if (!before && !supplier.isActive) kit.refuse('purchasing.errors.supplierInactive', '{name} is inactive. Activate the supplier first.', { name: supplier.name })

  const kept = new Map((before?.lines ?? []).map((line) => [line.id, line]))
  const products = await productsOf(kit, input.lines.flatMap((line) => (line.variantId && kept.get(line.id ?? '')?.variantId !== line.variantId ? [line.variantId] : [])))
  const lines = input.lines.map((line, index): OrderLine => {
    const old = line.id ? kept.get(line.id) : undefined
    if (line.id && !old) return kit.refuse('purchasing.errors.lineNotFound', 'This order was changed by someone else. Reload the page and try again.', undefined, 409)
    if (old) kept.delete(old.id)
    const product = line.variantId ? products.get(line.variantId) ?? old : undefined
    return {
      id: old?.id ?? crypto.randomUUID(),
      position: index + 1,
      variantId: line.variantId ?? null,
      name: product?.name ?? (line.name as string),
      sku: product?.sku ?? null,
      quantity: line.quantity,
      unitCost: line.unitCost,
      taxRate: line.taxRate,
      received: old?.received ?? '0',
      billed: old?.billed ?? '0',
    }
  })

  // What came in or was billed is a fact, so the order can't say something else about it afterwards.
  const usedBy = (line: OrderLine) => isPositive(line.received) || isPositive(line.billed)
  const removed = [...kept.values()].find(usedBy)
  if (removed) kit.refuse('purchasing.errors.lineInUse', '{name} was already received or billed, so it has to stay on the order.', { name: removed.name })
  for (const line of lines) {
    const old = before?.lines.find((entry) => entry.id === line.id)
    if (!old || !usedBy(old)) continue
    if (line.variantId !== old.variantId) kit.refuse('purchasing.errors.lineInUse', '{name} was already received or billed, so it has to stay on the order.', { name: old.name })
    if (isAbove(old.received, line.quantity) || isAbove(old.billed, line.quantity)) {
      kit.refuse('purchasing.errors.belowReceived', '{name}: the quantity can’t be lower than the quantity already received or billed.', { name: old.name })
    }
    if (isPositive(old.received) && differs(line.unitCost, old.unitCost)) {
      kit.refuse('purchasing.errors.costReceived', '{name} was already received at this cost. Cancel the goods receipt first to change it.', { name: old.name })
    }
  }

  const money = await moneyFor(kit, input, before?.currencyCode ?? supplier.currencyCode)
  const locked = received || billed
  if (before && locked) {
    const changed = before.supplierId !== supplier.id || before.currencyCode !== money.currencyCode || differs(before.shipping, input.shipping)
    if (changed) kit.refuse('purchasing.errors.headerInUse', 'The supplier, currency and shipping can’t change after goods were received or billed.')
  }
  await restoreOrder(kit, id, {
    ...(before ?? { id, number: await nextNumber(kit.em, kit.scope, 'order'), status: 'draft', orderedAt: null, createdAt: null, updatedAt: null, shippingBilled: false, custom: {} }),
    supplierId: supplier.id,
    supplierName: supplier.name,
    ...money,
    exchangeRate: locked && before ? before.exchangeRate : money.exchangeRate,
    expectedOn: input.expectedOn ?? null,
    shipping: input.shipping,
    note: input.note ?? null,
    ...totalsOf(lines, input.shipping, money.currencyCode),
    lines,
  })
}

export const ORDER_SORT = { number: 'x.number', supplierName: 'lower(x.supplier_name)', expectedOn: 'x.expected_on', total: 'x.total', createdAt: 'x.created_at' } as const

export type OrderQuery = {
  page: number
  pageSize: number
  search?: string
  status?: OrderProgress
  supplierId?: string
  /** Only orders with goods that still have to come in. */
  awaiting?: boolean
  sortField: keyof typeof ORDER_SORT
  sortDir: 'asc' | 'desc'
}

type OrderRow = {
  id: string
  organization_id: string
  number: string
  supplier_id: string
  supplier_name: string
  progress: OrderProgress
  currency_code: string
  expected_day: string | null
  total_text: string
  ordered_at: string | null
  created_at: string
  updated_at: string
  late: boolean
}

export async function listOrders(ctx: Resolver, reach: Reach, query: OrderQuery): Promise<OrderList> {
  const where: Array<[string, ...unknown[]]> = []
  if (query.status) where.push(['x.progress = ?', query.status])
  if (query.supplierId) where.push(['x.supplier_id = ?', query.supplierId])
  if (query.awaiting) where.push([`x.progress in ('ordered', 'partly_received') and x.has_goods`])
  if (query.search) {
    const term = `%${escapeLikePattern(query.search)}%`
    where.push([`(x.number ilike ? or x.supplier_name ilike ? or exists (
      select 1 from purchasing_order_lines l where l.order_id = x.id and (l.name ilike ? or l.sku ilike ?)))`, term, term, term, term])
  }
  const page = await readPage<OrderRow>(ctx, reach, {
    from: `select o.*, to_char(o.expected_on, 'YYYY-MM-DD') as expected_day, o.total::text as total_text, ${PROGRESS} as progress,
        exists (select 1 from purchasing_order_lines l where l.order_id = o.id and l.variant_id is not null) as has_goods,
        (o.expected_on < current_date and ${PROGRESS} in ('ordered', 'partly_received')) is true as late
      from purchasing_orders o where o.deleted_at is null`,
    where,
    orderBy: `${ORDER_SORT[query.sortField]} ${query.sortDir === 'asc' ? 'asc' : 'desc'} nulls last, x.created_at desc, x.id`,
    page: query.page,
    pageSize: query.pageSize,
  })
  const custom = await valuesByRecord(ctx, reach.tenantId, ORDER_ENTITY, page.items)
  return {
    ...page,
    items: page.items.map((row): OrderSummary => ({
      id: row.id,
      number: row.number,
      supplierId: row.supplier_id,
      supplierName: row.supplier_name,
      status: row.progress,
      currencyCode: row.currency_code,
      expectedOn: row.expected_day,
      total: row.total_text,
      orderedAt: iso(row.ordered_at),
      createdAt: iso(row.created_at),
      updatedAt: iso(row.updated_at),
      late: row.late,
      custom: custom.get(row.id) ?? {},
    })),
  }
}

/** The company a record belongs to, when the user may see it. Everything about the record is then read in that scope. */
export async function scopeOfRecord(ctx: Resolver, reach: Reach, table: 'purchasing_orders' | 'purchasing_bills' | 'purchasing_suppliers' | 'purchasing_receipts', id: string): Promise<Scope | null> {
  const page = await readPage<{ organization_id: string }>(ctx, reach, {
    from: `select * from ${table}${table === 'purchasing_receipts' ? '' : ' where deleted_at is null'}`,
    where: [['x.id = ?', id]],
    orderBy: 'x.id',
    page: 1,
    pageSize: 1,
  })
  return page.items[0] ? { tenantId: reach.tenantId, organizationId: page.items[0].organization_id } : null
}
