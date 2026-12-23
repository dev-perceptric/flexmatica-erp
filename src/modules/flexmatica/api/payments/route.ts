import { NextResponse } from 'next/server'
import { z } from 'zod'
import type { OpenApiRouteDoc } from '@open-mercato/shared/lib/openapi'
import { resolverOf } from '../../../../lib/commandScope'
import { answer, documented, pagingSchema, queryOf } from '../../../../lib/http'
import { listPayments } from '../../lib/payments'
import { PAYMENT_DIRECTIONS } from '../../types'

export const metadata = { GET: { requireAuth: true, requireFeatures: ['flexmatica.payments.view'] } }

const listSchema = z.object({
  ...pagingSchema,
  direction: z.enum(PAYMENT_DIRECTIONS).optional(),
  sortField: z.enum(['day', 'amount']).default('day'),
})

export const GET = (req: Request) =>
  answer(req, async ({ ctx, reach }) => NextResponse.json(await listPayments(resolverOf(ctx), reach, listSchema.parse(queryOf(req)))))

export const openApi: OpenApiRouteDoc = {
  tag: 'Flexmatica',
  summary: 'Payments received and paid',
  methods: { GET: { summary: 'List payments from customers and to suppliers', query: listSchema, responses: [documented.list] } },
}
