import { NextResponse } from 'next/server'
import { z } from 'zod'
import type { OpenApiRouteDoc } from '@open-mercato/shared/lib/openapi'
import { answer, companyOf } from '../../../../lib/http'
import { readCurrencies } from '../../lib/products'

// Forms need this for every role that can order or bill, so it only asks for a signed-in user. It holds no company data
// besides the currencies in use and their rates.
export const metadata = { GET: { requireAuth: true } }

export const GET = (req: Request) =>
  answer(req, async (visit) => NextResponse.json(await readCurrencies(visit.ctx.container, companyOf(visit))))

export const openApi: OpenApiRouteDoc = {
  tag: 'Purchasing',
  summary: 'Currencies to order and pay in',
  methods: {
    GET: {
      summary: 'List the active currencies with their latest rate',
      responses: [{ status: 200, description: 'Currencies', schema: z.object({ base: z.string().nullable(), items: z.array(z.object({ code: z.string(), name: z.string(), rate: z.string().nullable() })) }) }],
    },
  },
}
