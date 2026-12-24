import type { ModuleInfo } from '@open-mercato/shared/modules/registry'

export const metadata: ModuleInfo = {
  name: 'stock_shipping',
  title: 'Stock on shipping',
  version: '0.1.0',
  description: 'Reduces inventory when goods ship, and restores it when a shipment is deleted or canceled.',
  author: 'Flexmatica',
  requires: ['sales', 'wms'],
}
