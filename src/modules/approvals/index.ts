import type { ModuleInfo } from '@open-mercato/shared/modules/registry'

export const metadata: ModuleInfo = {
  name: 'approvals',
  title: 'Approvals',
  version: '0.1.0',
  description: 'Holds sales and purchase orders above an amount until someone approves them.',
  author: 'Flexmatica',
  requires: ['sales', 'purchasing', 'stock_shipping', 'currencies', 'notifications'],
}
