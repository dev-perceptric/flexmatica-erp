import type { EntityManager } from '@mikro-orm/postgresql'
import { resolveDictionaryEntryValue } from '@open-mercato/core/modules/sales/lib/dictionaries'
import type { CommandInterceptor, CommandInterceptorBeforeResult, CommandInterceptorContext } from '@open-mercato/shared/lib/commands/command-interceptor'
import { decimalToString, isDecimalInput, maxDecimal, multiplyDecimals, sumDecimals } from '@open-mercato/shared/lib/decimal'
import { resolveTranslations } from '@open-mercato/shared/lib/i18n/server'
import type { Resolver } from '../../../lib/commandScope'
import { findOrder, REFUSALS, standingOf } from '../lib/gate'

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

/** The order is looked up in the whole tenant. Whether this user may touch it is for the command itself to say. */
async function refuseIfUnapproved(orderId: string | undefined, context: CommandInterceptorContext, goesAhead: (current: string | null, ctx: Resolver, tenantId: string) => Promise<boolean> = async () => true) {
  const tenantId = context.auth?.tenantId
  if (!orderId || !tenantId) return
  const ctx = resolverOf(context)
  const order = await findOrder(ctx, { tenantId, organizationIds: undefined }, 'sales_order', orderId)
  if (!order || !(await goesAhead(order.status, ctx, tenantId))) return
  if (!(await standingOf(ctx, order, order)).isClear) return refuse(REFUSALS.sales_order)
}

type Line = { quantity?: unknown; unitPriceGross?: unknown; unitPriceNet?: unknown; taxRate?: unknown; totalGrossAmount?: unknown }
type OrderInput = { id?: string; organizationId?: string; currencyCode?: string; statusEntryId?: string | null; lines?: Line[] }

const amountOf = (value: unknown): string => ((typeof value === 'string' || typeof value === 'number') && isDecimalInput(value) ? decimalToString(value) : '0')

/** What the lines come to before any discount on the order. Good enough to decide whether someone has to look at it. */
function estimateOf(lines: Line[]): string {
  return decimalToString(sumDecimals(lines.map((line) => {
    const net = multiplyDecimals(amountOf(line.unitPriceNet), 1 + Number(amountOf(line.taxRate)) / 100)
    return maxDecimal(multiplyDecimals(amountOf(line.quantity), maxDecimal(amountOf(line.unitPriceGross), net)), amountOf(line.totalGrossAmount))
  })))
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
    const planned = { kind: 'sales_order' as const, id: crypto.randomUUID(), total: estimateOf(input.lines ?? []), currencyCode: input.currencyCode, exchangeRate: null }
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
    return refuseIfUnapproved(input.id, context, async (current, ctx, tenantId) => {
      const next = await statusOf(ctx, tenantId, input.statusEntryId)
      return next !== null && next !== current && AHEAD.includes(next)
    })
  },
}

const whenOrderIsUsed = (targetCommand: string): CommandInterceptor => ({
  id: `approvals.${targetCommand}`,
  targetCommand,
  beforeExecute: (raw, context) => refuseIfUnapproved((raw as { orderId?: string } | null)?.orderId, context),
})

export const interceptors: CommandInterceptor[] = [onCreate, onUpdate, whenOrderIsUsed('sales.shipments.create'), whenOrderIsUsed('sales.invoices.create')]
