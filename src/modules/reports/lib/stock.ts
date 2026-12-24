import type { EntityManager } from '@mikro-orm/postgresql'
import { isPositive, placesOf } from '../../../lib/amounts'
import type { Visit } from '../../../lib/http'
import type { Scope } from '../../../lib/commandScope'
import { RECEIVED } from '../../purchasing/lib/orders'
import type { Column, Report } from '../types'
import { sum, type Ask } from './report'

export type StockGroup = 'product' | 'warehouse'

const nameOf = ({ title, name }: { title: string; name: string | null }): string => (name && name !== title ? `${title}, ${name}` : title)
const query = <Row>({ ctx }: Visit, sql: string, params: unknown[]): Promise<Row[]> => ctx.container.resolve<EntityManager>('em').fork().execute<Row[]>(sql, params)

type ValueRow = { id: string; product_id?: string; title: string; name: string | null; sku: string | null; quantity: string; average: string | null; value: string | null; uncosted: string }

/** What is on the shelves right now, at the average cost. */
export async function stockValueReport({ visit, scope, currency, query: { by } }: Ask<{ by: StockGroup }>): Promise<Report> {
  const { translate } = visit
  const places = placesOf(currency)
  const stock = `select b.catalog_variant_id as variant_id, b.warehouse_id, sum(b.quantity_on_hand) as quantity from wms_inventory_balances b
    where b.tenant_id = ? and b.organization_id = ? and b.deleted_at is null group by 1, 2 having sum(b.quantity_on_hand) <> 0`
  const cost = `left join lateral (select e.average_after as average from purchasing_cost_entries e
    where e.tenant_id = ? and e.organization_id = ? and e.variant_id = s.variant_id and e.voided_at is null order by e.created_at desc, e.id desc limit 1) c on true`
  const mine = [scope.tenantId, scope.organizationId]
  const rows = await query<ValueRow>(visit, by === 'product'
    ? `select v.id, v.product_id, p.title, v.name, v.sku, s.quantity::text, c.average::text, round(s.quantity * c.average, ${places})::text as value, (case when c.average is null then 1 else 0 end)::text as uncosted
       from (select variant_id, sum(quantity) as quantity from (${stock}) w group by 1) s
       join catalog_product_variants v on v.id = s.variant_id join catalog_products p on p.id = v.product_id ${cost}
       order by round(s.quantity * c.average, ${places}) desc nulls last, lower(p.title), v.id`
    : `select w.id, w.name as title, null as name, null as sku, sum(s.quantity)::text as quantity, null as average, round(coalesce(sum(s.quantity * c.average), 0), ${places})::text as value,
         count(*) filter (where c.average is null)::text as uncosted
       from (${stock}) s join wms_warehouses w on w.id = s.warehouse_id ${cost}
       group by w.id, w.name order by 7 desc, lower(w.name), w.id`, [...mine, ...mine])
  const labels = {
    quantity: translate('reports.fields.onHand', 'On hand'),
    value: translate('reports.fields.value', 'Value'),
    uncosted: translate('reports.fields.withoutCost', 'Products without unit cost'),
  }
  const uncosted = sum(rows.map((row) => row.uncosted))
  const columns: Column[] = by === 'product'
    ? [
        { key: 'name', label: translate('reports.fields.product', 'Product'), kind: 'text' },
        { key: 'sku', label: translate('reports.fields.sku', 'SKU'), kind: 'text' },
        { key: 'quantity', label: labels.quantity, kind: 'quantity' },
        { key: 'average', label: translate('reports.fields.averageCost', 'Average cost'), kind: 'unitCost' },
        { key: 'value', label: labels.value, kind: 'money' },
      ]
    : [
        { key: 'name', label: translate('reports.fields.warehouse', 'Warehouse'), kind: 'text' },
        { key: 'quantity', label: labels.quantity, kind: 'quantity' },
        { key: 'uncosted', label: labels.uncosted, kind: 'quantity' },
        { key: 'value', label: labels.value, kind: 'money' },
      ]
  return {
    currency,
    figures: [
      { key: 'value', label: translate('reports.fields.stockValue', 'Inventory value'), kind: 'money', value: sum(rows.map((row) => row.value)) },
      { key: 'quantity', label: labels.quantity, kind: 'quantity', value: sum(rows.map((row) => row.quantity)) },
    ],
    columns,
    rows: rows.map((row) => ({
      id: row.id,
      href: row.product_id ? `/backend/catalog/products/${row.product_id}` : undefined,
      values: { name: nameOf(row), sku: row.sku, quantity: row.quantity, average: row.average, value: row.value, uncosted: row.uncosted },
    })),
    total: rows.length,
    notes: isPositive(uncosted) ? [{
      text: translate('reports.notes.stockNoCost', 'Some products on hand have no unit cost, so they are excluded from the inventory value.'),
      link: { href: '/backend/product-costs', label: translate('reports.notes.addCosts', 'Set unit costs') },
    }] : [],
  }
}

type LowRow = { id: string; product_id: string; title: string; name: string | null; sku: string | null; available: string; incoming: string; reorder_point: string; safety_stock: string; short: string }

/** Products at or below the reorder point someone set, all warehouses together. The emptiest shelves come first. */
export function lowStock(visit: Visit, { tenantId, organizationId }: Scope): Promise<LowRow[]> {
  const mine = [tenantId, organizationId]
  const profile = 'select catalog_product_id, catalog_variant_id, reorder_point, safety_stock from wms_product_inventory_profiles where tenant_id = ? and organization_id = ? and deleted_at is null'
  return query<LowRow>(visit, `select x.id, x.product_id, x.title, x.name, x.sku, x.available::text, x.incoming::text, x.reorder_point::text, x.safety_stock::text,
      greatest(x.reorder_point - x.available - x.incoming, 0)::text as short
    from (
      select v.id, v.product_id, p.title, v.name, v.sku, coalesce(own.reorder_point, shared.reorder_point) as reorder_point, coalesce(own.safety_stock, shared.safety_stock) as safety_stock,
        coalesce(b.available, 0) as available, coalesce(o.incoming, 0) as incoming
      from catalog_product_variants v
      join catalog_products p on p.id = v.product_id and p.deleted_at is null and p.is_active
      left join (${profile} and catalog_variant_id is not null) own on own.catalog_variant_id = v.id
      left join (${profile} and catalog_variant_id is null) shared on shared.catalog_product_id = v.product_id
      left join (select catalog_variant_id, sum(quantity_available) as available from wms_inventory_balances
        where tenant_id = ? and organization_id = ? and deleted_at is null group by 1) b on b.catalog_variant_id = v.id
      left join (select l.variant_id, sum(greatest(l.quantity - ${RECEIVED}, 0)) as incoming from purchasing_order_lines l
        join purchasing_orders o on o.id = l.order_id and o.status = 'ordered' and o.deleted_at is null
        where l.tenant_id = ? and l.organization_id = ? group by 1) o on o.variant_id = v.id
      where v.tenant_id = ? and v.organization_id = ? and v.deleted_at is null and v.is_active
    ) x where x.reorder_point > 0 and x.available <= x.reorder_point
    order by x.available / x.reorder_point, lower(x.title), x.id`, [...mine, ...mine, ...mine, ...mine, ...mine])
}

export async function lowStockReport({ visit, scope, currency }: Ask<unknown>): Promise<Report> {
  const { translate } = visit
  const rows = await lowStock(visit, scope)
  const words = {
    out: translate('reports.stock.out', 'Out of stock'),
    covered: translate('reports.stock.covered', 'Covered by open orders'),
    safety: translate('reports.stock.safety', 'Below safety stock'),
    low: translate('reports.stock.low', 'Low stock'),
  }
  const statusOf = (row: LowRow): string => {
    if (!isPositive(row.available)) return words.out
    if (!isPositive(row.short)) return words.covered
    return Number(row.available) <= Number(row.safety_stock) ? words.safety : words.low
  }
  return {
    currency,
    figures: [
      { key: 'count', label: translate('reports.fields.lowProducts', 'Products below reorder point'), kind: 'quantity', value: String(rows.length) },
      { key: 'out', label: words.out, kind: 'quantity', value: String(rows.filter((row) => !isPositive(row.available)).length) },
      { key: 'covered', label: words.covered, kind: 'quantity', value: String(rows.filter((row) => !isPositive(row.short)).length) },
    ],
    columns: [
      { key: 'name', label: translate('reports.fields.product', 'Product'), kind: 'text' },
      { key: 'sku', label: translate('reports.fields.sku', 'SKU'), kind: 'text' },
      { key: 'status', label: translate('reports.fields.status', 'Status'), kind: 'text' },
      { key: 'available', label: translate('reports.fields.available', 'Available'), kind: 'quantity' },
      { key: 'reorderPoint', label: translate('reports.fields.reorderPoint', 'Reorder point'), kind: 'quantity' },
      { key: 'incoming', label: translate('reports.fields.incoming', 'On order'), kind: 'quantity' },
      { key: 'short', label: translate('reports.fields.short', 'Shortfall'), kind: 'quantity' },
    ],
    rows: rows.map((row) => ({
      id: row.id,
      href: `/backend/catalog/products/${row.product_id}`,
      values: { name: nameOf(row), sku: row.sku, status: statusOf(row), available: row.available, reorderPoint: row.reorder_point, incoming: row.incoming, short: row.short },
    })),
    total: rows.length,
    notes: [],
  }
}
