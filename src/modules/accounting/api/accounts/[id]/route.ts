import type { OpenApiRouteDoc } from '@open-mercato/shared/lib/openapi'
import { answer, change, documented, idFrom, readBody, type RecordRoute } from '../../../../../lib/http'
import { accountUpdateSchema } from '../../../data/validators'
import { MANAGE, openBooks } from '../../../lib/routes'

export const metadata = { PUT: MANAGE, DELETE: MANAGE }

export const PUT = (req: Request, route: RecordRoute) => answer(req, async (visit) => {
  const [id, { scope }, body] = await Promise.all([idFrom(route), openBooks(visit), readBody(req)])
  return change(visit, req, { command: 'accounting.accounts.update', input: accountUpdateSchema.parse({ ...(body as object), id }), kind: 'accounting.account', id, operation: 'update', organizationId: scope.organizationId })
})

export const DELETE = (req: Request, route: RecordRoute) => answer(req, async (visit) => {
  const [id, { scope }] = await Promise.all([idFrom(route), openBooks(visit)])
  return change(visit, req, { command: 'accounting.accounts.delete', input: { id }, kind: 'accounting.account', id, operation: 'delete', organizationId: scope.organizationId })
})

export const openApi: OpenApiRouteDoc = {
  tag: 'Accounting',
  summary: 'One account',
  methods: {
    PUT: { summary: 'Change an account', requestBody: { contentType: 'application/json', schema: accountUpdateSchema.omit({ id: true }) }, responses: [documented.saved, documented.missing, documented.changed, documented.refused] },
    DELETE: { summary: 'Delete an account without entries', responses: [documented.saved, documented.missing, documented.changed, documented.refused] },
  },
}
