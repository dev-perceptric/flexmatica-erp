import { NextResponse } from 'next/server'
import { z } from 'zod'
import type { OpenApiRouteDoc } from '@open-mercato/shared/lib/openapi'
import { answer, change, documented, idFrom, pagingSchema, queryOf, readBody, type RecordRoute } from '../../../../../../lib/http'
import { bankLineSchema } from '../../../../data/validators'
import { listCandidates } from '../../../../lib/bank'
import { openBooks, POST_ENTRIES, VIEW } from '../../../../lib/routes'

export const metadata = { GET: VIEW, PUT: POST_ENTRIES }

const query = z.object({ search: pagingSchema.search })

export const GET = (req: Request, route: RecordRoute) => answer(req, async (visit) => {
  const { scope } = await openBooks(visit)
  return NextResponse.json({ items: await listCandidates(visit.ctx.container, scope, await idFrom(route), query.parse(queryOf(req)).search) })
})

export const PUT = (req: Request, route: RecordRoute) => answer(req, async (visit) => {
  const [id, { scope }, body] = await Promise.all([idFrom(route), openBooks(visit), readBody(req)])
  return change(visit, req, { command: 'accounting.bank.change', input: bankLineSchema.parse({ ...(body as object), id }), kind: 'accounting.bank_line', id, operation: 'update', organizationId: scope.organizationId })
})

export const openApi: OpenApiRouteDoc = {
  tag: 'Accounting',
  summary: 'One bank line',
  methods: {
    GET: { summary: 'List entries this bank line can belong to', query, responses: [documented.one, documented.refused] },
    PUT: { summary: 'Match, record, ignore or reopen a bank line', requestBody: { contentType: 'application/json', schema: bankLineSchema }, responses: [documented.saved, documented.missing, documented.changed, documented.refused] },
  },
}
