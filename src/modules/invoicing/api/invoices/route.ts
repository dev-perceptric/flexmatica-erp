import { NextResponse } from 'next/server'
import { z } from 'zod'
import { runRouteMutationGuards } from '@open-mercato/shared/lib/crud/route-mutation-guard'
import type { OpenApiRouteDoc } from '@open-mercato/shared/lib/openapi'
import { companyOfRecord } from '../../lib/company'
import { createInvoiceFromOrder } from '../../lib/create'
import { answer, errorSchema, readBody, withUndo } from '../../../../lib/http'
import { listInvoices, SORT_COLUMNS } from '../../lib/read'
import { INVOICE_STATUSES } from '../../types'

export const metadata = {
  GET: { requireAuth: true, requireFeatures: ['sales.invoices.manage'] },
  POST: { requireAuth: true, requireFeatures: ['sales.invoices.manage', 'sales.orders.view'] },
}

const listSchema = z.object({
  page: z.coerce.number().int().min(1).max(100_000).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(50),
  search: z.string().trim().max(191).optional(),
  status: z.enum(INVOICE_STATUSES).optional(),
  orderId: z.uuid().optional(),
  sortField: z.enum(Object.keys(SORT_COLUMNS) as [keyof typeof SORT_COLUMNS]).default('issueDate'),
  sortDir: z.enum(['asc', 'desc']).default('desc'),
})
const createSchema = z.object({ orderId: z.uuid(), today: z.iso.date().optional() })

export async function GET(req: Request) {
  return answer(req, async ({ ctx, reach }) => {
    const query = listSchema.parse(Object.fromEntries(new URL(req.url).searchParams))
    return NextResponse.json(await listInvoices(ctx.container, reach, query))
  })
}

export async function POST(req: Request) {
  return answer(req, async ({ ctx, reach, organizationId, userId, translate }) => {
    const { orderId, today } = createSchema.parse(await readBody(req))
    const guard = await runRouteMutationGuards({
      container: ctx.container,
      req,
      auth: { tenantId: reach.tenantId, organizationId: (await companyOfRecord(ctx.container, reach, 'order', orderId)) ?? organizationId, userId },
      input: { resourceKind: 'sales.invoice', resourceId: null, operation: 'create', mutationPayload: { orderId } },
    })
    if (!guard.ok) return guard.response
    const saved = await createInvoiceFromOrder({ orderId, today, ...reach }, ctx, translate)
    await guard.runAfterSuccess()
    return withUndo(NextResponse.json({ id: saved.result.invoiceId }, { status: 201 }), saved)
  })
}

export const openApi: OpenApiRouteDoc = {
  tag: 'Invoices',
  summary: 'Invoices for orders',
  methods: {
    GET: {
      summary: 'List invoices',
      query: listSchema,
      responses: [{ status: 200, description: 'Invoices with their status and balance', schema: z.object({ items: z.array(z.record(z.string(), z.unknown())), total: z.number() }) }],
    },
    POST: {
      summary: 'Create an invoice from an order',
      requestBody: { contentType: 'application/json', schema: createSchema },
      responses: [
        { status: 201, description: 'Invoice created', schema: z.object({ id: z.uuid() }) },
        { status: 404, description: 'Order not found', schema: errorSchema },
        { status: 422, description: 'The order cannot be invoiced', schema: errorSchema },
      ],
    },
  },
}
