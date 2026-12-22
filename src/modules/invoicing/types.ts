import type { AddressValue } from '@open-mercato/ui/backend/detail/addressFormat'

export const INVOICE_STATUSES = ['unpaid', 'partly_paid', 'overdue', 'paid', 'credited', 'canceled'] as const
export type InvoiceStatus = (typeof INVOICE_STATUSES)[number]

export type BillTo = { name: string | null; contact: string | null; email: string | null; address: AddressValue | null }

/** Shipping, a discount or another amount added to the order as a whole. Discounts are negative. */
export type Charge = { kind: string; label: string | null; amount: string }

export type InvoiceSettings = {
  businessName: string
  address: string
  taxId: string
  paymentTermsDays: number
  paymentInstructions: string
}

/** Amounts are exact decimal strings. Dates without a time are `YYYY-MM-DD`. */
export type InvoiceSummary = {
  id: string
  number: string
  status: InvoiceStatus
  orderId: string | null
  orderNumber: string | null
  customerName: string | null
  issueDate: string | null
  dueDate: string | null
  currency: string
  total: string
  /** Taken off by credit notes that still count. */
  credited: string
  paid: string
  due: string
  /** What the order comes to now compared to this invoice and its credit notes, for an invoice that is still active. */
  orderChange: 'lower' | 'higher' | 'canceled' | null
  updatedAt: string
}

/** The company name tells people which company's settings they are changing. */
export type InvoiceSettingsPage = InvoiceSettings & { companyName: string }

export type InvoiceList = { items: InvoiceSummary[]; total: number; page: number; pageSize: number; totalPages: number }

export type InvoiceLine = {
  id: string
  name: string | null
  sku: string | null
  description: string | null
  quantity: string
  unit: string | null
  unitPrice: string
  discount: string
  taxRate: string
  amount: string
}

export type InvoiceDocument = {
  invoice: Omit<InvoiceSummary, 'customerName' | 'orderId' | 'orderNumber'> & {
    billTo: BillTo
    note: string | null
    linesTotal: string
    tax: string
    /** How much a new credit note would take off, when the order comes to less than this invoice. */
    creditable: string | null
    /** Paid by the customer above what the order comes to. */
    refundDue: string | null
    sentAt: string | null
  }
  lines: InvoiceLine[]
  charges: Charge[]
  creditNotes: CreditNoteSummary[]
  order: { id: string | null; organizationId: string; number: string | null }
  seller: InvoiceSettings
  /** The page the customer can open without signing in. */
  sharePath: string
}

export type CreditNoteSummary = {
  id: string
  number: string
  canceled: boolean
  invoiceId: string | null
  invoiceNumber: string | null
  orderId: string | null
  orderNumber: string | null
  customerName: string | null
  issueDate: string | null
  currency: string
  total: string
  updatedAt: string
}

export type CreditNoteList = { items: CreditNoteSummary[]; total: number; page: number; pageSize: number; totalPages: number }

export type CreditNoteDocument = {
  creditNote: CreditNoteSummary & { billTo: BillTo; note: string | null; linesTotal: string; tax: string }
  lines: InvoiceLine[]
  seller: InvoiceSettings
}

/** What a customer sees. It leaves out ids and anything meant for the team. */
export type SharedInvoice = Pick<InvoiceDocument, 'lines' | 'charges' | 'seller'> & {
  invoice: Pick<InvoiceDocument['invoice'], 'number' | 'status' | 'issueDate' | 'dueDate' | 'currency' | 'total' | 'credited' | 'paid' | 'due' | 'billTo' | 'note' | 'linesTotal' | 'tax'>
  order: { number: string | null }
}
