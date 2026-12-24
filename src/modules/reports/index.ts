import type { ModuleInfo } from '@open-mercato/shared/modules/registry'

export const metadata: ModuleInfo = {
  name: 'reports',
  title: 'Reports',
  version: '0.1.0',
  description: 'Sales, gross profit, inventory valuation, reorder report, accounts receivable and accounts payable.',
  author: 'Flexmatica',
  requires: ['sales', 'catalog', 'wms', 'currencies', 'dashboards', 'invoicing', 'purchasing', 'approvals'],
}
