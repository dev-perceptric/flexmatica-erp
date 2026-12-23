import { NextResponse } from 'next/server'
import type { OpenApiRouteDoc } from '@open-mercato/shared/lib/openapi'
import { answer, change, documented, idFrom, readBody, type RecordRoute } from '../../../../../lib/http'
import { scopeOrRefuse } from '../../../../purchasing/lib/access'
import { billAccountsSchema } from '../../../data/validators'
import { readBillAccounts } from '../../../lib/billAccounts'
import { refreshBooks } from '../../../lib/post'
import { POST_ENTRIES, VIEW } from '../../../lib/routes'

export const metadata = { GET: VIEW, PUT: POST_ENTRIES }

export const GET = (req: Request, route: RecordRoute) => answer(req, async (visit) => {
  const id = await idFrom(route)
  const scope = await scopeOrRefuse(visit, 'purchasing_bills', id)
  await refreshBooks(visit.ctx.container, scope)
  return NextResponse.json(await readBillAccounts(visit.ctx.container, scope, id))
})

export const PUT = (req: Request, route: RecordRoute) => answer(req, async (visit) => {
  const id = await idFrom(route)
  const scope = await scopeOrRefuse(visit, 'purchasing_bills', id)
  const input = billAccountsSchema.parse({ ...((await readBody(req)) as object), id })
  const saved = await change(visit, req, { command: 'accounting.bills.sort', input, kind: 'purchasing.bill', id, operation: 'update', organizationId: scope.organizationId })
  if (saved.ok) await refreshBooks(visit.ctx.container, scope)
  return saved
})

export const openApi: OpenApiRouteDoc = {
  tag: 'Accounting',
  summary: 'Accounts of a supplier bill',
  methods: {
    GET: { summary: 'Get where the lines of a supplier bill go in the books', responses: [documented.one, documented.missing] },
    PUT: { summary: 'Choose accounts for the lines of a supplier bill', requestBody: { contentType: 'application/json', schema: billAccountsSchema.omit({ id: true }) }, responses: [documented.saved, documented.missing, documented.changed, documented.refused] },
  },
}
