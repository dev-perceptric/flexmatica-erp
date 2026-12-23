import { findOneWithDecryption } from '@open-mercato/shared/lib/encryption/find'
import { CrudHttpError } from '@open-mercato/shared/lib/crud/errors'
import { differs } from '../../../lib/amounts'
import type { ApprovalKind } from '../../../lib/approvalGate'
import { resolverOf, type Resolver, type Scope } from '../../../lib/commandScope'
import { customersOfOrders } from '../../../lib/customers'
import type { Kit } from '../../../lib/documentCommands'
import type { Reach, Visit } from '../../../lib/http'
import { iso, readPage } from '../../../lib/lists'
import { namesOf } from '../../../lib/people'
import type { RbacService } from '@open-mercato/core/modules/auth/services/rbacService'
import { ApprovalRequest } from '../data/entities'
import type { RequestData, ApprovalView, RequestList, RequestStatus } from '../types'
import { ALL_ORDERS, allowsOwn, findOrder, mayDecide, standingOf, type OrderFacts } from './gate'

export const LOCK = 'approvals'

const toRequest = (row: ApprovalRequest): RequestData => ({
  id: row.id,
  kind: row.kind,
  recordId: row.recordId,
  status: row.status,
  amount: row.amount,
  currencyCode: row.currencyCode,
  note: row.note ?? null,
  reason: row.reason ?? null,
  requestedBy: row.requestedBy ?? null,
  requestedAt: row.requestedAt.toISOString(),
  decidedBy: row.decidedBy ?? null,
  decidedAt: iso(row.decidedAt),
  updatedAt: iso(row.updatedAt),
})

export async function loadRequest({ em, scope }: Pick<Kit, 'em' | 'scope'>, id: string): Promise<RequestData | null> {
  const row = await findOneWithDecryption(em, ApprovalRequest, { id, ...scope }, {}, scope)
  return row && toRequest(row)
}

/** Puts a request in the database exactly as given, or takes it away. Undo uses this too. */
export async function restoreRequest({ em, scope }: Kit, id: string, request: RequestData | null): Promise<void> {
  const saved = await em.findOne(ApprovalRequest, { id, ...scope })
  if (!request) {
    if (saved) em.remove(saved)
    return
  }
  const { id: _id, updatedAt: _updatedAt, ...values } = request
  const row = { ...values, requestedAt: new Date(request.requestedAt), decidedAt: request.decidedAt ? new Date(request.decidedAt) : null, updatedAt: new Date() }
  if (saved) em.assign(saved, row)
  else em.persist(em.create(ApprovalRequest, { id, ...scope, ...row }))
}

export async function orderOrRefuse(kit: Kit, kind: ApprovalKind, id: string): Promise<OrderFacts> {
  const order = await findOrder(kit.ctx, { tenantId: kit.scope.tenantId, organizationIds: [kit.scope.organizationId] }, kind, id)
  return order ?? kit.refuse('app.errors.notFound', 'This record no longer exists.', undefined, 404)
}

/** The request someone still has to answer, or the last one that was answered. */
export async function latestRequest({ em, scope }: Pick<Kit, 'em' | 'scope'>, kind: ApprovalKind, recordId: string, status?: RequestStatus): Promise<RequestData | null> {
  const row = await findOneWithDecryption(em.fork(), ApprovalRequest, { ...scope, kind, recordId, ...(status ? { status } : { status: { $ne: 'withdrawn' } }) }, { orderBy: { requestedAt: 'desc', id: 'desc' } }, scope)
  return row && toRequest(row)
}

/** Stops people who may not approve. A person needs the permission in the company of the order at that moment. */
export async function deciderOrRefuse(kit: Kit, requestedBy: string | null): Promise<void> {
  if (!(await mayDecide(kit.ctx, kit.scope, kit.accessId))) kit.refuse('approvals.errors.mayNotDecide', 'You don’t have permission to approve orders.', undefined, 403)
  if (requestedBy === kit.userId && !(await allowsOwn(kit.ctx, kit.scope))) {
    kit.refuse('approvals.errors.own', 'Someone else has to approve this. Your company does not let people approve what they asked for themselves.')
  }
}

/** An approval is for the total the approver looked at, so a total that changed since needs another look. */
export function sameTotalOrRefuse(kit: Kit, order: OrderFacts, amount: string): void {
  if (differs(order.total, amount)) kit.refuse('approvals.errors.totalChanged', 'The total of this order changed. Please look at it again.', undefined, 409)
}

/** Orders that are over have nothing left to approve. Purchase orders wait only before they are placed. */
const isOver = ({ kind, status }: Pick<OrderFacts, 'kind' | 'status'>): boolean =>
  kind === 'purchase_order' ? status !== 'draft' : SALES_OVER.includes(status ?? '')
const SALES_OVER = ['fulfilled', 'completed', 'canceled', 'cancelled']
const VIEW_RIGHTS: Record<ApprovalKind, string> = { sales_order: 'sales.orders.view', purchase_order: 'purchasing.orders.view' }
const ASK_RIGHTS: Record<ApprovalKind, string> = { sales_order: 'sales.orders.manage', purchase_order: 'purchasing.orders.manage' }

/** An order the user may see. Without the permission it reads as "not found", so nobody learns that it exists. */
export async function visibleOrder(visit: Visit, kind: ApprovalKind, id: string, need: 'view' | 'manage' = 'view'): Promise<OrderFacts> {
  const ctx = resolverOf(visit.ctx)
  const order = await findOrder(ctx, visit.reach, kind, id)
  const right = (need === 'view' ? VIEW_RIGHTS : ASK_RIGHTS)[kind]
  if (!order || !(await ctx.resolve<RbacService>('rbacService').userHasAllFeatures(visit.userId, [right], order))) {
    throw new CrudHttpError(404, { error: visit.translate('app.errors.notFound', 'This record no longer exists.') })
  }
  return order
}

/** What the page of one order shows about its approval. */
export async function readApproval(visit: Visit, order: OrderFacts): Promise<ApprovalView> {
  const ctx = resolverOf(visit.ctx)
  const scope: Scope = { tenantId: order.tenantId, organizationId: order.organizationId }
  const kit = { em: ctx.resolve<Kit['em']>('em').fork(), scope }
  const [standing, request, canDecide, ownIsFine, canAsk] = await Promise.all([
    standingOf(ctx, scope, order),
    latestRequest(kit, order.kind, order.id),
    mayDecide(ctx, scope, visit.userId),
    allowsOwn(ctx, scope),
    ctx.resolve<RbacService>('rbacService').userHasAllFeatures(visit.userId, [ASK_RIGHTS[order.kind]], scope),
  ])
  const names = await namesOf(ctx, order.tenantId, [request?.requestedBy, request?.decidedBy])
  const isWaiting = request?.status === 'waiting'
  const isOwn = request?.requestedBy === visit.personId
  const stateOf = (): ApprovalView['state'] => {
    const isApproved = standing.isClear && standing.approvedUpTo !== null && request?.status === 'approved'
    if (isOver(order)) return isApproved ? 'approved' : null
    if (isWaiting) return 'waiting'
    if (standing.isClear) return isApproved ? 'approved' : null
    if (request?.status === 'declined') return 'declined'
    return standing.approvedUpTo === null ? 'needed' : 'raised'
  }
  const state = stateOf()
  const isOpen = state !== null && state !== 'approved'
  return {
    state,
    limit: standing.limit,
    limitCurrency: standing.limitCurrency,
    total: order.total,
    currencyCode: order.currencyCode,
    approvedUpTo: standing.approvedUpTo,
    request: request && { ...request, requestedBy: names.get(request.requestedBy ?? '') ?? null, decidedBy: names.get(request.decidedBy ?? '') ?? null },
    canAsk: isOpen && !isWaiting && canAsk,
    // Without a request there is nobody else who asked, so approving it right away would be approving your own.
    canDecide: isOpen && canDecide && (ownIsFine || (isWaiting && !isOwn)),
    canWithdraw: isOpen && isWaiting && isOwn,
  }
}

export const REQUEST_SORT = { number: 'x.number', requestedAt: 'x.requested_at', total: 'x.total::numeric' } as const
export type RequestQuery = { search?: string; kind?: ApprovalKind; status?: RequestStatus; page: number; pageSize: number; sortField: keyof typeof REQUEST_SORT; sortDir: 'asc' | 'desc' }

type Row = {
  id: string; kind: ApprovalKind; record_id: string; organization_id: string; number: string; party: string | null; total: string; currency_code: string; status: RequestStatus
  requested_by: string | null; requested_at: string; decided_by: string | null; decided_at: string | null; updated_at: string
}

/** Requests with the number and total of the order as they are now. */
export const REQUESTS = `select r.id, r.tenant_id, r.organization_id, r.kind, r.record_id, r.status, r.requested_by, r.requested_at, r.decided_by, r.decided_at, r.updated_at,
    o.number, o.party, o.total, o.currency_code
  from approval_requests r join (${ALL_ORDERS}) o on o.kind = r.kind and o.id = r.record_id and o.tenant_id = r.tenant_id and o.organization_id = r.organization_id
  where r.status <> 'waiting' or case r.kind when 'purchase_order' then o.status = 'draft' else coalesce(o.status, '') not in ('${SALES_OVER.join("', '")}') end`

export async function listRequests(visit: Visit, { search, kind, status, page, pageSize, sortField, sortDir }: RequestQuery): Promise<RequestList> {
  const ctx = resolverOf(visit.ctx)
  const { tenantId } = visit.reach
  const list = await readPage<Row>(ctx, visit.reach, {
    from: REQUESTS,
    where: [
      ...(search ? [['position(lower(?) in lower(x.number)) > 0', search] as [string, ...unknown[]]] : []),
      ...(kind ? [['x.kind = ?', kind] as [string, ...unknown[]]] : []),
      ...(status ? [['x.status = ?', status] as [string, ...unknown[]]] : []),
    ],
    // What still needs an answer comes first.
    orderBy: `${sortField === 'requestedAt' ? "(x.status = 'waiting') desc, " : ''}${REQUEST_SORT[sortField]} ${sortDir}, x.id`,
    page,
    pageSize,
  })
  const companies = [...new Set(list.items.map((row) => row.organization_id))]
  const [people, customers, rights] = await Promise.all([
    namesOf(ctx, tenantId, list.items.flatMap((row) => [row.requested_by, row.decided_by])),
    customersOfOrders(ctx, tenantId, list.items.filter((row) => row.kind === 'sales_order').map((row) => row.record_id)),
    Promise.all(companies.map(async (organizationId) => {
      const scope = { tenantId, organizationId }
      const [may, ownIsFine] = await Promise.all([mayDecide(ctx, scope, visit.userId), allowsOwn(ctx, scope)])
      return [organizationId, { may, ownIsFine }] as const
    })),
  ])
  const rightsIn = new Map(rights)
  return {
    ...list,
    items: list.items.map((row) => {
      const right = rightsIn.get(row.organization_id)
      return {
        id: row.id,
        kind: row.kind,
        recordId: row.record_id,
        number: row.number,
        party: row.party ?? customers.get(row.record_id) ?? null,
        total: row.total,
        currencyCode: row.currency_code,
        status: row.status,
        requestedBy: people.get(row.requested_by ?? '') ?? null,
        requestedAt: new Date(row.requested_at).toISOString(),
        decidedBy: people.get(row.decided_by ?? '') ?? null,
        decidedAt: iso(row.decided_at),
        updatedAt: iso(row.updated_at),
        canDecide: row.status === 'waiting' && Boolean(right?.may) && (Boolean(right?.ownIsFine) || row.requested_by !== visit.personId),
      }
    }),
  }
}

/** The company of a request the user may see. */
export async function requestOrRefuse(visit: Visit, id: string): Promise<Scope & { requestedBy: string | null }> {
  const { items: [row] } = await readPage<{ organization_id: string; requested_by: string | null }>(resolverOf(visit.ctx), visit.reach, { from: 'select * from approval_requests', where: [['x.id = ?', id]], orderBy: 'x.id', page: 1, pageSize: 1 })
  if (!row) throw new CrudHttpError(404, { error: visit.translate('app.errors.notFound', 'This record no longer exists.') })
  return { tenantId: visit.reach.tenantId, organizationId: row.organization_id, requestedBy: row.requested_by }
}
