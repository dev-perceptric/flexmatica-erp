import type { EntityManager } from '@mikro-orm/postgresql'
import { resolveDictionaryEntryValue } from '@open-mercato/core/modules/sales/lib/dictionaries'
import type { CommandInterceptor, CommandInterceptorBeforeResult, CommandInterceptorContext } from '@open-mercato/shared/lib/commands/command-interceptor'
import { decimalToString, isDecimalInput, maxDecimal, multiplyDecimals, sumDecimals } from '@open-mercato/shared/lib/decimal'
import { resolveTranslations } from '@open-mercato/shared/lib/i18n/server'
import type { Resolver } from '../../../lib/commandScope'
import { hasLeftWarehouse, isMore, toNumber } from '../../stock_shipping/lib/rules'
import { findOrder, REFUSALS, standingOf, type OrderFacts } from '../lib/gate'

/** The statuses that mean an order goes ahead. */
const AHEAD = ['approved', 'confirmed', 'in_fulfillment', 'fulfilled', 'completed']

const resolverOf = (context: CommandInterceptorContext): Resolver => ({ resolve: <T = unknown>(name: string) => context.container.resolve<T>(name) })

async function refuse({ key, fallback }: { key: string; fallback: string }): Promise<CommandInterceptorBeforeResult> {
  const { translate } = await resolveTranslations()
  const message = translate(key, fallback)
  return { ok: false, status: 422, message, body: { error: message } }
}

async function statusOf(ctx: Resolver, tenantId: string, statusEntryId: string | null | undefined): Promise<string | null> {
  return statusEntryId ? resolveDictionaryEntryValue(ctx.resolve<EntityManager>('em').fork(), statusEntryId, { tenantId }) : null
}

type Plan = {
  /** Whether this change lets the order go ahead. Always, when left out. */
  goesAhead?: (current: string | null, ctx: Resolver, tenantId: string) => Promise<boolean>
  /** The order as this change leaves it. */
  becomes?: (order: OrderFacts) => OrderFacts
}

/** The order is looked up in the whole tenant. Whether this user may touch it is for the command itself to say. */
async function refuseIfUnapproved(orderId: string | null | undefined, context: CommandInterceptorContext, { goesAhead = async () => true, becomes = (order) => order }: Plan = {}) {
  const tenantId = context.auth?.tenantId
  if (!orderId || !tenantId) return
  const ctx = resolverOf(context)
  const order = await findOrder(ctx, { tenantId, organizationIds: undefined }, 'sales_order', orderId)
  if (!order || !(await goesAhead(order.status, ctx, tenantId))) return
  if (!(await standingOf(ctx, order, becomes(order))).isClear) return refuse(REFUSALS.sales_order)
}

type Line = { quantity?: unknown; unitPriceGross?: unknown; unitPriceNet?: unknown; taxRate?: unknown; totalGrossAmount?: unknown }
type Adjustment = { kind?: unknown; amountNet?: unknown; amountGross?: unknown }
type OrderInput = { id?: string; organizationId?: string; currencyCode?: string; statusEntryId?: string | null; lines?: Line[]; adjustments?: Adjustment[] }

const amountOf = (value: unknown): string => ((typeof value === 'string' || typeof value === 'number') && isDecimalInput(value) ? decimalToString(value) : '0')

/** What the lines and extra charges come to before any discount on the order. Good enough to decide whether someone has to look at it. */
function estimateOf({ lines = [], adjustments = [] }: OrderInput): string {
  const charges = adjustments.filter(({ kind }) => kind !== 'discount' && kind !== 'return').map((entry) => maxDecimal(maxDecimal(amountOf(entry.amountNet), amountOf(entry.amountGross)), 0))
  return decimalToString(sumDecimals([...charges, ...lines.map((line) => {
    const net = multiplyDecimals(amountOf(line.unitPriceNet), 1 + Number(amountOf(line.taxRate)) / 100)
    return maxDecimal(multiplyDecimals(amountOf(line.quantity), maxDecimal(amountOf(line.unitPriceGross), net)), amountOf(line.totalGrossAmount))
  })]))
}

const movesAhead = (statusEntryId: string | null | undefined) => async (current: string | null, ctx: Resolver, tenantId: string): Promise<boolean> => {
  const next = await statusOf(ctx, tenantId, statusEntryId)
  return next !== null && next !== current && AHEAD.includes(next)
}

const onCreate: CommandInterceptor = {
  id: 'approvals.order-create',
  targetCommand: 'sales.orders.create',
  async beforeExecute(raw, context) {
    const input = (raw ?? {}) as OrderInput
    const tenantId = context.auth?.tenantId
    const organizationId = input.organizationId ?? context.selectedOrganizationId
    if (!input.statusEntryId || !tenantId || !organizationId || !input.currencyCode) return
    const ctx = resolverOf(context)
    if (!AHEAD.includes((await statusOf(ctx, tenantId, input.statusEntryId)) ?? '')) return
    const planned = { kind: 'sales_order' as const, id: crypto.randomUUID(), total: estimateOf(input), currencyCode: input.currencyCode, exchangeRate: null }
    if (!(await standingOf(ctx, { tenantId, organizationId }, planned)).isClear) {
      return refuse({ key: 'approvals.errors.draftFirst', fallback: 'This order needs approval first. Save it as a draft, then ask for approval on the order.' })
    }
  },
}

const onUpdate: CommandInterceptor = {
  id: 'approvals.order-update',
  targetCommand: 'sales.orders.update',
  async beforeExecute(raw, context) {
    const input = (raw ?? {}) as OrderInput
    if (!input.statusEntryId) return
    return refuseIfUnapproved(input.id, context, {
      goesAhead: movesAhead(input.statusEntryId),
      becomes: (order) => ({
        ...order,
        currencyCode: input.currencyCode ?? order.currencyCode,
        total: input.lines ? decimalToString(maxDecimal(estimateOf(input), order.total)) : order.total,
      }),
    })
  },
}

type ShipmentInput = { id?: string; statusEntryId?: string | null; documentStatusEntryId?: string | null; items?: Array<{ orderLineId?: string; quantity?: unknown }> }
type SavedShipment = { order_id: string; status: string | null; items: Record<string, string> }

/** An order below the limit can get a shipment, grow, and then leave with that same shipment. */
const onShipmentUpdate: CommandInterceptor = {
  id: 'approvals.shipment-update',
  targetCommand: 'sales.shipments.update',
  async beforeExecute(raw, context) {
    const input = (raw ?? {}) as ShipmentInput
    const tenantId = context.auth?.tenantId
    if (!input.id || !tenantId) return
    const [saved] = await resolverOf(context).resolve<EntityManager>('em').fork().execute<SavedShipment[]>(
      `select s.order_id, s.status, coalesce((select jsonb_object_agg(i.order_line_id, i.quantity) from
         (select order_line_id, sum(quantity)::text as quantity from sales_shipment_items where shipment_id = s.id group by order_line_id) i), '{}') as items
       from sales_shipments s where s.id = ? and s.tenant_id = ? and s.deleted_at is null`,
      [input.id, tenantId],
    )
    if (!saved) return
    return refuseIfUnapproved(saved.order_id, context, {
      goesAhead: async (current, ctx) => {
        if (await movesAhead(input.documentStatusEntryId)(current, ctx, tenantId)) return true
        if (!hasLeftWarehouse(input.statusEntryId === undefined ? saved.status : await statusOf(ctx, tenantId, input.statusEntryId))) return false
        const sends = new Map<string, number>()
        for (const { orderLineId = '', quantity } of input.items ?? []) sends.set(orderLineId, (sends.get(orderLineId) ?? 0) + toNumber(quantity))
        return !hasLeftWarehouse(saved.status) || [...sends].some(([lineId, quantity]) => isMore(quantity, toNumber(saved.items[lineId])))
      },
    })
  },
}

/** A payment can carry a new status for its order. Money that comes in is always fine by itself. */
const whenPaymentMovesOrder = (targetCommand: string): CommandInterceptor => ({
  id: `approvals.${targetCommand}`,
  targetCommand,
  async beforeExecute(raw, context) {
    const input = (raw ?? {}) as { id?: string; orderId?: string; documentStatusEntryId?: string | null }
    const tenantId = context.auth?.tenantId
    if (!input.documentStatusEntryId || !tenantId) return
    const orderIds = new Set(input.orderId ? [input.orderId] : [])
    if (input.id) {
      const [saved] = await resolverOf(context).resolve<EntityManager>('em').fork()
        .execute<Array<{ order_id: string | null }>>('select order_id from sales_payments where id = ? and tenant_id = ?', [input.id, tenantId])
      if (saved?.order_id) orderIds.add(saved.order_id)
    }
    for (const orderId of orderIds) {
      const refusal = await refuseIfUnapproved(orderId, context, { goesAhead: movesAhead(input.documentStatusEntryId) })
      if (refusal) return refusal
    }
  },
})

const whenOrderIsUsed = (targetCommand: string): CommandInterceptor => ({
  id: `approvals.${targetCommand}`,
  targetCommand,
  beforeExecute: (raw, context) => refuseIfUnapproved((raw as { orderId?: string } | null)?.orderId, context),
})

export const interceptors: CommandInterceptor[] = [
  onCreate,
  onUpdate,
  onShipmentUpdate,
  whenPaymentMovesOrder('sales.payments.create'),
  whenPaymentMovesOrder('sales.payments.update'),
  whenOrderIsUsed('sales.shipments.create'),
  whenOrderIsUsed('sales.invoices.create'),
]
