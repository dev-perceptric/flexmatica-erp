import { NextResponse } from 'next/server'
import { z } from 'zod'
import { runRouteMutationGuards } from '@open-mercato/shared/lib/crud/route-mutation-guard'
import type { OpenApiRouteDoc } from '@open-mercato/shared/lib/openapi'
import { companyOfRecord } from '../../../../lib/company'
import { answer, errorSchema, readBody, withUndo } from '../../../../../../lib/http'
import { recordRefund } from '../../../../lib/refund'

export const metadata = { POST: { requireAuth: true, requireFeatures: ['sales.invoices.manage', 'sales.payments.manage'] } }

const refundSchema = z.strictObject({ amount: z.string().regex(/^\d{1,12}(\.\d{1,4})?$/).refine((value) => Number(value) > 0) })
type Params = { params: { id: string } | Promise<{ id: string }> }

export async function POST(req: Request, { params }: Params) {
  return answer(req, async ({ ctx, reach, organizationId, userId, translate }) => {
    const invoiceId = z.uuid().parse((await params).id)
    const { amount } = refundSchema.parse(await readBody(req))
    const guard = await runRouteMutationGuards({
      container: ctx.container,
      req,
      auth: { tenantId: reach.tenantId, organizationId: (await companyOfRecord(ctx.container, reach, 'invoice', invoiceId)) ?? organizationId, userId },
      input: { resourceKind: 'sales.invoice', resourceId: invoiceId, operation: 'custom', mutationPayload: { amount } },
    })
    if (!guard.ok) return guard.response
    const saved = await recordRefund({ invoiceId, amount, reach, translate }, ctx)
    await guard.runAfterSuccess()
    return withUndo(NextResponse.json({ id: invoiceId }), saved)
  })
}

export const openApi: OpenApiRouteDoc = {
  tag: 'Invoices',
  summary: 'Refund of an overpaid invoice',
  methods: {
    POST: {
      summary: 'Record money paid back to the customer',
      requestBody: { contentType: 'application/json', schema: refundSchema },
      responses: [
        { status: 200, description: 'Recorded', schema: z.object({ id: z.uuid() }) },
        { status: 422, description: 'More than the customer overpaid', schema: errorSchema },
      ],
    },
  },
}
