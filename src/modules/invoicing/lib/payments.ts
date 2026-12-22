import { toDecimal, type DecimalInput } from '@open-mercato/shared/lib/decimal'

// The same list as in Open Mercato's payment commands. Importing those files here would register the commands twice.
const DID_NOT_HAPPEN = new Set(['failed', 'canceled', 'cancelled'])

/** Open Mercato leaves these payments out of what an order has been paid, so invoices do too. */
export const countsAsPaid = (payment: { status?: string | null }) => !DID_NOT_HAPPEN.has((payment.status ?? '').trim().toLowerCase())

/** What came in on a payment: the captured amount when there is one, or else the amount itself. */
export function paidOn(payment: { amount: DecimalInput; capturedAmount?: DecimalInput | null }) {
  const captured = toDecimal(payment.capturedAmount ?? 0)
  return captured.gt(0) ? captured : toDecimal(payment.amount)
}
