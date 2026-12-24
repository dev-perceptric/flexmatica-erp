import type { ModuleInfo } from '@open-mercato/shared/modules/registry'

export const metadata: ModuleInfo = {
  name: 'flexmatica',
  title: 'Flexmatica',
  version: '0.1.0',
  description: 'The menu, additional modules, setup guide, payments and the quote page.',
  author: 'Flexmatica',
  requires: ['sales', 'catalog', 'customers', 'wms', 'configs', 'invoicing', 'purchasing'],
}
