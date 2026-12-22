import { NextResponse } from 'next/server'
import { z } from 'zod'
import type { OpenApiRouteDoc } from '@open-mercato/shared/lib/openapi'
import { answer, change, companyOf, documented, flagSchema, pagingSchema, queryOf, readBody } from '../../../../lib/http'
import { orderCreateSchema } from '../../data/validators'
import { listOrders } from '../../lib/orders'
import { ORDER_STATUSES } from '../../types'

export const metadata = {
  GET: { requireAuth: true, requireFeatures: ['purchasing.orders.view'] },
  POST: { requireAuth: true, requireFeatures: ['purchasing.orders.manage'] },
}

const listSchema = z.object({
  ...pagingSchema,
  status: z.enum(ORDER_STATUSES).optional(),
  supplierId: z.uuid().optional(),
  awaiting: flagSchema.optional(),
  sortField: z.enum(['number', 'supplierName', 'expectedOn', 'total', 'createdAt']).default('createdAt'),
})

export const GET = (req: Request) =>
  answer(req, async ({ ctx, reach }) => NextResponse.json(await listOrders(ctx.container, reach, listSchema.parse(queryOf(req)))))

export const POST = (req: Request) =>
  answer(req, async (visit) => change(visit, req, {
    command: 'purchasing.orders.create',
    input: await readBody(req),
    kind: 'purchasing.order',
    id: null,
    operation: 'create',
    organizationId: companyOf(visit).organizationId,
  }))

export const openApi: OpenApiRouteDoc = {
  tag: 'Purchasing',
  summary: 'Purchase orders',
  methods: {
    GET: { summary: 'List purchase orders', query: listSchema, responses: [documented.list] },
    POST: { summary: 'Make a draft purchase order', requestBody: { contentType: 'application/json', schema: orderCreateSchema }, responses: [documented.created, documented.refused] },
  },
}
