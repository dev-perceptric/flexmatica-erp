import { timingSafeEqual } from 'node:crypto'
import { hashAuthToken } from '@open-mercato/core/modules/auth/lib/tokenHash'
import type { InvoiceDocument, SharedInvoice } from '../types'

/** Signed with the server's secret, so nobody can guess it, and the same each time, so older emails keep working. */
const signatureOf = (invoiceId: string) => hashAuthToken(`invoicing:shared-invoice:${invoiceId}`)

export const sharePathOf = (invoiceId: string) => `/invoice/${invoiceId}/${signatureOf(invoiceId)}`

export function isShareLink(invoiceId: string, signature: string): boolean {
  const expected = Buffer.from(signatureOf(invoiceId))
  const given = Buffer.from(signature)
  return expected.length === given.length && timingSafeEqual(expected, given)
}

export function toShared({ invoice, lines, charges, order, seller }: InvoiceDocument): SharedInvoice {
  const { number, status, issueDate, dueDate, currency, total, credited, paid, due, billTo, note, linesTotal, tax } = invoice
  return {
    invoice: { number, status, issueDate, dueDate, currency, total, credited, paid, due, billTo, note, linesTotal, tax },
    lines,
    charges,
    order: { number: order.number },
    seller,
  }
}
