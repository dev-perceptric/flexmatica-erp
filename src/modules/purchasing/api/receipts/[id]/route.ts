import type { OpenApiRouteDoc } from '@open-mercato/shared/lib/openapi'
import { answer, change, documented, idFrom, type RecordRoute } from '../../../../../lib/http'
import { scopeOrRefuse } from '../../../lib/access'

export const metadata = { DELETE: { requireAuth: true, requireFeatures: ['purchasing.receipts.manage'] } }

export const DELETE = (req: Request, route: RecordRoute) =>
  answer(req, async (visit) => {
    const id = await idFrom(route)
    const { organizationId } = await scopeOrRefuse(visit, 'purchasing_receipts', id)
    return change(visit, req, { command: 'purchasing.receipts.cancel', input: { id }, kind: 'purchasing.receipt', id, operation: 'delete', organizationId })
  })

export const openApi: OpenApiRouteDoc = {
  tag: 'Purchasing',
  summary: 'One receipt',
  methods: { DELETE: { summary: 'Cancel a receipt and take its goods out of stock again', responses: [documented.saved, documented.missing, documented.changed] } },
}
