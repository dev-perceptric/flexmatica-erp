import { NextResponse } from 'next/server'
import { z } from 'zod'
import { CrudHttpError } from '@open-mercato/shared/lib/crud/errors'
import type { OpenApiRouteDoc } from '@open-mercato/shared/lib/openapi'
import { answer, documented, pagingSchema, queryOf } from '../../../../../lib/http'
import { listBankAccounts, listBankLines } from '../../../lib/bank'
import { openBooks, VIEW } from '../../../lib/routes'

export const metadata = { GET: VIEW }

const listSchema = z.object({ accountId: z.uuid(), status: z.enum(['open', 'matched', 'ignored']).default('open'), page: pagingSchema.page, pageSize: pagingSchema.pageSize })

export const GET = (req: Request) => answer(req, async (visit) => {
  const query = listSchema.parse(queryOf(req))
  const { scope, currency } = await openBooks(visit)
  const account = (await listBankAccounts(visit.ctx.container, scope, currency)).find((entry) => entry.id === query.accountId)
  if (!account) throw new CrudHttpError(404, { error: visit.translate('app.errors.notFound', 'This record no longer exists.') })
  return NextResponse.json(await listBankLines(visit.ctx.container, scope, account, query))
})

export const openApi: OpenApiRouteDoc = {
  tag: 'Accounting',
  summary: 'Bank lines',
  methods: { GET: { summary: 'List the lines of a bank account with entries that fit', query: listSchema, responses: [documented.list, documented.missing, documented.refused] } },
}
