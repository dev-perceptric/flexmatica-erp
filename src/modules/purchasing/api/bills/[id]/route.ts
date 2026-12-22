import { NextResponse } from 'next/server'
import type { OpenApiRouteDoc } from '@open-mercato/shared/lib/openapi'
import { answer, change, documented, idFrom, readBody, type RecordRoute, type Visit } from '../../../../../lib/http'
import { billUpdateSchema } from '../../../data/validators'
import { scopeOrRefuse } from '../../../lib/access'
import { readBill } from '../../../lib/bills'

export const metadata = {
  GET: { requireAuth: true, requireFeatures: ['purchasing.bills.view'] },
  PUT: { requireAuth: true, requireFeatures: ['purchasing.bills.manage'] },
  DELETE: { requireAuth: true, requireFeatures: ['purchasing.bills.manage'] },
}

export const GET = (req: Request, route: RecordRoute) =>
  answer(req, async (visit) => {
    const id = await idFrom(route)
    return NextResponse.json(await readBill(visit, await scopeOrRefuse(visit, 'purchasing_bills', id), id))
  })

async function save(visit: Visit, req: Request, route: RecordRoute, command: 'update' | 'cancel') {
  const id = await idFrom(route)
  const { organizationId } = await scopeOrRefuse(visit, 'purchasing_bills', id)
  const input = command === 'update' ? { ...((await readBody(req)) as object), id } : { id }
  return change(visit, req, { command: `purchasing.bills.${command}`, input, kind: 'purchasing.bill', id, operation: command === 'update' ? 'update' : 'delete', organizationId })
}

export const PUT = (req: Request, route: RecordRoute) => answer(req, (visit) => save(visit, req, route, 'update'))
export const DELETE = (req: Request, route: RecordRoute) => answer(req, (visit) => save(visit, req, route, 'cancel'))

export const openApi: OpenApiRouteDoc = {
  tag: 'Purchasing',
  summary: 'One supplier bill',
  methods: {
    GET: { summary: 'Get a supplier bill', responses: [documented.one, documented.missing] },
    PUT: { summary: 'Change a supplier bill', requestBody: { contentType: 'application/json', schema: billUpdateSchema.omit({ id: true }) }, responses: [documented.saved, documented.missing, documented.changed, documented.refused] },
    DELETE: { summary: 'Cancel a supplier bill without payments', responses: [documented.saved, documented.missing, documented.refused] },
  },
}
