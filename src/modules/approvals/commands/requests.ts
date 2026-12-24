import type { z } from 'zod'
import type { Scope } from '../../../lib/commandScope'
import { defineDocumentCommand, type DocumentChange, type Kit } from '../../../lib/documentCommands'
import { approveOrderSchema, approveSchema, askSchema, declineSchema, idSchema, type AskInput } from '../data/validators'
import { emitApprovalsEvent } from '../events'
import { standingOf, type OrderFacts } from '../lib/gate'
import { deciderOrRefuse, latestRequest, loadRequest, LOCK, orderOrRefuse, restoreRequest, sameTotalOrRefuse } from '../lib/requests'
import type { RequestData } from '../types'

const shared = {
  resourceKind: 'approvals.request',
  lock: LOCK,
  load: loadRequest,
  restore: restoreRequest,
  announce: async ({ before, after }: DocumentChange<RequestData>, scope: Scope) => {
    if (!after || before?.status === after.status) return
    // Someone who approves an order right away did not ask anybody.
    const event = after.status === 'waiting' && !before ? 'created' : after.status === 'approved' && before ? 'approved' : after.status === 'declined' ? 'declined' : null
    if (event) await emitApprovalsEvent(`approvals.request.${event}`, { ...scope, id: after.id, kind: after.kind, recordId: after.recordId, requestedBy: after.requestedBy, decidedBy: after.decidedBy }, { persistent: true })
  },
}

async function needyOrRefuse(kit: Kit, order: OrderFacts): Promise<void> {
  if ((await standingOf(kit.ctx, kit.scope, order)).isClear) kit.refuse('approvals.errors.notNeeded', 'This order does not require approval.')
}

const requestFor = (kit: Kit, order: OrderFacts, note: string | null): RequestData => ({
  id: crypto.randomUUID(), kind: order.kind, recordId: order.id, status: 'waiting', amount: order.total, currencyCode: order.currencyCode, note,
  reason: null, requestedBy: kit.userId, requestedAt: new Date().toISOString(), decidedBy: null, decidedAt: null, updatedAt: null,
})

/** The request with the answer someone gave now. */
const answered = (kit: Kit, request: RequestData, status: 'approved' | 'declined', order: OrderFacts, reason: string | null = null): RequestData => ({
  ...request, status, reason, amount: order.total, currencyCode: order.currencyCode, decidedBy: kit.userId, decidedAt: new Date().toISOString(),
})

defineDocumentCommand<AskInput, RequestData>({
  ...shared,
  id: 'approvals.requests.create',
  label: { key: 'approvals.audit.ask', fallback: 'Request approval' },
  schema: askSchema,
  run: async ({ kind, recordId, note }, kit) => {
    const order = await orderOrRefuse(kit, kind, recordId)
    await needyOrRefuse(kit, order)
    if (await latestRequest(kit, kind, recordId, 'waiting')) kit.refuse('approvals.errors.alreadyAsked', 'Approval has already been requested for this order.')
    const request = requestFor(kit, order, note ?? null)
    await restoreRequest(kit, request.id, request)
    return request.id
  },
})

// For someone who may approve and opens an order that nobody asked about yet.
defineDocumentCommand<z.infer<typeof approveOrderSchema>, RequestData>({
  ...shared,
  id: 'approvals.requests.approve_order',
  label: { key: 'approvals.audit.approve', fallback: 'Approve order' },
  schema: approveOrderSchema,
  run: async ({ kind, recordId, amount }, kit) => {
    const order = await orderOrRefuse(kit, kind, recordId)
    await needyOrRefuse(kit, order)
    sameTotalOrRefuse(kit, order, amount)
    await deciderOrRefuse(kit, kit.userId)
    if (await latestRequest(kit, kind, recordId, 'waiting')) kit.refuse('approvals.errors.alreadyAsked', 'Approval has already been requested for this order.', undefined, 409)
    const request = answered(kit, requestFor(kit, order, null), 'approved', order)
    await restoreRequest(kit, request.id, request)
    return request.id
  },
})

type Decision = { id: string; amount: string; reason?: string | null }

function defineDecision(name: string, label: { key: string; fallback: string }, status: 'approved' | 'declined', schema: z.ZodType<Decision>): void {
  defineDocumentCommand<Decision, RequestData>({
    ...shared,
    id: `approvals.requests.${name}`,
    label,
    schema,
    idOf: (input) => input.id,
    run: async ({ id, amount, reason }, kit, before) => {
      const request = before as RequestData
      if (request.status !== 'waiting') kit.refuse('approvals.errors.alreadyDecided', 'A decision on this request has already been made.', undefined, 409)
      await deciderOrRefuse(kit, request.requestedBy)
      const order = await orderOrRefuse(kit, request.kind, request.recordId)
      sameTotalOrRefuse(kit, order, amount)
      await restoreRequest(kit, id, answered(kit, request, status, order, reason ?? null))
      return id
    },
  })
}

defineDecision('approve', { key: 'approvals.audit.approve', fallback: 'Approve order' }, 'approved', approveSchema)
defineDecision('decline', { key: 'approvals.audit.decline', fallback: 'Reject order' }, 'declined', declineSchema)

defineDocumentCommand<{ id: string }, RequestData>({
  ...shared,
  id: 'approvals.requests.withdraw',
  label: { key: 'approvals.audit.withdraw', fallback: 'Withdraw approval request' },
  schema: idSchema,
  idOf: (input) => input.id,
  run: async ({ id }, kit, before) => {
    const request = before as RequestData
    if (request.status !== 'waiting') kit.refuse('approvals.errors.alreadyDecided', 'A decision on this request has already been made.', undefined, 409)
    if (request.requestedBy !== kit.userId) kit.refuse('approvals.errors.notYours', 'Only the requester can withdraw this request.', undefined, 403)
    await restoreRequest(kit, id, { ...request, status: 'withdrawn' })
    return id
  },
})
