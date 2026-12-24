import type { ModuleInfo } from '@open-mercato/shared/modules/registry'

export const metadata: ModuleInfo = {
  name: 'purchasing',
  title: 'Purchasing',
  version: '0.1.0',
  description: 'Suppliers, purchase orders, receiving, supplier bills and product costs.',
  author: 'Flexmatica',
  requires: ['catalog', 'wms', 'currencies', 'stock_shipping'],
}
