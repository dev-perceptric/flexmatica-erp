import type { OpenApiRouteDoc } from '@open-mercato/shared/lib/openapi'
import { answer, change, documented, readBody } from '../../../../lib/http'
import { receiptCreateSchema } from '../../data/validators'
import { scopeOrRefuse } from '../../lib/access'

export const metadata = { POST: { requireAuth: true, requireFeatures: ['purchasing.receipts.manage'] } }

export const POST = (req: Request) =>
  answer(req, async (visit) => {
    const input = receiptCreateSchema.parse(await readBody(req))
    const { organizationId } = await scopeOrRefuse(visit, 'purchasing_orders', input.orderId)
    return change(visit, req, { command: 'purchasing.receipts.create', input, kind: 'purchasing.receipt', id: null, operation: 'create', organizationId })
  })

export const openApi: OpenApiRouteDoc = {
  tag: 'Purchasing',
  summary: 'Goods that came in',
  methods: {
    POST: { summary: 'Receive goods of a purchase order into stock', requestBody: { contentType: 'application/json', schema: receiptCreateSchema }, responses: [documented.created, documented.missing, documented.refused] },
  },
}
