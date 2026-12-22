import type { Page } from '../../lib/lists'

export const ORDER_STATUSES = ['draft', 'ordered', 'partly_received', 'received', 'closed', 'canceled'] as const
/** Part received and received are worked out from the receipts. The rest is saved on the order. */
export type OrderProgress = (typeof ORDER_STATUSES)[number]

export const BILL_STATUSES = ['unpaid', 'partly_paid', 'overdue', 'paid', 'canceled'] as const
export type BillStatus = (typeof BILL_STATUSES)[number]

export type CustomValues = Record<string, unknown>

export type Supplier = {
  id: string
  name: string
  contactName: string | null
  email: string | null
  phone: string | null
  address: string | null
  taxId: string | null
  paymentDetails: string | null
  notes: string | null
  currencyCode: string | null
  paymentTermsDays: number
  isActive: boolean
  updatedAt: string | null
  custom: CustomValues
}

export type SupplierSummary = Omit<Supplier, 'address' | 'taxId' | 'paymentDetails' | 'notes'> & {
  openOrders: number
  /** In the company's own currency. */
  owed: string
}
export type SupplierList = Page<SupplierSummary> & { baseCurrency: string | null }

export type OrderLine = {
  id: string
  position: number
  variantId: string | null
  name: string
  sku: string | null
  quantity: string
  unitCost: string
  taxRate: string
  received: string
  billed: string
}

export type Order = {
  id: string
  number: string
  supplierId: string
  supplierName: string
  status: OrderProgress
  currencyCode: string
  exchangeRate: string
  expectedOn: string | null
  subtotal: string
  shipping: string
  tax: string
  total: string
  note: string | null
  orderedAt: string | null
  createdAt: string | null
  updatedAt: string | null
  shippingBilled: boolean
  lines: OrderLine[]
  custom: CustomValues
}

export type OrderSummary = Pick<Order, 'id' | 'number' | 'supplierId' | 'supplierName' | 'status' | 'currencyCode' | 'expectedOn' | 'total' | 'orderedAt' | 'createdAt' | 'updatedAt' | 'custom'> & {
  late: boolean
}
export type OrderList = Page<OrderSummary>

export type ReceiptLine = {
  id: string
  orderLineId: string
  variantId: string
  quantity: string
  unitCost: string
  lotNumber: string | null
  expiresOn: string | null
  serialNumbers: string[] | null
}

export type Receipt = {
  id: string
  orderId: string
  number: string
  warehouseId: string
  locationId: string
  note: string | null
  createdBy: string | null
  createdAt: string | null
  canceledAt: string | null
  updatedAt: string | null
  lines: ReceiptLine[]
}

export type ReceiptView = Receipt & { place: string | null }

export type BillLine = {
  id: string
  orderLineId: string | null
  kind: 'item' | 'shipping'
  position: number
  name: string
  quantity: string
  unitCost: string
  taxRate: string
}

export type BillPayment = { id: string; amount: string; paidOn: string; reference: string | null; createdBy: string | null; createdAt: string | null }

export type Bill = {
  id: string
  number: string
  supplierId: string
  supplierName: string
  supplierReference: string | null
  orderId: string | null
  currencyCode: string
  exchangeRate: string
  billedOn: string
  dueOn: string
  subtotal: string
  tax: string
  total: string
  paid: string
  note: string | null
  createdBy: string | null
  createdAt: string | null
  canceledAt: string | null
  updatedAt: string | null
  lines: BillLine[]
  payments: BillPayment[]
}

export type BillSummary = Pick<Bill, 'id' | 'number' | 'supplierId' | 'supplierName' | 'supplierReference' | 'orderId' | 'currencyCode' | 'billedOn' | 'dueOn' | 'total' | 'paid' | 'updatedAt'> & {
  status: BillStatus
  due: string
  orderNumber: string | null
}
export type BillList = Page<BillSummary>
export type BillView = Bill & { status: BillStatus; due: string; orderNumber: string | null }

/** Everything the purchase order page shows. */
export type OrderView = {
  order: Order
  /** The company's own currency, for the note about the exchange rate. */
  baseCurrency: string | null
  receipts: ReceiptView[]
  /** Null when this person may not see bills. */
  bills: BillSummary[] | null
  /** Printed on the order. */
  supplier: Pick<Supplier, 'contactName' | 'email' | 'phone' | 'address' | 'taxId'>
  buyer: { businessName: string; address: string; taxId: string }
}

export type ProductChoice = {
  variantId: string
  name: string
  sku: string | null
  onHand: string | null
  taxRate: string | null
  /** What this supplier charged last time, in the currency of that order. */
  lastCost: { amount: string; currency: string } | null
}

export type Place = { warehouseId: string; warehouse: string; isPrimary: boolean; locations: Array<{ id: string; code: string }> }
export type ReceivingNeeds = {
  places: Place[]
  /** What must be typed in for each product, by variant. */
  tracking: Record<string, { lot: boolean; serial: boolean; expiry: boolean }>
  /** The shelf each product is kept on now. */
  usual: Record<string, { warehouseId: string; locationId: string }>
}

export type ProductCost = {
  variantId: string
  average: string | null
  currency: string | null
  entries: Array<{ id: string; kind: 'receipt' | 'set'; quantity: string; unitCost: string; average: string; at: string; receiptNumber: string | null; orderId: string | null; canceled: boolean }>
}

export type CostSummary = {
  /** The product variant. */
  id: string
  name: string
  sku: string | null
  onHand: string
  /** Null until goods were received or a cost was typed in. */
  average: string | null
  /** What the stock is worth, or null without a cost. */
  value: string | null
}
export type CostList = Page<CostSummary> & { currency: string | null }
