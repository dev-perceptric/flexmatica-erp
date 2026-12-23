import type { OpenApiRouteDoc } from '@open-mercato/shared/lib/openapi'
import { answer, change, documented, idFrom, readBody, type RecordRoute } from '../../../../../../lib/http'
import { reverseSchema } from '../../../../data/validators'
import { openBooks, POST_ENTRIES } from '../../../../lib/routes'

export const metadata = { POST: POST_ENTRIES }

export const POST = (req: Request, route: RecordRoute) => answer(req, async (visit) => {
  const [id, { scope }, body] = await Promise.all([idFrom(route), openBooks(visit), readBody(req)])
  return change(visit, req, { command: 'accounting.entries.reverse', input: reverseSchema.parse({ ...(body as object), id }), kind: 'accounting.entry', id, operation: 'custom', organizationId: scope.organizationId })
})

export const openApi: OpenApiRouteDoc = {
  tag: 'Accounting',
  summary: 'Reverse a journal entry',
  methods: { POST: { summary: 'Add an entry that takes this one back', requestBody: { contentType: 'application/json', schema: reverseSchema.omit({ id: true }) }, responses: [documented.saved, documented.missing, documented.refused] } },
}
