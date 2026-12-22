import type { EntityManager } from '@mikro-orm/postgresql'
import { SalesInvoice, SalesPaymentAllocation } from '@open-mercato/core/modules/sales/data/entities'
import { paymentCountsTowardOrderBalance } from '@open-mercato/core/modules/sales/commands/payments'
import { emitCrudSideEffects } from '@open-mercato/shared/lib/commands/helpers'
import { invalidateCrudCache } from '@open-mercato/shared/lib/crud/cache'
import type { DataEngine } from '@open-mercato/shared/lib/data/engine'
import { decimalToString, decimalsEqual, divideDecimals, isZeroDecimal, multiplyDecimals, sumDecimals, toDecimal } from '@open-mercato/shared/lib/decimal'
import { E } from '@/.mercato/generated/entities.ids.generated'
import { shareReceived } from './balance'
import { readDetails, type Resolver, type Scope } from './details'
import { tieToOrder } from './links'

export type OrderRef = Scope & { orderId: string }

/** The part of a payment that was not refunded. A refund counts evenly against everything the payment was for. */
function keptAmount({ amount, payment }: SalesPaymentAllocation) {
  if (isZeroDecimal(payment.refundedAmount) || isZeroDecimal(payment.amount)) return toDecimal(amount)
  return toDecimal(amount).minus(divideDecimals(multiplyDecimals(amount, payment.refundedAmount), payment.amount))
}

/**
 * Makes every invoice of an order show what has been paid and what is still due, going by the payments as they are
 * saved now. Running it again changes nothing.
 */
export async function syncOrderInvoices({ orderId, tenantId, organizationId }: OrderRef, ctx: Resolver): Promise<void> {
  const scope: Scope = { tenantId, organizationId }
  const em = ctx.resolve<EntityManager>('em').fork()

  const changed = await em.transactional(async (tx) => {
    // The lock makes payments saved at the same moment wait for each other, so no older total is saved last.
    const [order] = await tx.execute<Array<{ paid: string; refunded: string }>>(
      `select paid_total_amount::text as paid, refunded_total_amount::text as refunded from sales_orders
       where id = ? and tenant_id = ? and organization_id = ? for no key update`,
      [orderId, tenantId, organizationId],
    )
    if (!order) return []
    await tieToOrder(tx, { orderId, tenantId, organizationId })
    const invoices = await tx.find(
      SalesInvoice,
      { order: orderId, ...scope, deletedAt: null },
      { orderBy: [{ issueDate: 'asc' }, { createdAt: 'asc' }, { id: 'asc' }] },
    )
    if (!invoices.length) return []

    const allocations = await tx.find(
      SalesPaymentAllocation,
      { invoice: { $in: invoices.map((invoice) => invoice.id) }, ...scope },
      { populate: ['payment'] },
    )
    const counted = allocations.filter(({ payment }) => !payment.deletedAt && paymentCountsTowardOrderBalance(payment))
    const active = invoices.filter((invoice) => !readDetails(invoice.metadata).canceledAt)
    const owed = active.map((invoice) => ({
      id: invoice.id,
      total: invoice.grandTotalGrossAmount,
      tied: decimalToString(sumDecimals(counted.filter((entry) => entry.invoice?.id === invoice.id).map(keptAmount))),
    }))
    const balances = shareReceived(owed, decimalToString(toDecimal(order.paid).minus(order.refunded)))

    return invoices.filter((invoice) => {
      const { paid, due } = balances.get(invoice.id) ?? { paid: '0', due: '0' }
      if (decimalsEqual(invoice.paidTotalAmount, paid) && decimalsEqual(invoice.outstandingAmount, due)) return false
      invoice.paidTotalAmount = paid
      invoice.outstandingAmount = due
      return true
    })
  })

  if (!changed.length) return
  const dataEngine = ctx.resolve<DataEngine>('dataEngine')
  for (const invoice of changed) {
    const identifiers = { id: invoice.id, ...scope }
    await emitCrudSideEffects({
      dataEngine,
      action: 'updated',
      entity: invoice,
      identifiers,
      events: { module: 'sales', entity: 'invoice', persistent: true, buildPayload: (event) => ({ ...event.identifiers }) },
      indexer: { entityType: E.sales.sales_invoice },
    })
    await invalidateCrudCache(ctx as Parameters<typeof invalidateCrudCache>[0], 'sales.invoice', identifiers, tenantId, 'updated')
  }
  await dataEngine.flushOrmEntityChanges()
}
