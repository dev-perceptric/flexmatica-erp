import type { CommandInterceptor, CommandInterceptorBeforeResult, CommandInterceptorContext } from '@open-mercato/shared/lib/commands/command-interceptor'
import { resolveTranslations } from '@open-mercato/shared/lib/i18n/server'
import { createLogger } from '@open-mercato/shared/lib/logger'
import { emitInvoicingEvent } from '../events'
import { readDetails, withDetails, type Resolver } from '../lib/details'
import { activeInvoiceNumber, linkToOrder, ordersOfInvoice, ordersOfPayment } from '../lib/links'
import { syncOrderInvoices, type OrderRef } from '../lib/sync'

const logger = createLogger('invoicing')

type LogEntry = { resourceId?: string | null; tenantId?: string | null; snapshotBefore?: unknown }
type InvoiceSnapshot = { invoice?: { id: string; metadata?: Record<string, unknown> | null } }
type InvoiceInput = { orderId?: string; metadata?: Record<string, unknown> | null; lines?: Array<{ orderLineId?: string; lineNumber?: number }> }
type FindOrders = (ctx: Resolver, id: string, tenantId: string) => Promise<OrderRef[]>

const resolverOf = (context: CommandInterceptorContext): Resolver => ({
  resolve: <T = unknown>(name: string) => context.container.resolve<T>(name),
})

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

const onInvoiceCreate: CommandInterceptor = {
  id: 'invoicing.invoice-create',
  targetCommand: 'sales.invoices.create',
  async beforeExecute(raw) {
    const input = (raw ?? {}) as InvoiceInput
    if (!input.orderId) return
    const orderLines = Object.fromEntries(
      (input.lines ?? []).flatMap((line, index) => (line.orderLineId ? [[String(line.lineNumber ?? index + 1), line.orderLineId]] : [])),
    )
    return { ok: true, modifiedInput: { metadata: withDetails(input.metadata, { orderId: input.orderId, orderLines }) } }
  },
  async afterExecute(_input, result, context) {
    const invoiceId = (result as { invoiceId?: string } | null)?.invoiceId
    const tenantId = context.auth?.tenantId
    if (!invoiceId || !tenantId) return
    await linkToOrder(resolverOf(context), invoiceId, tenantId)
    await invoices.after(invoiceId, context)
  },
  beforeUndo: (undo, context) => invoices.before((undo.logEntry as LogEntry).resourceId, context),
  afterUndo: (undo, context) => invoices.after((undo.logEntry as LogEntry).resourceId, context),
}

/** Undoing a cancel brings an invoice back. That is refused when the order has a newer one. */
async function beforeInvoiceReturns(undo: { logEntry: unknown }, context: CommandInterceptorContext): Promise<CommandInterceptorBeforeResult | void> {
  const log = undo.logEntry as LogEntry
  const saved = (log.snapshotBefore as InvoiceSnapshot | null)?.invoice
  const { orderId, wholeOrder, canceledAt } = readDetails(saved?.metadata)
  const tenantId = context.auth?.tenantId
  if (saved && orderId && wholeOrder && !canceledAt && tenantId) {
    const number = await activeInvoiceNumber(resolverOf(context), orderId, tenantId, saved.id)
    if (number) return refuse('invoicing.errors.alreadyInvoiced', 'This order already has an active invoice, {number}. Cancel it first to make a new one.', number)
  }
  return invoices.before(log.resourceId, context)
}

const onInvoiceUpdate: CommandInterceptor = {
  id: 'invoicing.invoice-update',
  targetCommand: 'sales.invoices.update',
  afterExecute: async (input, _result, context) => invoices.after(idOf(input), context),
  beforeUndo: beforeInvoiceReturns,
  afterUndo: (undo, context) => invoices.after((undo.logEntry as LogEntry).resourceId, context),
}

const onInvoiceDelete: CommandInterceptor = {
  id: 'invoicing.invoice-delete',
  targetCommand: 'sales.invoices.delete',
  afterExecute: async (input, _result, context) => invoices.after(idOf(input), context),
}

async function refuse(key: string, fallback: string, number: string): Promise<CommandInterceptorBeforeResult> {
  const { translate } = await resolveTranslations()
  const message = translate(key, fallback, { number })
  return { ok: false, status: 422, message, body: { error: message } }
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
