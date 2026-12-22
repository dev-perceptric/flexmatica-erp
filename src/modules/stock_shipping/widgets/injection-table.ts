import type { ModuleInjectionTable } from '@open-mercato/shared/modules/widgets/injection'

export const injectionTable: ModuleInjectionTable = {
  // At the top of the order, so goods waiting for a check are hard to miss.
  'detail:sales.order:stage-bar': [{ widgetId: 'stock_shipping.injection.returned-goods', kind: 'stack', priority: 50 }],
  'sales.document.detail.order:details': [{ widgetId: 'stock_shipping.injection.checked-returns', kind: 'stack', priority: 50 }],
}

export default injectionTable
