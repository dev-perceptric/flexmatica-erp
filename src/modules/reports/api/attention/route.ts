import { NextResponse } from 'next/server'
import { z } from 'zod'
import type { OpenApiRouteDoc } from '@open-mercato/shared/lib/openapi'
import { answer } from '../../../../lib/http'
import { readAttention } from '../../lib/attention'

export const metadata = { GET: { requireAuth: true } }

export const GET = (req: Request) => answer(req, async (visit) => NextResponse.json(await readAttention(visit)))

export const openApi: OpenApiRouteDoc = {
  tag: 'Reports',
  summary: 'What needs attention today',
  methods: {
    GET: {
      summary: 'Overdue invoices, bills due soon, low stock and orders waiting for approval, as far as the user may see them',
      responses: [{ status: 200, description: 'Counts, and amounts in the company’s own currency', schema: z.object({ currency: z.string().nullable(), items: z.array(z.object({ id: z.string(), count: z.number(), amount: z.string().nullable() })) }) }],
    },
  },
}
