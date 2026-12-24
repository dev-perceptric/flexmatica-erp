import type { EntityManager } from '@mikro-orm/postgresql'
import { SalesPayment } from '@open-mercato/core/modules/sales/data/entities'
import type { CommandBus, CommandExecuteResult, CommandRuntimeContext } from '@open-mercato/shared/lib/commands'
import { CrudHttpError } from '@open-mercato/shared/lib/crud/errors'
import { addDecimals, decimalToString, minDecimal, subtractDecimals, toDecimal } from '@open-mercato/shared/lib/decimal'
import { withOrderLock } from '../../../lib/orderLock'
import type { Visit } from '../../../lib/http'
import { countsAsPaid, paidOn } from './payments'
import { readInvoice } from './read'

/** Records money paid back to the customer, on the newest payments first. It never records more than they overpaid. */
export async function recordRefund(
  { invoiceId, amount, reach, translate }: Pick<Visit, 'reach' | 'translate'> & { invoiceId: string; amount: string },
  ctx: CommandRuntimeContext,
): Promise<CommandExecuteResult<unknown>> {
  const missing = () => new CrudHttpError(404, { error: translate('invoicing.errors.notFound', 'We could not find this invoice.') })
  const first = await readInvoice(ctx.container, reach, invoiceId)
  if (!first?.order.id) throw missing()
  const { id: orderId, organizationId } = { ...first.order, id: first.order.id }
  const scope = { tenantId: reach.tenantId, organizationId }

  // Payments have no lock of their own in Open Mercato, so two clicks at once must wait for each other here.
  return withOrderLock(ctx.container, `invoicing:refund:${orderId}`, async () => {
    const current = await readInvoice(ctx.container, reach, invoiceId)
    if (!current) throw missing()
    if (!current.invoice.refundDue || subtractDecimals(amount, current.invoice.refundDue).gte(0.005)) {
      throw new CrudHttpError(422, { error: translate('invoicing.errors.refundTooHigh', 'The refund exceeds the customer’s overpayment.') })
    }
    const payments = (await ctx.container.resolve<EntityManager>('em').fork().find(
      SalesPayment,
      { order: orderId, ...scope, deletedAt: null },
      { orderBy: { receivedAt: 'desc nulls last', createdAt: 'desc' } },
    )).filter(countsAsPaid)

    let left = toDecimal(amount)
    let saved: CommandExecuteResult<unknown> | null = null
    for (const payment of payments) {
      const part = minDecimal(left, subtractDecimals(paidOn(payment), payment.refundedAmount))
      if (part.lte(0)) continue
      saved = await ctx.container.resolve<CommandBus>('commandBus').execute('sales.payments.update', {
        input: { id: payment.id, orderId, ...scope, refundedAmount: decimalToString(addDecimals(payment.refundedAmount, part)) },
        ctx: { ...ctx, selectedOrganizationId: organizationId },
      })
      left = left.minus(part)
      if (left.lte(0)) break
    }
    if (!saved) throw new CrudHttpError(422, { error: translate('invoicing.errors.noPaymentToRefund', 'There is no payment on this order to refund.') })
    return saved
  })
}
