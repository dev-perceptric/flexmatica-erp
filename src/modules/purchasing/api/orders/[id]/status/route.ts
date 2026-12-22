import { z } from 'zod'
import type { OpenApiRouteDoc } from '@open-mercato/shared/lib/openapi'
import { answer, change, documented, idFrom, readBody, type RecordRoute } from '../../../../../../lib/http'
import { scopeOrRefuse } from '../../../../lib/access'

export const metadata = { POST: { requireAuth: true, requireFeatures: ['purchasing.orders.manage'] } }

const stepSchema = z.strictObject({ step: z.enum(['place', 'close', 'cancel', 'reopen']) })

export const POST = (req: Request, route: RecordRoute) =>
  answer(req, async (visit) => {
    const id = await idFrom(route)
    const { step } = stepSchema.parse(await readBody(req))
    const { organizationId } = await scopeOrRefuse(visit, 'purchasing_orders', id)
    return change(visit, req, { command: `purchasing.orders.${step}`, input: { id }, kind: 'purchasing.order', id, operation: 'custom', organizationId })
  })

export const openApi: OpenApiRouteDoc = {
  tag: 'Purchasing',
  summary: 'Move a purchase order along',
  methods: {
    POST: { summary: 'Place, close, cancel or reopen a purchase order', requestBody: { contentType: 'application/json', schema: stepSchema }, responses: [documented.saved, documented.missing, documented.refused] },
  },
}
