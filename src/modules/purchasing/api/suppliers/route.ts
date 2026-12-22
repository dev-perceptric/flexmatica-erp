import { NextResponse } from 'next/server'
import { z } from 'zod'
import type { OpenApiRouteDoc } from '@open-mercato/shared/lib/openapi'
import { answer, change, companyOf, documented, flagSchema, pagingSchema, queryOf, readBody } from '../../../../lib/http'
import { supplierCreateSchema } from '../../data/validators'
import { listSuppliers } from '../../lib/suppliers'

export const metadata = {
  GET: { requireAuth: true, requireFeatures: ['purchasing.suppliers.view'] },
  POST: { requireAuth: true, requireFeatures: ['purchasing.suppliers.manage'] },
}

const listSchema = z.object({
  ...pagingSchema,
  active: flagSchema.optional(),
  sortField: z.enum(['name', 'openOrders', 'owed', 'createdAt']).default('name'),
  sortDir: z.enum(['asc', 'desc']).default('asc'),
})

export const GET = (req: Request) =>
  answer(req, async ({ ctx, reach }) => NextResponse.json(await listSuppliers(ctx.container, reach, listSchema.parse(queryOf(req)))))

export const POST = (req: Request) =>
  answer(req, async (visit) => change(visit, req, {
    command: 'purchasing.suppliers.create',
    input: await readBody(req),
    kind: 'purchasing.supplier',
    id: null,
    operation: 'create',
    organizationId: companyOf(visit).organizationId,
  }))

export const openApi: OpenApiRouteDoc = {
  tag: 'Purchasing',
  summary: 'Suppliers',
  methods: {
    GET: { summary: 'List suppliers', query: listSchema, responses: [documented.list] },
    POST: { summary: 'Add a supplier', requestBody: { contentType: 'application/json', schema: supplierCreateSchema }, responses: [documented.created] },
  },
}
