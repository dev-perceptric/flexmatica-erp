import { NextResponse } from 'next/server'
import { z } from 'zod'
import type { OpenApiRouteDoc } from '@open-mercato/shared/lib/openapi'
import { answer, change, companyOf, documented, flagSchema, pagingSchema, queryOf, readBody } from '../../../../lib/http'
import { billCreateSchema } from '../../data/validators'
import { scopeOrRefuse } from '../../lib/access'
import { listBills } from '../../lib/bills'
import { BILL_STATUSES } from '../../types'

export const metadata = {
  GET: { requireAuth: true, requireFeatures: ['purchasing.bills.view'] },
  POST: { requireAuth: true, requireFeatures: ['purchasing.bills.manage'] },
}

const listSchema = z.object({
  ...pagingSchema,
  status: z.enum(BILL_STATUSES).optional(),
  open: flagSchema.optional(),
  supplierId: z.uuid().optional(),
  orderId: z.uuid().optional(),
  sortField: z.enum(['number', 'supplierName', 'billedOn', 'dueOn', 'total', 'due']).default('billedOn'),
})

export const GET = (req: Request) =>
  answer(req, async ({ ctx, reach }) => NextResponse.json(await listBills(ctx.container, reach, listSchema.parse(queryOf(req)))))

export const POST = (req: Request) =>
  answer(req, async (visit) => {
    const input = billCreateSchema.parse(await readBody(req))
    const { organizationId } = input.orderId ? await scopeOrRefuse(visit, 'purchasing_orders', input.orderId) : companyOf(visit)
    return change(visit, req, { command: 'purchasing.bills.create', input, kind: 'purchasing.bill', id: null, operation: 'create', organizationId })
  })

export const openApi: OpenApiRouteDoc = {
  tag: 'Purchasing',
  summary: 'Supplier bills',
  methods: {
    GET: { summary: 'List supplier bills', query: listSchema, responses: [documented.list] },
    POST: { summary: 'Add a supplier bill', requestBody: { contentType: 'application/json', schema: billCreateSchema }, responses: [documented.created, documented.refused] },
  },
}
