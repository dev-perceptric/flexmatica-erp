import { NextResponse } from 'next/server'
import type { OpenApiRouteDoc } from '@open-mercato/shared/lib/openapi'
import { answer, change, documented, idFrom, readBody, type RecordRoute, type Visit } from '../../../../../lib/http'
import { orderUpdateSchema } from '../../../data/validators'
import { scopeOrRefuse } from '../../../lib/access'
import { readOrderView } from '../../../lib/orderView'

export const metadata = {
  GET: { requireAuth: true, requireFeatures: ['purchasing.orders.view'] },
  PUT: { requireAuth: true, requireFeatures: ['purchasing.orders.manage'] },
  DELETE: { requireAuth: true, requireFeatures: ['purchasing.orders.manage'] },
}

export const GET = (req: Request, route: RecordRoute) =>
  answer(req, async (visit) => {
    const id = await idFrom(route)
    return NextResponse.json(await readOrderView(visit, await scopeOrRefuse(visit, 'purchasing_orders', id), id))
  })

async function save(visit: Visit, req: Request, route: RecordRoute, command: 'update' | 'delete') {
  const id = await idFrom(route)
  const { organizationId } = await scopeOrRefuse(visit, 'purchasing_orders', id)
  const input = command === 'update' ? { ...((await readBody(req)) as object), id } : { id }
  return change(visit, req, { command: `purchasing.orders.${command}`, input, kind: 'purchasing.order', id, operation: command === 'update' ? 'update' : 'delete', organizationId })
}

export const PUT = (req: Request, route: RecordRoute) => answer(req, (visit) => save(visit, req, route, 'update'))
export const DELETE = (req: Request, route: RecordRoute) => answer(req, (visit) => save(visit, req, route, 'delete'))

export const openApi: OpenApiRouteDoc = {
  tag: 'Purchasing',
  summary: 'One purchase order',
  methods: {
    GET: { summary: 'Get a purchase order', responses: [documented.one, documented.missing] },
    PUT: { summary: 'Change a purchase order', requestBody: { contentType: 'application/json', schema: orderUpdateSchema.omit({ id: true }) }, responses: [documented.saved, documented.missing, documented.changed, documented.refused] },
    DELETE: { summary: 'Delete a draft or canceled purchase order', responses: [documented.saved, documented.missing, documented.refused] },
  },
}
