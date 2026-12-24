import { LockMode, type EntityManager } from '@mikro-orm/postgresql'
import { recomputeOrderPaymentTotals } from '@open-mercato/core/modules/sales/commands/payments'
import { SalesOrder, SalesPaymentAllocation } from '@open-mercato/core/modules/sales/data/entities'
import type { CommandInterceptor, CommandInterceptorBeforeResult, CommandInterceptorContext } from '@open-mercato/shared/lib/commands/command-interceptor'
import { resolveTranslations } from '@open-mercato/shared/lib/i18n/server'
import { subtractDecimals } from '@open-mercato/shared/lib/decimal'
import { createLogger } from '@open-mercato/shared/lib/logger'
import { emitInvoicingEvent } from '../events'
import { readDetails, withDetails, type Resolver } from '../lib/details'
import { creditableOf } from '../lib/creditNotes'
import { activeCreditNoteNumber, activeInvoiceNumber, canceledAtOf, creditNoteState, isOrderCanceled, ordersOfCreditNote, ordersOfInvoice, ordersOfPayment, standingOf } from '../lib/links'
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
const creditNotes = followOrders(ordersOfCreditNote)

type PaymentLog = { allocations?: Array<{ id?: string; amount?: number; amountExact?: string | null }> }

/**
 * Open Mercato 0.11.0 puts an edited payment back, but not how much of it counts for the order, so the order would
 * still show the new amount as paid.
 */
async function restoreShares(log: LogEntry, context: CommandInterceptorContext): Promise<void> {
  const tenantId = context.auth?.tenantId
  const { allocations } = (log.snapshotBefore ?? {}) as PaymentLog
  if (!log.resourceId || !tenantId || !allocations?.length) return
  const ctx = resolverOf(context)
  const orders = await ordersOfPayment(ctx, log.resourceId, tenantId)
  await ctx.resolve<EntityManager>('em').fork().transactional(async (em) => {
    const locked = await em.find(SalesOrder, { id: { $in: orders.map((order) => order.orderId) }, tenantId }, { lockMode: LockMode.PESSIMISTIC_WRITE, orderBy: { id: 'asc' } })
    for (const { id, amount, amountExact } of allocations) {
      if (id) await em.nativeUpdate(SalesPaymentAllocation, { id, payment: log.resourceId, tenantId }, { amount: amountExact ?? String(amount ?? 0) })
    }
    for (const order of locked) await recomputeOrderPaymentTotals(em, order)
  })
}

const paymentInterceptors = ['create', 'update', 'delete'].map((action): CommandInterceptor => ({
  id: `invoicing.payment-${action}`,
  targetCommand: `sales.payments.${action}`,
  beforeExecute: (input, context) => payments.before(idOf(input), context),
  afterExecute: async (input, result, context) => payments.after((result as { paymentId?: string } | null)?.paymentId ?? idOf(input), context),
  beforeUndo: (undo, context) => payments.before((undo.logEntry as LogEntry).resourceId, context),
  async afterUndo(undo, context) {
    const log = undo.logEntry as LogEntry
    if (action === 'update') await restoreShares(log, context)
    return payments.after(log.resourceId, context)
  },
}))

async function refuse(key: string, fallback: string, number = ''): Promise<CommandInterceptorBeforeResult> {
  const { translate } = await resolveTranslations()
  const message = translate(key, fallback, { number })
  return { ok: false, status: 422, message, body: { error: message } }
}
const refuseCanceled = () => refuse('invoicing.errors.canceled', 'This invoice is canceled, so it can no longer be changed.')
const refuseSecond = (number: string) =>
  refuse('invoicing.errors.alreadyInvoiced', 'This order already has an active invoice, {number}. Cancel it first to issue a new one.', number)

/** An invoice with credit notes cannot go away under them. */
async function refuseIfCredited(ctx: Resolver, invoiceId: string, tenantId: string): Promise<CommandInterceptorBeforeResult | null> {
  const number = await activeCreditNoteNumber(ctx, invoiceId, tenantId)
  return number ? refuse('invoicing.errors.hasCreditNote', 'This invoice has an active credit note, {number}. Cancel the credit note first.', number) : null
}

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
  async beforeUndo(undo, context) {
    const id = (undo.logEntry as LogEntry).resourceId
    const tenantId = context.auth?.tenantId
    const refused = id && tenantId ? await refuseIfCredited(resolverOf(context), id, tenantId) : null
    return refused ?? invoices.before(id, context)
  },
  afterUndo: (undo, context) => invoices.after((undo.logEntry as LogEntry).resourceId, context),
}

const onInvoiceUpdate: CommandInterceptor = {
  id: 'invoicing.invoice-update',
  targetCommand: 'sales.invoices.update',
  async beforeExecute(input, context) {
    const id = idOf(input)
    const tenantId = context.auth?.tenantId
    if (!id || !tenantId) return
    const ctx = resolverOf(context)
    if (await canceledAtOf(ctx, id, tenantId)) return refuseCanceled()
    if (readDetails((input as InvoiceInput).metadata).canceledAt) return (await refuseIfCredited(ctx, id, tenantId)) ?? undefined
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
  async beforeExecute(input, context) {
    const id = idOf(input)
    const tenantId = context.auth?.tenantId
    if (id && tenantId) return (await refuseIfCredited(resolverOf(context), id, tenantId)) ?? undefined
  },
  afterExecute: async (input, _result, context) => invoices.after(idOf(input), context),
}

/** Checks that a credit note does not take off more than there is. */
async function checkCredit(ctx: Resolver, invoiceId: string, gross: unknown, followsOrder: boolean, tenantId: string): Promise<CommandInterceptorBeforeResult | null> {
  const standing = await standingOf(ctx, invoiceId, tenantId)
  if (!standing) return null
  if (standing.canceled) return refuseCanceled()
  const limit = followsOrder ? (creditableOf(standing)?.gross ?? '0') : standing.left.gross
  const amount = typeof gross === 'string' || typeof gross === 'number' ? gross : 0
  return subtractDecimals(amount, limit).gte(0.005)
    ? refuse('invoicing.errors.creditTooHigh', 'The credit note exceeds the remaining creditable amount of invoice {number}.', standing.number)
    : null
}

const onCreditNoteCreate: CommandInterceptor = {
  id: 'invoicing.credit-note-create',
  targetCommand: 'sales.credit_memos.create',
  async beforeExecute(raw, context) {
    const input = (raw ?? {}) as { invoiceId?: string; grandTotalGrossAmount?: unknown; metadata?: Record<string, unknown> | null }
    const tenantId = context.auth?.tenantId
    if (!input.invoiceId || !tenantId) return
    const { followsOrder = false } = readDetails(input.metadata)
    return (await checkCredit(resolverOf(context), input.invoiceId, input.grandTotalGrossAmount, followsOrder, tenantId)) ?? undefined
  },
  afterExecute: async (_input, result, context) => creditNotes.after((result as { creditMemoId?: string } | null)?.creditMemoId, context),
  beforeUndo: (undo, context) => creditNotes.before((undo.logEntry as LogEntry).resourceId, context),
  afterUndo: (undo, context) => creditNotes.after((undo.logEntry as LogEntry).resourceId, context),
}

const onCreditNoteUpdate: CommandInterceptor = {
  id: 'invoicing.credit-note-update',
  targetCommand: 'sales.credit_memos.update',
  async beforeExecute(input, context) {
    const id = idOf(input)
    const tenantId = context.auth?.tenantId
    if (!id || !tenantId) return
    const state = await creditNoteState(resolverOf(context), id, tenantId)
    if (state?.canceledAt) return refuse('invoicing.errors.creditNoteCanceled', 'This credit note is canceled, so it can no longer be changed.')
    return creditNotes.before(id, context)
  },
  afterExecute: async (input, _result, context) => creditNotes.after(idOf(input), context),
  // Undoing a cancel takes the amount off again, so it needs the same check as a new credit note.
  async beforeUndo(undo, context) {
    const id = (undo.logEntry as LogEntry).resourceId
    const tenantId = context.auth?.tenantId
    if (!id || !tenantId) return
    const ctx = resolverOf(context)
    const state = await creditNoteState(ctx, id, tenantId)
    const refused = state?.canceledAt && state.invoiceId
      ? await checkCredit(ctx, state.invoiceId, state.gross, state.followsOrder, tenantId)
      : null
    return refused ?? creditNotes.before(id, context)
  },
  afterUndo: (undo, context) => creditNotes.after((undo.logEntry as LogEntry).resourceId, context),
}

const onCreditNoteDelete: CommandInterceptor = {
  id: 'invoicing.credit-note-delete',
  targetCommand: 'sales.credit_memos.delete',
  beforeExecute: (input, context) => creditNotes.before(idOf(input), context),
  afterExecute: async (input, _result, context) => creditNotes.after(idOf(input), context),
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

export const interceptors: CommandInterceptor[] = [...paymentInterceptors, onInvoiceCreate, onInvoiceUpdate, onInvoiceDelete, onCreditNoteCreate, onCreditNoteUpdate, onCreditNoteDelete, onOrderDelete]
