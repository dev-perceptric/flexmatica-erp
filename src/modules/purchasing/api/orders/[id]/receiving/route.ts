import { NextResponse } from 'next/server'
import type { OpenApiRouteDoc } from '@open-mercato/shared/lib/openapi'
import { answer, documented, idFrom, type RecordRoute } from '../../../../../../lib/http'
import { readKit } from '../../../../../../lib/documentCommands'
import { scopeOrRefuse } from '../../../../lib/access'
import { orderOrRefuse } from '../../../../lib/orders'
import { readReceivingNeeds } from '../../../../lib/receipts'

export const metadata = { GET: { requireAuth: true, requireFeatures: ['purchasing.receipts.manage'] } }

export const GET = (req: Request, route: RecordRoute) =>
  answer(req, async (visit) => {
    const id = await idFrom(route)
    const scope = await scopeOrRefuse(visit, 'purchasing_orders', id)
    const order = await orderOrRefuse(readKit(visit, scope), id)
    return NextResponse.json(await readReceivingNeeds(visit.ctx.container, scope, order.lines.flatMap((line) => (line.variantId ? [line.variantId] : []))))
  })

export const openApi: OpenApiRouteDoc = {
  tag: 'Purchasing',
  summary: 'What is needed to receive goods',
  methods: { GET: { summary: 'Get the shelves goods can go on, and what each product needs', responses: [documented.one, documented.missing] } },
}
