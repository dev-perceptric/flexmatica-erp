import { NextResponse } from 'next/server'
import type { OpenApiRouteDoc } from '@open-mercato/shared/lib/openapi'
import { answer, change, documented, readBody } from '../../../../lib/http'
import { accountCreateSchema } from '../../data/validators'
import { listAccounts } from '../../lib/accounts'
import { MANAGE, openBooks, VIEW } from '../../lib/routes'

export const metadata = { GET: VIEW, POST: MANAGE }

export const GET = (req: Request) => answer(req, async (visit) => {
  const { scope } = await openBooks(visit, { fresh: true })
  return NextResponse.json(await listAccounts(visit.ctx.container, scope))
})

export const POST = (req: Request) => answer(req, async (visit) => {
  const { scope } = await openBooks(visit)
  return change(visit, req, { command: 'accounting.accounts.create', input: accountCreateSchema.parse(await readBody(req)), kind: 'accounting.account', id: null, operation: 'create', organizationId: scope.organizationId })
})

export const openApi: OpenApiRouteDoc = {
  tag: 'Accounting',
  summary: 'Accounts',
  methods: {
    GET: { summary: 'List all accounts with their balance today', responses: [documented.one, documented.refused] },
    POST: { summary: 'Add an account', requestBody: { contentType: 'application/json', schema: accountCreateSchema }, responses: [documented.created, documented.changed, documented.refused] },
  },
}
