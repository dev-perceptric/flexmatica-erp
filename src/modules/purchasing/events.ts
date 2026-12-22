import { createModuleEvents } from '@open-mercato/shared/modules/events'

const events = [
  { id: 'purchasing.supplier.created', label: 'Supplier added', entity: 'supplier', category: 'crud' },
  { id: 'purchasing.supplier.updated', label: 'Supplier changed', entity: 'supplier', category: 'crud' },
  { id: 'purchasing.supplier.deleted', label: 'Supplier deleted', entity: 'supplier', category: 'crud' },
  { id: 'purchasing.order.created', label: 'Purchase order made', entity: 'order', category: 'crud' },
  { id: 'purchasing.order.updated', label: 'Purchase order changed', entity: 'order', category: 'crud' },
  { id: 'purchasing.order.deleted', label: 'Purchase order deleted', entity: 'order', category: 'crud' },
  { id: 'purchasing.receipt.created', label: 'Goods received', entity: 'receipt', category: 'crud' },
  { id: 'purchasing.receipt.canceled', label: 'Receipt canceled', entity: 'receipt', category: 'crud' },
  { id: 'purchasing.bill.created', label: 'Supplier bill added', entity: 'bill', category: 'crud' },
  { id: 'purchasing.bill.updated', label: 'Supplier bill changed or paid', entity: 'bill', category: 'crud' },
  { id: 'purchasing.bill.deleted', label: 'Supplier bill removed', entity: 'bill', category: 'crud' },
] as const

export const eventsConfig = createModuleEvents({ moduleId: 'purchasing', events })

export const emitPurchasingEvent = eventsConfig.emit

export default eventsConfig
