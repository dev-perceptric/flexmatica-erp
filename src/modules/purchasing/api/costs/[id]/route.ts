import { NextResponse } from 'next/server'
import type { OpenApiRouteDoc } from '@open-mercato/shared/lib/openapi'
import { answer, change, companyOf, documented, idFrom, readBody, type RecordRoute } from '../../../../../lib/http'
import { costSetSchema } from '../../../data/validators'
import { readProductCost } from '../../../lib/costs'

export const metadata = {
  GET: { requireAuth: true, requireFeatures: ['purchasing.costs.view'] },
  POST: { requireAuth: true, requireFeatures: ['purchasing.costs.manage'] },
}

// `id` is the product variant. A cost belongs to one company, so it is always the selected one.
export const GET = (req: Request, route: RecordRoute) =>
  answer(req, async (visit) => NextResponse.json(await readProductCost(visit.ctx.container, companyOf(visit), await idFrom(route))))

export const POST = (req: Request, route: RecordRoute) =>
  answer(req, async (visit) => {
    const variantId = await idFrom(route)
    const input = { ...((await readBody(req)) as object), variantId }
    return change(visit, req, { command: 'purchasing.costs.set', input, kind: 'purchasing.cost', id: variantId, operation: 'custom', organizationId: companyOf(visit).organizationId })
  })

export const openApi: OpenApiRouteDoc = {
  tag: 'Purchasing',
  summary: 'What a product costs',
  methods: {
    GET: { summary: 'Get the average cost of a product and how it came about', responses: [documented.one] },
    POST: { summary: 'Set the cost of a product, for example for stock you already had', requestBody: { contentType: 'application/json', schema: costSetSchema.omit({ variantId: true }) }, responses: [documented.saved, documented.refused] },
  },
}
