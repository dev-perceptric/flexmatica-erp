import { createModuleEvents } from '@open-mercato/shared/modules/events'

const events = [
  { id: 'approvals.request.created', label: 'Approval asked for', entity: 'request', category: 'crud' },
  { id: 'approvals.request.approved', label: 'Order approved', entity: 'request', category: 'custom' },
  { id: 'approvals.request.declined', label: 'Order not approved', entity: 'request', category: 'custom' },
] as const

export const eventsConfig = createModuleEvents({ moduleId: 'approvals', events })

export const emitApprovalsEvent = eventsConfig.emit

export default eventsConfig
