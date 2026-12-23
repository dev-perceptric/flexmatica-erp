import type { ModuleInjectionTable } from '@open-mercato/shared/modules/widgets/injection'

export const injectionTable: ModuleInjectionTable = {
  'detail:purchasing.bill:books': [{ widgetId: 'accounting.injection.bill-accounts', kind: 'stack', priority: 50 }],
}

export default injectionTable
