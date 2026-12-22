import type { ModuleInjectionTable } from '@open-mercato/shared/modules/widgets/injection'

const notice = { widgetId: 'approvals.injection.approval-notice', kind: 'stack' as const, priority: 60 }

export const injectionTable: ModuleInjectionTable = {
  'detail:sales.order:stage-bar': [notice],
  'detail:purchasing.order:notice': [notice],
}

export default injectionTable
