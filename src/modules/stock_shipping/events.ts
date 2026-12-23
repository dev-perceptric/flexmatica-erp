import { createModuleEvents } from '@open-mercato/shared/modules/events'

const events = [
  { id: 'stock_shipping.shipment.sync_requested', label: 'Shipment stock sync requested', entity: 'shipment', category: 'system' },
] as const

export const eventsConfig = createModuleEvents({ moduleId: 'stock_shipping', events })

export const emitStockShippingEvent = eventsConfig.emit

export default eventsConfig
