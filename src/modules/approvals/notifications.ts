import type { NotificationTypeDefinition } from '@open-mercato/shared/modules/notifications/types'

const shared = { channels: ['in_app', 'email'], module: 'approvals', actions: [], expiresAfterHours: 720 } satisfies Partial<NotificationTypeDefinition>

export const notificationTypes: NotificationTypeDefinition[] = [
  { ...shared, type: 'approvals.request.requested', titleKey: 'approvals.notifications.requested.title', bodyKey: 'approvals.notifications.requested.body', icon: 'clipboard-check', severity: 'info' },
  { ...shared, type: 'approvals.request.approved', titleKey: 'approvals.notifications.approved.title', bodyKey: 'approvals.notifications.approved.body', icon: 'check-circle', severity: 'success' },
  { ...shared, type: 'approvals.request.declined', titleKey: 'approvals.notifications.declined.title', bodyKey: 'approvals.notifications.declined.body', icon: 'x-circle', severity: 'warning' },
]

export default notificationTypes
