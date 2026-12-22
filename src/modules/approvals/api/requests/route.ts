import { NextResponse } from 'next/server'
import { z } from 'zod'
import type { OpenApiRouteDoc } from '@open-mercato/shared/lib/openapi'
import { answer, change, documented, pagingSchema, queryOf, readBody } from '../../../../lib/http'
import { approveOrderSchema, askSchema, kindSchema } from '../../data/validators'
import { listRequests, visibleOrder } from '../../lib/requests'
import { REQUEST_STATUSES } from '../../types'

export const metadata = {
  GET: { requireAuth: true, requireFeatures: ['approvals.view'] },
  // Asking needs the permission to change that kind of order. `visibleOrder` checks that.
  POST: { requireAuth: true },
  PUT: { requireAuth: true, requireFeatures: ['approvals.decide'] },
}

const listSchema = z.object({
  ...pagingSchema,
  kind: kindSchema.optional(),
  status: z.enum(REQUEST_STATUSES).optional(),
  sortField: z.enum(['number', 'requestedAt', 'total']).default('requestedAt'),
})

export const GET = (req: Request) =>
  answer(req, async (visit) => NextResponse.json(await listRequests(visit, listSchema.parse(queryOf(req)))))

export const POST = (req: Request) =>
  answer(req, async (visit) => {
    const input = askSchema.parse(await readBody(req))
    const { organizationId } = await visibleOrder(visit, input.kind, input.recordId, 'manage')
    return change(visit, req, { command: 'approvals.requests.create', input, kind: 'approvals.request', id: null, operation: 'create', organizationId })
  })

export const PUT = (req: Request) =>
  answer(req, async (visit) => {
    const input = approveOrderSchema.parse(await readBody(req))
    const { organizationId } = await visibleOrder(visit, input.kind, input.recordId)
    return change(visit, req, { command: 'approvals.requests.approve_order', input, kind: 'approvals.request', id: null, operation: 'create', organizationId })
  })

const json = 'application/json'
export const openApi: OpenApiRouteDoc = {
  tag: 'Approvals',
  summary: 'Approval requests',
  methods: {
    GET: { summary: 'List approval requests', query: listSchema, responses: [documented.list] },
    POST: { summary: 'Ask for approval of an order', requestBody: { contentType: json, schema: askSchema }, responses: [documented.created, documented.missing, documented.refused] },
    PUT: { summary: 'Approve an order that nobody asked about yet', requestBody: { contentType: json, schema: approveOrderSchema }, responses: [documented.created, documented.missing, documented.changed, documented.refused] },
  },
}
