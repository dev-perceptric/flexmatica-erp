import type { ModuleInfo } from '@open-mercato/shared/modules/registry'

export const metadata: ModuleInfo = {
  name: 'accounting',
  title: 'Accounting',
  version: '0.1.0',
  description: 'General ledger with automatic posting, manual journal entries, bank reconciliation and financial statements.',
  author: 'Flexmatica',
  requires: ['ledger', 'currencies', 'sales', 'invoicing', 'purchasing', 'wms', 'reports'],
}
