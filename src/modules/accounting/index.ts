import type { ModuleInfo } from '@open-mercato/shared/modules/registry'

export const metadata: ModuleInfo = {
  name: 'accounting',
  title: 'Accounting',
  version: '0.1.0',
  description: 'Books that follow the documents by themselves, manual entries, bank matching and financial statements.',
  author: 'Flexmatica',
  requires: ['ledger', 'currencies', 'sales', 'invoicing', 'purchasing', 'wms', 'reports'],
}
