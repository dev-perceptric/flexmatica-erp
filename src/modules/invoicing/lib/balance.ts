import { decimalToString, maxDecimal, minDecimal, toDecimal } from '@open-mercato/shared/lib/decimal'

export type OwedInvoice = {
  id: string
  total: string
  /** Paid with a payment that names this invoice. */
  tied: string
}
export type Balance = { paid: string; due: string }

/**
 * Shares the money received on an order among its invoices. Payments tied to an invoice count there first, and the
 * rest fills the invoices in the order given. What is left over stays on the order.
 */
export function shareReceived(invoices: OwedInvoice[], received: string): Map<string, Balance> {
  let left = maxDecimal(received, 0)
  const paid = invoices.map((invoice) => {
    const part = minDecimal(maxDecimal(invoice.tied, 0), invoice.total, left)
    left = left.minus(part)
    return part
  })
  return new Map(invoices.map((invoice, index) => {
    const extra = minDecimal(toDecimal(invoice.total).minus(paid[index]), left)
    left = left.minus(extra)
    const sum = paid[index].plus(extra)
    return [invoice.id, { paid: decimalToString(sum), due: decimalToString(toDecimal(invoice.total).minus(sum)) }]
  }))
}
