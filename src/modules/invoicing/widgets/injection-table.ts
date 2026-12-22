import type { ModuleInjectionTable } from '@open-mercato/shared/modules/widgets/injection'

export const injectionTable: ModuleInjectionTable = {
  'sales.document.detail.order:tabs': [
    {
      widgetId: 'invoicing.injection.order-invoices',
      kind: 'tab',
      groupLabel: 'invoicing.list.title',
      priority: 60,
    },
  ],
}

export default injectionTable
