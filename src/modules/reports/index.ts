import type { ModuleInfo } from '@open-mercato/shared/modules/registry'

export const metadata: ModuleInfo = {
  name: 'reports',
  title: 'Reports',
  version: '0.1.0',
  description: 'Sales, profit, stock value, low stock, money owed to you and money you owe.',
  author: 'Flexmatica',
  requires: ['sales', 'catalog', 'wms', 'currencies', 'dashboards', 'invoicing', 'purchasing', 'approvals'],
}
