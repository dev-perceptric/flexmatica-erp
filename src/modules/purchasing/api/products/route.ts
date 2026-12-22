import { NextResponse } from 'next/server'
import { z } from 'zod'
import type { OpenApiRouteDoc } from '@open-mercato/shared/lib/openapi'
import { answer, companyOf, queryOf } from '../../../../lib/http'
import { findProducts } from '../../lib/products'

export const metadata = { GET: { requireAuth: true, requireFeatures: ['purchasing.orders.manage'] } }

const querySchema = z.object({ search: z.string().trim().max(191).optional(), supplierId: z.uuid().optional() })

export const GET = (req: Request) =>
  answer(req, async (visit) => NextResponse.json({ items: await findProducts(visit.ctx.container, companyOf(visit), querySchema.parse(queryOf(req))) }))

export const openApi: OpenApiRouteDoc = {
  tag: 'Purchasing',
  summary: 'Products to order',
  methods: {
    GET: {
      summary: 'Find products by name, SKU or barcode, with their stock and last cost',
      query: querySchema,
      responses: [{ status: 200, description: 'Up to 20 products', schema: z.object({ items: z.array(z.record(z.string(), z.unknown())) }) }],
    },
  },
}
