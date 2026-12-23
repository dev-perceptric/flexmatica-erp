import type { InvoiceSettings, SharedInvoice } from '../invoicing/types'
import type { Part } from './lib/parts'

export type PartsView = { parts: Part[]; companyName: string }

export const SETUP_STEPS = ['company', 'currency', 'warehouse', 'location', 'product', 'stock', 'customer', 'team', 'order'] as const
export type SetupStep = (typeof SETUP_STEPS)[number]
export type SetupView = { hidden: boolean; steps: Array<{ id: SetupStep; done: boolean }> }

export const PAYMENT_DIRECTIONS = ['received', 'paid'] as const
export type PaymentDirection = (typeof PAYMENT_DIRECTIONS)[number]
export type PaymentSummary = {
  id: string
  direction: PaymentDirection
  day: string
  /** The sales order the customer paid for, or the supplier bill. */
  document: { id: string; number: string } | null
  party: string | null
  method: string | null
  reference: string | null
  amount: string
  /** Given back to the customer later. */
  refunded: string
  currency: string
}

/** What a customer sees of a quote. It leaves out ids and anything meant for the team. */
export type SharedQuote = Pick<SharedInvoice, 'lines' | 'charges'> & {
  seller: Pick<InvoiceSettings, 'businessName' | 'address' | 'taxId'>
  quote: Pick<SharedInvoice['invoice'], 'number' | 'currency' | 'total' | 'linesTotal' | 'tax' | 'billTo'> & { validUntil: string | null }
  state: 'open' | 'expired' | 'closed'
}
