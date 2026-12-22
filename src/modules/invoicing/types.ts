import type { AddressValue } from '@open-mercato/ui/backend/detail/addressFormat'

export const INVOICE_STATUSES = ['unpaid', 'partly_paid', 'overdue', 'paid', 'canceled'] as const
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
  paid: string
  due: string
  /** What happened to the order after it was invoiced, for an invoice that is still active. */
  orderChange: 'total' | 'canceled' | null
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
  }
  lines: InvoiceLine[]
  charges: Charge[]
  order: { id: string | null; organizationId: string; number: string | null }
  seller: InvoiceSettings
}
