import { createModuleEvents } from '@open-mercato/shared/modules/events'

const events = [
  { id: 'invoicing.order.sync_requested', label: 'Invoice balances sync requested', entity: 'order', category: 'system' },
] as const

export const eventsConfig = createModuleEvents({ moduleId: 'invoicing', events })

export const emitInvoicingEvent = eventsConfig.emit

export default eventsConfig
