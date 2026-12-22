import type { QueryEngine } from '@open-mercato/shared/lib/query/types'
import { E } from '@/.mercato/generated/entities.ids.generated'
import { hasLeftWarehouse, toNumber, type OrderLine, type ShippedItem } from './rules'

export type Scope = { tenantId: string; organizationId: string }
export type Resolver = { resolve: <T = unknown>(name: string) => T }

export type Shipment = {
  id: string
  order_id: string
  status?: string | null
  shipment_number?: string | null
}

export type Order = { id: string; status?: string | null; order_number?: string | null }

const PAGE_SIZE = 500

/** Reads sales records through the shared query service, always inside one company. */
export async function readAll<T>(
  ctx: Resolver,
  entity: string,
  scope: Scope,
  filters: Record<string, unknown>,
  fields: string[],
): Promise<T[]> {
  const queryEngine = ctx.resolve<QueryEngine>('queryEngine')
  const rows: T[] = []
  for (let page = 1; ; page += 1) {
    const { items } = await queryEngine.query<T>(entity as never, {
      ...scope,
      filters: filters as never,
      fields: fields as never,
      sort: [{ field: 'id', dir: 'asc' as never }],
      page: { page, pageSize: PAGE_SIZE },
    })
    rows.push(...items)
    if (items.length < PAGE_SIZE) return rows
  }
}

export async function readShipment(ctx: Resolver, id: string, scope: Scope): Promise<Shipment | null> {
  const rows = await readAll<Shipment>(ctx, E.sales.sales_shipment, scope, { id: { $eq: id } }, ['id', 'order_id', 'status', 'shipment_number'])
  return rows[0] ?? null
}

export async function readOrder(ctx: Resolver, id: string, scope: Scope): Promise<Order | null> {
  const rows = await readAll<Order>(ctx, E.sales.sales_order, scope, { id: { $eq: id } }, ['id', 'status', 'order_number'])
  return rows[0] ?? null
}

export async function readOrderLines(ctx: Resolver, orderId: string, scope: Scope): Promise<OrderLine[]> {
  return readAll<OrderLine>(ctx, E.sales.sales_order_line, scope, { order_id: { $eq: orderId } }, ['id', 'kind', 'product_variant_id', 'quantity', 'normalized_quantity'])
}

export async function readShipmentItems(ctx: Resolver, shipmentIds: string[], scope: Scope): Promise<ShippedItem[]> {
  if (!shipmentIds.length) return []
  const rows = await readAll<{ order_line_id: string; quantity: string | number }>(
    ctx, E.sales.sales_shipment_item, scope, { shipment_id: { $in: shipmentIds } }, ['id', 'order_line_id', 'quantity'],
  )
  return rows.map((row) => ({ orderLineId: row.order_line_id, quantity: toNumber(row.quantity) }))
}

/** Everything on this order that has already left the warehouse. */
export async function readShippedItems(ctx: Resolver, orderId: string, scope: Scope): Promise<ShippedItem[]> {
  const shipments = await readAll<Shipment>(ctx, E.sales.sales_shipment, scope, { order_id: { $eq: orderId } }, ['id', 'order_id', 'status'])
  return readShipmentItems(ctx, shipments.filter((entry) => hasLeftWarehouse(entry.status)).map((entry) => entry.id), scope)
}
