import type { EntityManager } from '@mikro-orm/postgresql'
import { escapeLikePattern } from '@open-mercato/shared/lib/db/escapeLikePattern'
import { Currency } from '@open-mercato/core/modules/currencies/data/entities'
import type { Resolver, Scope } from '../../../lib/commandScope'
import type { ProductChoice } from '../types'
import { productName } from './orders'
import { baseCurrencyOf, currentRate } from '../../../lib/currency'

const MOST = 20

type Row = { id: string; title: string; name: string | null; sku: string | null; tax_rate: string | null; on_hand: string | null; cost: string | null; currency: string | null }

/** Products to put on a purchase order. The ones this supplier delivered before come first. */
export async function findProducts(ctx: Resolver, scope: Scope, { search, supplierId }: { search?: string; supplierId?: string }): Promise<ProductChoice[]> {
  const term = search ? `%${escapeLikePattern(search)}%` : null
  const rows = await ctx.resolve<EntityManager>('em').fork().execute<Row[]>(
    `select v.id, p.title, v.name, v.sku, coalesce(v.tax_rate, p.tax_rate)::text as tax_rate, b.on_hand::text, last.unit_cost::text as cost, last.currency_code as currency
     from catalog_product_variants v
     join catalog_products p on p.id = v.product_id and p.deleted_at is null
     left join lateral (select sum(b.quantity_on_hand) as on_hand from wms_inventory_balances b
       where b.catalog_variant_id = v.id and b.tenant_id = v.tenant_id and b.organization_id = v.organization_id and b.deleted_at is null) b on true
     left join lateral (select l.unit_cost, o.currency_code from purchasing_order_lines l
       join purchasing_orders o on o.id = l.order_id and o.deleted_at is null and o.status not in ('draft', 'canceled')
       where l.variant_id = v.id and l.tenant_id = v.tenant_id and l.organization_id = v.organization_id and o.supplier_id = ?
       order by o.ordered_at desc limit 1) last on true
     where v.tenant_id = ? and v.organization_id = ? and v.deleted_at is null and v.is_active and p.is_active
       ${term ? 'and (p.title ilike ? or v.name ilike ? or v.sku ilike ? or v.barcode ilike ?)' : ''}
     order by (last.unit_cost is null), lower(p.title), v.name limit ${MOST}`,
    [supplierId ?? null, scope.tenantId, scope.organizationId, ...(term ? [term, term, term, term] : [])],
  )
  return rows.map((row) => ({
    variantId: row.id,
    name: productName(row.title, row.name),
    sku: row.sku,
    onHand: row.on_hand,
    taxRate: row.tax_rate,
    lastCost: row.cost && row.currency ? { amount: row.cost, currency: row.currency } : null,
  }))
}

export type CurrencyChoices = { base: string | null; items: Array<{ code: string; name: string; rate: string | null }> }

export async function readCurrencies(ctx: Resolver, scope: Scope): Promise<CurrencyChoices> {
  const [base, currencies] = await Promise.all([
    baseCurrencyOf(ctx, scope),
    ctx.resolve<EntityManager>('em').fork().find(Currency, { ...scope, isActive: true, deletedAt: null }, { orderBy: { code: 'asc' } }),
  ])
  const items = await Promise.all(currencies.map(async ({ code, name }) => ({ code, name, rate: base ? await currentRate(ctx, scope, code, base) : null })))
  return { base, items }
}
