import type { EntityManager } from '@mikro-orm/postgresql'
import { decimalToString, maxDecimal, multiplyDecimals } from '@open-mercato/shared/lib/decimal'
import type { RbacService } from '@open-mercato/core/modules/auth/services/rbacService'
import { isAbove } from '../../../lib/amounts'
import type { Approvable, ApprovalGate, ApprovalKind } from '../../../lib/approvalGate'
import type { Resolver, Scope } from '../../../lib/commandScope'
import { baseCurrencyOf, currentRate } from '../../../lib/currency'
import type { Kit } from '../../../lib/documentCommands'
import type { Reach } from '../../../lib/http'
import { ApprovalRequest, ApprovalRules } from '../data/entities'

const managerOf = (ctx: Resolver) => ctx.resolve<EntityManager>('em').fork()

// What this module needs to know about an order. The order itself stays with its own module.
const ORDERS: Record<ApprovalKind, string> = {
  sales_order: `select id, tenant_id, organization_id, order_number as number, grand_total_gross_amount::text as total, currency_code, null as exchange_rate,
    status, null::uuid as created_by, null as party from sales_orders where deleted_at is null`,
  purchase_order: `select id, tenant_id, organization_id, number, total::text, currency_code, exchange_rate::text, status, created_by, supplier_name as party
    from purchasing_orders where deleted_at is null`,
}
/** Both kinds of orders in one list. */
export const ALL_ORDERS = `select 'sales_order' as kind, s.* from (${ORDERS.sales_order}) s union all select 'purchase_order' as kind, p.* from (${ORDERS.purchase_order}) p`

export type OrderFacts = Approvable & Scope & { number: string; status: string | null; createdBy: string | null }

/** An order in one of the companies in `reach`, or null. */
export async function findOrder(ctx: Resolver, reach: Reach, kind: ApprovalKind, id: string): Promise<OrderFacts | null> {
  const [row] = await managerOf(ctx).execute<Array<{ id: string; organization_id: string; number: string; total: string; currency_code: string; exchange_rate: string | null; status: string | null; created_by: string | null }>>(
    `select * from (${ORDERS[kind]}) o where o.id = ? and o.tenant_id = ?`,
    [id, reach.tenantId],
  )
  if (!row || (reach.organizationIds && !reach.organizationIds.includes(row.organization_id))) return null
  return {
    kind, id, tenantId: reach.tenantId, organizationId: row.organization_id, number: row.number, total: row.total,
    currencyCode: row.currency_code, exchangeRate: row.exchange_rate, status: row.status, createdBy: row.created_by,
  }
}

export type Standing = {
  limit: string | null
  limitCurrency: string | null
  /** The highest total someone approved for this order. */
  approvedUpTo: string | null
  /** True when the order can go ahead: it is below the limit, or its total was approved. */
  isClear: boolean
}

/** People type the rate of a purchase order themselves, so a rate below today's doesn't make the order smaller here. */
async function rateOf(ctx: Resolver, scope: Scope, order: Approvable, base: string | null): Promise<string | null> {
  if (!base || base === order.currencyCode) return '1'
  const today = await currentRate(ctx, scope, order.currencyCode, base)
  return order.exchangeRate && today ? decimalToString(maxDecimal(order.exchangeRate, today)) : order.exchangeRate ?? today
}

export async function standingOf(ctx: Resolver, { tenantId, organizationId }: Scope, order: Approvable): Promise<Standing> {
  const scope = { tenantId, organizationId }
  const [rules, limitCurrency, approvals] = await Promise.all([
    managerOf(ctx).findOne(ApprovalRules, { id: scope.organizationId, tenantId: scope.tenantId }),
    baseCurrencyOf(ctx, scope),
    managerOf(ctx).find(ApprovalRequest, { ...scope, kind: order.kind, recordId: order.id, status: 'approved', currencyCode: order.currencyCode }),
  ])
  const approvedUpTo = approvals.reduce<string | null>((highest, { amount }) => (highest === null || isAbove(amount, highest) ? amount : highest), null)
  const limit = (order.kind === 'sales_order' ? rules?.salesLimit : rules?.purchaseLimit) ?? null
  if (limit === null) return { limit, limitCurrency, approvedUpTo, isClear: true }
  const rate = await rateOf(ctx, scope, order, limitCurrency)
  // Without an exchange rate nobody can tell how much this is, so a person has to look at it.
  const isBelow = rate !== null && !isAbove(decimalToString(multiplyDecimals(order.total, rate)), limit)
  return { limit, limitCurrency, approvedUpTo, isClear: isBelow || (approvedUpTo !== null && !isAbove(order.total, approvedUpTo)) }
}

export const mayDecide = (ctx: Resolver, scope: Scope, userId: string | null): Promise<boolean> =>
  userId ? ctx.resolve<RbacService>('rbacService').userHasAllFeatures(userId, ['approvals.decide'], scope) : Promise.resolve(false)

export async function allowsOwn(ctx: Resolver, scope: Scope): Promise<boolean> {
  return (await managerOf(ctx).findOne(ApprovalRules, { id: scope.organizationId, tenantId: scope.tenantId }))?.allowOwn ?? true
}

/** What people read when an order has to wait. */
export const REFUSALS: Record<ApprovalKind, { key: string; fallback: string }> = {
  sales_order: { key: 'approvals.errors.salesNeeded', fallback: 'This order needs approval first. Open the order and ask for it at the top of the page.' },
  purchase_order: { key: 'approvals.errors.purchaseNeeded', fallback: 'This purchase order needs approval first. Ask for it at the top of the page.' },
}

export const approvalGate: ApprovalGate = {
  async beforeNextStep({ ctx, scope, refuse }, order) {
    if (!(await standingOf(ctx, scope, order)).isClear) refuse(REFUSALS[order.kind].key, REFUSALS[order.kind].fallback)
  },
  async beforeRaise(kit: Kit, order) {
    const { ctx, em, scope, userId, accessId, refuse } = kit
    if ((await standingOf(ctx, scope, order)).isClear) return
    const [canDecide, ownIsFine, saved] = await Promise.all([
      mayDecide(ctx, scope, accessId),
      allowsOwn(ctx, scope),
      findOrder(ctx, { tenantId: scope.tenantId, organizationIds: [scope.organizationId] }, order.kind, order.id),
    ])
    if (!canDecide || !(ownIsFine || saved?.createdBy !== userId)) {
      refuse('approvals.errors.raiseNeeded', 'This change brings the total to an amount that needs approval. Ask someone who can approve orders to make it.')
    }
    const now = new Date()
    em.persist(em.create(ApprovalRequest, {
      ...scope, kind: order.kind, recordId: order.id, status: 'approved', amount: order.total, currencyCode: order.currencyCode,
      requestedBy: userId, requestedAt: now, decidedBy: userId, decidedAt: now, updatedAt: now,
    }))
  },
}
