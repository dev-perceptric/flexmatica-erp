import { NextResponse } from 'next/server'
import { z } from 'zod'
import { runRouteMutationGuards } from '@open-mercato/shared/lib/crud/route-mutation-guard'
import type { OpenApiRouteDoc } from '@open-mercato/shared/lib/openapi'
import { companyOfRecord } from '../../lib/company'
import { createCreditNote, listCreditNotes } from '../../lib/creditNotes'
import { answer, errorSchema, readBody, withUndo } from '../../../../lib/http'

export const metadata = {
  GET: { requireAuth: true, requireFeatures: ['sales.invoices.manage'] },
  POST: { requireAuth: true, requireFeatures: ['sales.invoices.manage'] },
}

const listSchema = z.object({
  page: z.coerce.number().int().min(1).max(100_000).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(50),
  search: z.string().trim().max(191).optional(),
  invoiceId: z.uuid().optional(),
})
const createSchema = z.strictObject({ invoiceId: z.uuid(), today: z.iso.date().optional(), note: z.string().trim().max(2000).optional() })

export async function GET(req: Request) {
  return answer(req, async ({ ctx, reach }) => {
    const query = listSchema.parse(Object.fromEntries(new URL(req.url).searchParams))
    return NextResponse.json(await listCreditNotes(ctx.container, reach, query))
  })
}

export async function POST(req: Request) {
  return answer(req, async ({ ctx, reach, organizationId, userId, translate }) => {
    const input = createSchema.parse(await readBody(req))
    const guard = await runRouteMutationGuards({
      container: ctx.container,
      req,
      auth: { tenantId: reach.tenantId, organizationId: (await companyOfRecord(ctx.container, reach, 'invoice', input.invoiceId)) ?? organizationId, userId },
      input: { resourceKind: 'sales.credit_memo', resourceId: null, operation: 'create', mutationPayload: input },
    })
    if (!guard.ok) return guard.response
    const saved = await createCreditNote({ ...input, reach }, ctx, translate)
    await guard.runAfterSuccess()
    return withUndo(NextResponse.json({ id: saved.result.creditMemoId }, { status: 201 }), saved)
  })
}

export const openApi: OpenApiRouteDoc = {
  tag: 'Invoices',
  summary: 'Credit notes for invoices',
  methods: {
    GET: {
      summary: 'List credit notes',
      query: listSchema,
      responses: [{ status: 200, description: 'Credit notes', schema: z.object({ items: z.array(z.record(z.string(), z.unknown())), total: z.number() }) }],
    },
    POST: {
      summary: 'Credit what the order has dropped by since it was invoiced',
      requestBody: { contentType: 'application/json', schema: createSchema },
      responses: [
        { status: 201, description: 'Credit note created', schema: z.object({ id: z.uuid() }) },
        { status: 404, description: 'Invoice not found', schema: errorSchema },
        { status: 422, description: 'There is nothing to credit', schema: errorSchema },
      ],
    },
  },
}
