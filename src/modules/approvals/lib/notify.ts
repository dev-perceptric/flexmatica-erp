import type { EntityManager } from '@mikro-orm/postgresql'
import { buildFeatureNotificationFromType, buildNotificationFromType } from '@open-mercato/core/modules/notifications/lib/notificationBuilder'
import { resolveNotificationService } from '@open-mercato/core/modules/notifications/lib/notificationService'
import type { ApprovalKind } from '../../../lib/approvalGate'
import type { Resolver, Scope } from '../../../lib/commandScope'
import { payableAmount } from '../../../lib/format'
import { namesOf } from '../../../lib/people'
import { notificationTypes } from '../notifications'
import { findOrder } from './gate'
import { loadRequest } from './requests'

export type RequestEvent = Partial<Scope> & { id?: string; kind?: ApprovalKind; recordId?: string; requestedBy?: string | null; decidedBy?: string | null }

export const pageOf = (kind: ApprovalKind, id: string): string => (kind === 'sales_order' ? `/backend/sales/orders/${id}` : `/backend/purchase-orders/${id}`)

/** Tells approvers about a new request, or the person who asked about the answer. */
export async function notify(name: 'requested' | 'approved' | 'declined', payload: RequestEvent, ctx: Resolver): Promise<void> {
  const { tenantId, organizationId, id, kind, recordId } = payload
  const definition = notificationTypes.find((entry) => entry.type === `approvals.request.${name}`)
  if (!tenantId || !organizationId || !id || !kind || !recordId || !definition) return
  const scope = { tenantId, organizationId }
  const [order, request] = await Promise.all([
    findOrder(ctx, { tenantId, organizationIds: [organizationId] }, kind, recordId),
    loadRequest({ em: ctx.resolve<EntityManager>('em').fork(), scope }, id),
  ])
  // Someone may have taken the request back, or answered it, before this ran.
  if (!order || !request || (name === 'requested') !== (request.status === 'waiting')) return
  const who = name === 'requested' ? request.requestedBy : request.decidedBy
  const names = await namesOf(ctx, tenantId, [who])
  const variables = { number: order.number, amount: `${payableAmount(order.total, order.currencyCode)} ${order.currencyCode}`, person: names.get(who ?? '') ?? '—' }
  const details = {
    titleVariables: variables,
    bodyVariables: variables,
    sourceEntityType: kind === 'sales_order' ? 'sales:order' : 'purchasing:order',
    sourceEntityId: recordId,
    linkHref: pageOf(kind, recordId),
    groupKey: `approvals:${id}:${name}`,
  }
  const service = resolveNotificationService({ resolve: (key: string) => ctx.resolve(key) } as Parameters<typeof resolveNotificationService>[0])
  if (name === 'requested') {
    await service.createForFeature(buildFeatureNotificationFromType(definition, { ...details, requiredFeature: 'approvals.decide' }), scope)
  } else if (request.requestedBy && request.requestedBy !== request.decidedBy) {
    await service.create(buildNotificationFromType(definition, { ...details, recipientUserId: request.requestedBy }), scope)
  }
}
