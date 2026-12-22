import type { Kit } from '../../../lib/documentCommands'
import type { Resolver, Scope } from '../../../lib/commandScope'
import type { EntityManager } from '@mikro-orm/postgresql'
import { PurchasingCostEntry } from '../data/entities'
import { escapeLikePattern } from '@open-mercato/shared/lib/db/escapeLikePattern'
import type { CostList, ProductCost } from '../types'
import { averagesOf } from './average'
import { productName } from './orders'
import { baseCurrencyOf } from '../../../lib/currency'
import { readPage } from '../../../lib/lists'

const stepsOf = (em: EntityManager, scope: Scope, variantId: string) =>
  em.find(PurchasingCostEntry, { ...scope, variantId }, { orderBy: { createdAt: 'asc', id: 'asc' } })

/** Works the average cost of a product out again, after a step was added, canceled or removed. */
export async function recalculate({ em, scope }: Kit, variantIds: Iterable<string>): Promise<void> {
  for (const variantId of new Set(variantIds)) {
    await em.flush()
    const steps = await stepsOf(em, scope, variantId)
    const averages = averagesOf(steps.map((step) => ({ ...step, voidedAt: step.voidedAt ?? null })))
    for (const step of steps) step.averageAfter = averages.get(step.id) ?? step.averageAfter
  }
}

/** Everything on the shelves of the company, also what is on hold for orders. */
export async function stockOnHand(em: EntityManager, scope: Scope, variantIds: string[]): Promise<Map<string, string>> {
  if (!variantIds.length) return new Map()
  const rows = await em.execute<Array<{ id: string; quantity: string }>>(
    `select catalog_variant_id as id, sum(quantity_on_hand)::text as quantity from wms_inventory_balances
     where tenant_id = ? and organization_id = ? and deleted_at is null and catalog_variant_id in (${variantIds.map(() => '?').join(', ')})
     group by catalog_variant_id`,
    [scope.tenantId, scope.organizationId, ...variantIds],
  )
  return new Map(rows.map((row) => [row.id, row.quantity]))
}

/** The newest step in the average cost of a product. `id` is the step. */
export type CostSnapshot = { id: string; variantId: string; average: string }

export async function loadCost({ em, scope }: Pick<Kit, 'em' | 'scope'>, variantId: string): Promise<CostSnapshot | null> {
  const newest = await em.findOne(PurchasingCostEntry, { ...scope, variantId, voidedAt: null }, { orderBy: { createdAt: 'desc', id: 'desc' } })
  return newest ? { id: newest.id, variantId, average: newest.averageAfter } : null
}

export async function readProductCost(ctx: Resolver, scope: Scope, variantId: string): Promise<ProductCost> {
  const em = ctx.resolve<EntityManager>('em').fork()
  const [rows, currency] = await Promise.all([
    em.execute<Array<{ id: string; kind: 'receipt' | 'set'; quantity: string; unit_cost: string; average_after: string; created_at: string; voided_at: string | null; number: string | null; order_id: string | null }>>(
      `select e.id, e.kind, e.quantity::text, e.unit_cost::text, e.average_after::text, e.created_at, e.voided_at, r.number, r.order_id
       from purchasing_cost_entries e left join purchasing_receipts r on r.id = e.receipt_id
       where e.tenant_id = ? and e.organization_id = ? and e.variant_id = ? order by e.created_at desc, e.id desc limit 100`,
      [scope.tenantId, scope.organizationId, variantId],
    ),
    baseCurrencyOf(ctx, scope),
  ])
  return {
    variantId,
    average: rows.find((row) => !row.voided_at)?.average_after ?? null,
    currency,
    entries: rows.map((row) => ({
      id: row.id,
      kind: row.kind,
      quantity: row.quantity,
      unitCost: row.unit_cost,
      average: row.average_after,
      at: new Date(row.created_at).toISOString(),
      receiptNumber: row.number,
      orderId: row.order_id,
      canceled: Boolean(row.voided_at),
    })),
  }
}

export const COST_SORT = { name: 'lower(x.title)', onHand: 'x.on_hand', average: 'x.average', value: 'x.on_hand * x.average' } as const

export type CostQuery = { search?: string; missing?: boolean; page: number; pageSize: number; sortField: keyof typeof COST_SORT; sortDir: 'asc' | 'desc' }
type CostRow = { id: string; title: string; name: string | null; sku: string | null; on_hand: string; average: string | null; value: string | null }

/** Products of one company with what is on the shelves and what one of them costs on average. */
export async function listCosts(ctx: Resolver, scope: Scope, { search, missing, page, pageSize, sortField, sortDir }: CostQuery): Promise<CostList> {
  const term = search ? `%${escapeLikePattern(search)}%` : null
  const where: Array<[string, ...unknown[]]> = [
    ...(term ? [['(x.title ilike ? or x.name ilike ? or x.sku ilike ?)', term, term, term] as [string, ...unknown[]]] : []),
    ...(missing === undefined ? [] : [[`x.average is ${missing ? '' : 'not '}null`] as [string, ...unknown[]]]),
  ]
  const [rows, currency] = await Promise.all([
    readPage<CostRow>(ctx, { tenantId: scope.tenantId, organizationIds: [scope.organizationId] }, {
      from: `select v.id, v.tenant_id, v.organization_id, p.title, v.name, v.sku, coalesce(b.on_hand, 0) as on_hand, c.average, b.on_hand * c.average as value
        from catalog_product_variants v
        join catalog_products p on p.id = v.product_id and p.deleted_at is null
        left join (select catalog_variant_id, tenant_id, organization_id, sum(quantity_on_hand) as on_hand from wms_inventory_balances where deleted_at is null group by 1, 2, 3) b
          on b.catalog_variant_id = v.id and b.tenant_id = v.tenant_id and b.organization_id = v.organization_id
        left join lateral (select e.average_after as average from purchasing_cost_entries e
          where e.variant_id = v.id and e.tenant_id = v.tenant_id and e.organization_id = v.organization_id and e.voided_at is null
          order by e.created_at desc, e.id desc limit 1) c on true
        where v.deleted_at is null and (v.is_active or b.on_hand <> 0)`,
      where,
      orderBy: `${COST_SORT[sortField]} ${sortDir} nulls last, x.id`,
      page,
      pageSize,
    }),
    baseCurrencyOf(ctx, scope),
  ])
  return {
    ...rows,
    currency,
    items: rows.items.map((row) => ({ id: row.id, name: productName(row.title, row.name), sku: row.sku, onHand: String(row.on_hand), average: row.average, value: row.value })),
  }
}
