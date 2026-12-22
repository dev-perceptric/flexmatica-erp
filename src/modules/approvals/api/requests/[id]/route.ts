import { z } from 'zod'
import type { OpenApiRouteDoc } from '@open-mercato/shared/lib/openapi'
import { answer, change, documented, idFrom, readBody, type RecordRoute } from '../../../../../lib/http'
import { approveSchema, declineSchema } from '../../../data/validators'
import { requestOrRefuse } from '../../../lib/requests'

export const metadata = {
  PUT: { requireAuth: true, requireFeatures: ['approvals.decide'] },
  // People take back their own request. The command checks that it is theirs.
  DELETE: { requireAuth: true },
}

const decisionSchema = z.discriminatedUnion('decision', [
  approveSchema.omit({ id: true }).extend({ decision: z.literal('approve') }),
  declineSchema.omit({ id: true }).extend({ decision: z.literal('decline') }),
])

export const PUT = (req: Request, route: RecordRoute) =>
  answer(req, async (visit) => {
    const id = await idFrom(route)
    const { decision, ...input } = decisionSchema.parse(await readBody(req))
    const { organizationId } = await requestOrRefuse(visit, id)
    return change(visit, req, { command: `approvals.requests.${decision}`, input: { ...input, id }, kind: 'approvals.request', id, operation: 'custom', organizationId })
  })

export const DELETE = (req: Request, route: RecordRoute) =>
  answer(req, async (visit) => {
    const id = await idFrom(route)
    const { organizationId } = await requestOrRefuse(visit, id)
    return change(visit, req, { command: 'approvals.requests.withdraw', input: { id }, kind: 'approvals.request', id, operation: 'custom', organizationId })
  })

export const openApi: OpenApiRouteDoc = {
  tag: 'Approvals',
  summary: 'One approval request',
  methods: {
    PUT: { summary: 'Approve or decline', requestBody: { contentType: 'application/json', schema: decisionSchema }, responses: [documented.saved, documented.missing, documented.changed, documented.refused] },
    DELETE: { summary: 'Take back your own request', responses: [documented.saved, documented.missing] },
  },
}
