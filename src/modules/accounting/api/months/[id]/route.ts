import { z } from 'zod'
import type { OpenApiRouteDoc } from '@open-mercato/shared/lib/openapi'
import { answer, change, documented, idFrom, readBody, type RecordRoute } from '../../../../../lib/http'
import { MANAGE, openBooks } from '../../../lib/routes'

export const metadata = { PUT: MANAGE }

const lockSchema = z.object({ locked: z.boolean() })

export const PUT = (req: Request, route: RecordRoute) => answer(req, async (visit) => {
  const [id, { scope }, body] = await Promise.all([idFrom(route), openBooks(visit), readBody(req)])
  const { locked } = lockSchema.parse(body)
  return change(visit, req, { command: `accounting.months.${locked ? 'lock' : 'unlock'}`, input: { id }, kind: 'accounting.month', id, operation: 'update', organizationId: scope.organizationId })
})

export const openApi: OpenApiRouteDoc = {
  tag: 'Accounting',
  summary: 'Lock or unlock months',
  methods: { PUT: { summary: 'Lock this month and all before it, or unlock it and all after it', requestBody: { contentType: 'application/json', schema: lockSchema }, responses: [documented.saved, documented.missing, documented.refused] } },
}
