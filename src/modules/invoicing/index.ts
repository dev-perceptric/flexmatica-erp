import type { ModuleInfo } from '@open-mercato/shared/modules/registry'

export const metadata: ModuleInfo = {
  name: 'invoicing',
  title: 'Invoices',
  version: '0.1.0',
  description: 'Creates invoices from orders, prints them, and keeps what is still owed up to date.',
  author: 'Flexmatica',
  requires: ['sales', 'configs'],
}
