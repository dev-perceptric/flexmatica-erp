import type { OpenApiRouteDoc } from '@open-mercato/shared/lib/openapi'
import { answer, change, documented, idFrom, readBody, type RecordRoute } from '../../../../../../lib/http'
import { billPaySchema, billUnpaySchema } from '../../../../data/validators'
import { scopeOrRefuse } from '../../../../lib/access'

export const metadata = {
  POST: { requireAuth: true, requireFeatures: ['purchasing.bills.manage'] },
  DELETE: { requireAuth: true, requireFeatures: ['purchasing.bills.manage'] },
}

const run = (req: Request, route: RecordRoute, command: 'pay' | 'unpay') =>
  answer(req, async (visit) => {
    const id = await idFrom(route)
    const { organizationId } = await scopeOrRefuse(visit, 'purchasing_bills', id)
    const input = { ...((await readBody(req)) as object), id }
    return change(visit, req, { command: `purchasing.bills.${command}`, input, kind: 'purchasing.bill', id, operation: 'custom', organizationId })
  })

export const POST = (req: Request, route: RecordRoute) => run(req, route, 'pay')
export const DELETE = (req: Request, route: RecordRoute) => run(req, route, 'unpay')

export const openApi: OpenApiRouteDoc = {
  tag: 'Purchasing',
  summary: 'Payments on a supplier bill',
  methods: {
    POST: { summary: 'Record a payment', requestBody: { contentType: 'application/json', schema: billPaySchema.omit({ id: true }) }, responses: [documented.saved, documented.missing, documented.refused] },
    DELETE: { summary: 'Remove a payment', requestBody: { contentType: 'application/json', schema: billUnpaySchema.omit({ id: true }) }, responses: [documented.saved, documented.missing] },
  },
}
