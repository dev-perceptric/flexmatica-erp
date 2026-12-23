import { NextResponse } from 'next/server'
import { z } from 'zod'
import { CrudHttpError } from '@open-mercato/shared/lib/crud/errors'
import type { OpenApiRouteDoc } from '@open-mercato/shared/lib/openapi'
import { answer, documented, idFrom, pagingSchema, queryOf, type RecordRoute } from '../../../../../../lib/http'
import { openBooks, VIEW } from '../../../../lib/routes'
import { accountLedger } from '../../../../lib/statements'

export const metadata = { GET: VIEW }

const query = z.object({ from: z.iso.date().default('1900-01-01'), to: z.iso.date().default('2999-12-31'), page: pagingSchema.page, pageSize: pagingSchema.pageSize })

export const GET = (req: Request, route: RecordRoute) => answer(req, async (visit) => {
  const id = await idFrom(route)
  const { ask } = await openBooks(visit, { fresh: true })
  const ledger = await accountLedger(ask, id, query.parse(queryOf(req)))
  if (!ledger) throw new CrudHttpError(404, { error: visit.translate('app.errors.notFound', 'This record no longer exists.') })
  return NextResponse.json(ledger)
})

export const openApi: OpenApiRouteDoc = {
  tag: 'Accounting',
  summary: 'What happened on one account',
  methods: { GET: { summary: 'List the lines of an account with a running balance', query, responses: [documented.one, documented.missing, documented.refused] } },
}
