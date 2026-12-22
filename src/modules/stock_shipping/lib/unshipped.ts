import type { QueryEngine } from '@open-mercato/shared/lib/query/types'
import { E } from '@/.mercato/generated/entities.ids.generated'
import { hasLeftWarehouse, toNumber, unshippedByLine, type OrderLine, type ShippedItem } from './rules'
import { readAll, type Resolver, type Scope, type Shipment } from './sales'

async function withoutShipped<T extends OrderLine>(ctx: Resolver, lines: T[], scope: Scope): Promise<T[]> {
  if (!lines.length) return lines
  const items = await readAll<{ order_line_id: string; shipment_id: string; quantity: string | number }>(
    ctx, E.sales.sales_shipment_item, scope, { order_line_id: { $in: lines.map((line) => line.id) } }, ['id', 'order_line_id', 'shipment_id', 'quantity'],
  )
  const shipments = items.length
    ? await readAll<Shipment>(ctx, E.sales.sales_shipment, scope, { id: { $in: [...new Set(items.map((item) => item.shipment_id))] } }, ['id', 'status'])
    : []
  const left = new Set(shipments.filter((entry) => hasLeftWarehouse(entry.status)).map((entry) => entry.id))
  const shipped: ShippedItem[] = items
    .filter((item) => left.has(item.shipment_id))
    .map((item) => ({ orderLineId: item.order_line_id, quantity: toNumber(item.quantity) }))
  const unshipped = unshippedByLine(lines, shipped)
  return lines.map((line) => ({ ...line, quantity: unshipped.get(line.id) ?? 0 }))
}

/**
 * Open Mercato holds stock for the full ordered quantity, even for goods that already shipped. Its hold functions
 * read order lines through the query service, so this gives them lines with only the quantity still to ship.
 */
export function unshippedOnly(ctx: Resolver, scope: Scope): Resolver {
  const engine = ctx.resolve<QueryEngine>('queryEngine')
  const query = async (entity: string, options: { fields?: string[] } & Record<string, unknown>) => {
    const readsQuantity = entity === E.sales.sales_order_line && options.fields?.includes('quantity')
    if (!readsQuantity) return engine.query(entity as never, options as never)
    const result = await engine.query<OrderLine>(entity as never, { ...options, fields: [...(options.fields ?? []), 'normalized_quantity'] } as never)
    return { ...result, items: await withoutShipped(ctx, result.items, scope) }
  }
  return {
    resolve: <T = unknown>(name: string): T => (name === 'queryEngine' ? ({ query } as T) : ctx.resolve<T>(name)),
  }
}
