import { NextResponse } from 'next/server'
import { z } from 'zod'
import type { OpenApiRouteDoc } from '@open-mercato/shared/lib/openapi'
import { answer, change, documented, pagingSchema, queryOf, readBody } from '../../../../lib/http'
import { entrySchema } from '../../data/validators'
import { listEntries } from '../../lib/entries'
import { openBooks, POST_ENTRIES, VIEW } from '../../lib/routes'
import { POSTING_KINDS } from '../../types'

export const metadata = { GET: VIEW, POST: POST_ENTRIES }

const listSchema = z.object({
  ...pagingSchema,
  kind: z.enum(['manual', ...POSTING_KINDS]).optional(),
  from: z.iso.date().optional(),
  to: z.iso.date().optional(),
  sortField: z.enum(['number', 'day']).default('number'),
})

export const GET = (req: Request) => answer(req, async (visit) => {
  const { scope, currency } = await openBooks(visit, { fresh: true })
  return NextResponse.json(await listEntries(visit.ctx.container, scope, currency, listSchema.parse(queryOf(req))))
})

export const POST = (req: Request) => answer(req, async (visit) => {
  const { scope } = await openBooks(visit)
  return change(visit, req, { command: 'accounting.entries.post', input: entrySchema.parse(await readBody(req)), kind: 'accounting.entry', id: null, operation: 'create', organizationId: scope.organizationId })
})

export const openApi: OpenApiRouteDoc = {
  tag: 'Accounting',
  summary: 'Journal entries',
  methods: {
    GET: { summary: 'List journal entries', query: listSchema, responses: [documented.list, documented.refused] },
    POST: { summary: 'Add a journal entry by hand', requestBody: { contentType: 'application/json', schema: entrySchema }, responses: [documented.created, documented.refused] },
  },
}
