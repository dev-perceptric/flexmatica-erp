import { NextResponse } from 'next/server'
import type { OpenApiRouteDoc } from '@open-mercato/shared/lib/openapi'
import { answer, change, documented, readBody } from '../../../../lib/http'
import { clearSchema, importSchema } from '../../data/validators'
import { listBankAccounts } from '../../lib/bank'
import { openBooks, POST_ENTRIES, VIEW } from '../../lib/routes'

export const metadata = { GET: VIEW, POST: POST_ENTRIES, DELETE: POST_ENTRIES }

export const GET = (req: Request) => answer(req, async (visit) => {
  const { scope, currency } = await openBooks(visit, { fresh: true })
  return NextResponse.json({ items: await listBankAccounts(visit.ctx.container, scope, currency) })
})

export const POST = (req: Request) => answer(req, async (visit) => {
  // The newest documents first, so lines from the bank can find their entry right away.
  const { scope } = await openBooks(visit, { fresh: true })
  const input = importSchema.parse(await readBody(req))
  return change(visit, req, { command: 'accounting.bank.import', input, kind: 'accounting.account', id: input.accountId, operation: 'custom', organizationId: scope.organizationId })
})

export const DELETE = (req: Request) => answer(req, async (visit) => {
  const { scope } = await openBooks(visit)
  const input = clearSchema.parse(await readBody(req))
  return change(visit, req, { command: 'accounting.bank.clear', input, kind: 'accounting.account', id: input.accountId, operation: 'custom', organizationId: scope.organizationId })
})

export const openApi: OpenApiRouteDoc = {
  tag: 'Accounting',
  summary: 'Bank accounts',
  methods: {
    GET: { summary: 'List bank accounts with what is still open', responses: [documented.one, documented.refused] },
    POST: { summary: 'Add lines from a bank file', requestBody: { contentType: 'application/json', schema: importSchema }, responses: [documented.saved, documented.refused] },
    DELETE: { summary: 'Remove the lines nobody matched yet', requestBody: { contentType: 'application/json', schema: clearSchema }, responses: [documented.saved, documented.refused] },
  },
}
