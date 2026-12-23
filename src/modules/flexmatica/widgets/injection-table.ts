import type { ModuleInjectionTable } from '@open-mercato/shared/modules/widgets/injection'

export const injectionTable: ModuleInjectionTable = {
  'backend:sidebar:nav': [{ widgetId: 'flexmatica.injection.sidebar-home', kind: 'stack', priority: 100 }],
  'backend:sidebar:nav:footer': [{ widgetId: 'flexmatica.injection.sidebar-settings', kind: 'stack', priority: 100 }],
}

export default injectionTable
