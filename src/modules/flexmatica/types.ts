import type { InvoiceSettings, SharedInvoice } from '../invoicing/types'
import type { Part } from './lib/parts'

export type PartsView = { parts: Part[]; companyName: string }

export const SETUP_STEPS = ['company', 'place', 'product', 'customer', 'team', 'sale'] as const
export type SetupStep = (typeof SETUP_STEPS)[number]
export type SetupView = { hidden: boolean; steps: Array<{ id: SetupStep; done: boolean }> }

export type SetupProduct = {
  productId: string
  variantId: string | null
  name: string
  sku: string | null
  /** For one piece, before tax. */
  price: { amount: string; currency: string } | null
  taxRate: string | null
  onHand: string | null
}
/** The sale made on the setup page, and how far it is. */
export type SetupSale = {
  orderId: string
  number: string
  customer: string | null
  currency: string
  total: string
  due: string
  lines: Array<{ id: string; name: string | null; quantity: string; onHand: string | null }>
  isShipped: boolean
  invoice: { id: string; number: string } | null
  isPaid: boolean
}
/** Everything the setup page shows. The lists hold the newest records only. */
export type SetupGuide = Pick<SetupView, 'steps'> & {
  /** False for a company without order statuses, taxes and other standard lists. */
  isPrepared: boolean
  scope: { organizationId: string; tenantId: string }
  userId: string
  canEmail: boolean
  company: InvoiceSettings & { companyName: string }
  currencies: { base: string | null; isFixed: boolean; items: Array<{ id: string; code: string; name: string }> }
  place: { warehouse: { id: string; name: string } | null; shelf: { id: string; code: string } | null }
  products: SetupProduct[]
  customers: Array<{ id: string; name: string }>
  team: Array<{ id: string; name: string }>
  sale: SetupSale | null
}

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
