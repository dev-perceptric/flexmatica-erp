import type { CommandInterceptor, CommandInterceptorBeforeResult, CommandInterceptorContext } from '@open-mercato/shared/lib/commands/command-interceptor'
import { resolveTranslations } from '@open-mercato/shared/lib/i18n/server'
import { createLogger } from '@open-mercato/shared/lib/logger'
import { emitInvoicingEvent } from '../events'
import { readDetails, withDetails, type Resolver } from '../lib/details'
import { activeInvoiceNumber, canceledAtOf, isOrderCanceled, ordersOfInvoice, ordersOfPayment } from '../lib/links'
import { syncOrderInvoices, type OrderRef } from '../lib/sync'

const logger = createLogger('invoicing')

type LogEntry = { resourceId?: string | null; snapshotBefore?: unknown; snapshotAfter?: unknown }
type InvoiceInput = { orderId?: string; metadata?: Record<string, unknown> | null; lines?: Array<{ orderLineId?: string; lineNumber?: number }> }
type FindOrders = (ctx: Resolver, id: string, tenantId: string) => Promise<OrderRef[]>

const resolverOf = (context: CommandInterceptorContext): Resolver => ({
  resolve: <T = unknown>(name: string) => context.container.resolve<T>(name),
})

/** What this module kept with an invoice at the time a change was logged. */
const detailsIn = (snapshot: unknown) =>
  readDetails((snapshot as { invoice?: { metadata?: Record<string, unknown> | null } } | null | undefined)?.invoice?.metadata)

function idOf(input: unknown): string | null {
  const { id, body, query } = (input ?? {}) as { id?: unknown; body?: { id?: unknown }; query?: { id?: unknown } }
  const found = id ?? body?.id ?? query?.id
  return typeof found === 'string' ? found : null
}

/** Updates balances right away. If that fails, a background job tries again. */
async function syncAll(orders: OrderRef[], ctx: Resolver): Promise<void> {
  const unique = new Map(orders.map((order) => [order.orderId, order]))
  for (const order of unique.values()) {
    try {
      await syncOrderInvoices(order, ctx)
    } catch (err) {
      logger.error('Invoice balances did not follow the change, trying again in the background', { orderId: order.orderId, err })
      await emitInvoicingEvent('invoicing.order.sync_requested', order, { persistent: true })
    }
  }
}

/** Updates the orders a record belonged to before the change and the ones it belongs to after it. */
function followOrders(find: FindOrders) {
  const before = async (id: string | null | undefined, context: CommandInterceptorContext): Promise<CommandInterceptorBeforeResult | void> => {
    const tenantId = context.auth?.tenantId
    if (id && tenantId) return { ok: true, metadata: { orders: await find(resolverOf(context), id, tenantId) } }
  }
  const after = async (id: string | null | undefined, context: CommandInterceptorContext): Promise<void> => {
    const tenantId = context.auth?.tenantId
    const ctx = resolverOf(context)
    const known = (context.metadata?.orders ?? []) as OrderRef[]
    const now = id && tenantId ? await find(ctx, id, tenantId) : []
    await syncAll([...known, ...now], ctx)
  }
  return { before, after }
}

const payments = followOrders(ordersOfPayment)
const invoices = followOrders(ordersOfInvoice)

const paymentInterceptors = ['create', 'update', 'delete'].map((action): CommandInterceptor => ({
  id: `invoicing.payment-${action}`,
  targetCommand: `sales.payments.${action}`,
  beforeExecute: (input, context) => payments.before(idOf(input), context),
  afterExecute: async (input, result, context) => payments.after((result as { paymentId?: string } | null)?.paymentId ?? idOf(input), context),
  beforeUndo: (undo, context) => payments.before((undo.logEntry as LogEntry).resourceId, context),
  afterUndo: (undo, context) => payments.after((undo.logEntry as LogEntry).resourceId, context),
}))

async function refuse(key: string, fallback: string, number = ''): Promise<CommandInterceptorBeforeResult> {
  const { translate } = await resolveTranslations()
  const message = translate(key, fallback, { number })
  return { ok: false, status: 422, message, body: { error: message } }
}
const refuseCanceled = () => refuse('invoicing.errors.canceled', 'This invoice is canceled, so it can no longer be changed.')
const refuseSecond = (number: string) =>
  refuse('invoicing.errors.alreadyInvoiced', 'This order already has an active invoice, {number}. Cancel it first to make a new one.', number)

// These checks live here and not in the screen's own code, so "Redo" in the history follows them too.
const onInvoiceCreate: CommandInterceptor = {
  id: 'invoicing.invoice-create',
  targetCommand: 'sales.invoices.create',
  async beforeExecute(raw, context) {
    const input = (raw ?? {}) as InvoiceInput
    const tenantId = context.auth?.tenantId
    if (!input.orderId || !tenantId) return
    if (readDetails(input.metadata).wholeOrder) {
      const ctx = resolverOf(context)
      if (await isOrderCanceled(ctx, input.orderId, tenantId)) {
        return refuse('invoicing.errors.orderCanceled', 'This order is canceled, so it cannot be invoiced.')
      }
      const number = await activeInvoiceNumber(ctx, input.orderId, tenantId)
      if (number) return refuseSecond(number)
    }
    const orderLines = Object.fromEntries(
      (input.lines ?? []).flatMap((line, index) => (line.orderLineId ? [[String(line.lineNumber ?? index + 1), line.orderLineId]] : [])),
    )
    return { ok: true, modifiedInput: { metadata: withDetails(input.metadata, { orderId: input.orderId, orderLines }) } }
  },
  afterExecute: async (_input, result, context) => invoices.after((result as { invoiceId?: string } | null)?.invoiceId, context),
  beforeUndo: (undo, context) => invoices.before((undo.logEntry as LogEntry).resourceId, context),
  afterUndo: (undo, context) => invoices.after((undo.logEntry as LogEntry).resourceId, context),
}

const onInvoiceUpdate: CommandInterceptor = {
  id: 'invoicing.invoice-update',
  targetCommand: 'sales.invoices.update',
  async beforeExecute(input, context) {
    const id = idOf(input)
    const tenantId = context.auth?.tenantId
    if (id && tenantId && await canceledAtOf(resolverOf(context), id, tenantId)) return refuseCanceled()
  },
  afterExecute: async (input, _result, context) => invoices.after(idOf(input), context),
  // Undo puts all saved details back, so undoing an older edit would also bring a canceled invoice back.
  async beforeUndo(undo, context) {
    const { resourceId, snapshotBefore, snapshotAfter } = undo.logEntry as LogEntry
    const tenantId = context.auth?.tenantId
    if (!resourceId || !tenantId) return
    const ctx = resolverOf(context)
    const canceledAt = await canceledAtOf(ctx, resourceId, tenantId)
    if (canceledAt) {
      if (canceledAt !== detailsIn(snapshotAfter).canceledAt) return refuseCanceled()
      const { orderId, wholeOrder } = detailsIn(snapshotBefore)
      const number = orderId && wholeOrder ? await activeInvoiceNumber(ctx, orderId, tenantId, resourceId) : null
      if (number) return refuseSecond(number)
    }
    return invoices.before(resourceId, context)
  },
  afterUndo: (undo, context) => invoices.after((undo.logEntry as LogEntry).resourceId, context),
}

const onInvoiceDelete: CommandInterceptor = {
  id: 'invoicing.invoice-delete',
  targetCommand: 'sales.invoices.delete',
  afterExecute: async (input, _result, context) => invoices.after(idOf(input), context),
}

// Open Mercato deletes an order's payments with it, which would leave its invoice with a wrong balance.
const onOrderDelete: CommandInterceptor = {
  id: 'invoicing.order-delete',
  targetCommand: 'sales.orders.delete',
  async beforeExecute(input, context) {
    const orderId = idOf(input)
    const tenantId = context.auth?.tenantId
    if (!orderId || !tenantId) return
    const number = await activeInvoiceNumber(resolverOf(context), orderId, tenantId)
    if (number) return refuse('invoicing.errors.orderHasInvoice', 'This order has an active invoice, {number}. Cancel the invoice before you delete the order.', number)
  },
}

export const interceptors: CommandInterceptor[] = [...paymentInterceptors, onInvoiceCreate, onInvoiceUpdate, onInvoiceDelete, onOrderDelete]
