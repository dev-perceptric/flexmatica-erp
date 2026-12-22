import { NextResponse } from 'next/server'
import { z } from 'zod'
import type { OpenApiRouteDoc } from '@open-mercato/shared/lib/openapi'
import { answer, companyOf, documented, flagSchema, pagingSchema, queryOf } from '../../../../lib/http'
import { listCosts } from '../../lib/costs'

export const metadata = { GET: { requireAuth: true, requireFeatures: ['purchasing.costs.view'] } }

const listSchema = z.object({
  ...pagingSchema,
  missing: flagSchema.optional(),
  sortField: z.enum(['name', 'onHand', 'average', 'value']).default('name'),
  sortDir: z.enum(['asc', 'desc']).default('asc'),
})

export const GET = (req: Request) =>
  answer(req, async (visit) => NextResponse.json(await listCosts(visit.ctx.container, companyOf(visit), listSchema.parse(queryOf(req)))))

export const openApi: OpenApiRouteDoc = {
  tag: 'Purchasing',
  summary: 'What products cost',
  methods: { GET: { summary: 'List products with their stock and average cost', query: listSchema, responses: [documented.list] } },
}
