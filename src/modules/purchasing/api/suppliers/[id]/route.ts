import { NextResponse } from 'next/server'
import type { OpenApiRouteDoc } from '@open-mercato/shared/lib/openapi'
import { answer, change, documented, idFrom, readBody, type RecordRoute, type Visit } from '../../../../../lib/http'
import { supplierUpdateSchema } from '../../../data/validators'
import { readKit } from '../../../../../lib/documentCommands'
import { scopeOrRefuse } from '../../../lib/access'
import { loadSupplier } from '../../../lib/suppliers'

export const metadata = {
  GET: { requireAuth: true, requireFeatures: ['purchasing.suppliers.view'] },
  PUT: { requireAuth: true, requireFeatures: ['purchasing.suppliers.manage'] },
  DELETE: { requireAuth: true, requireFeatures: ['purchasing.suppliers.manage'] },
}

export const GET = (req: Request, route: RecordRoute) =>
  answer(req, async (visit) => {
    const id = await idFrom(route)
    return NextResponse.json(await loadSupplier(readKit(visit, await scopeOrRefuse(visit, 'purchasing_suppliers', id)), id))
  })

async function save(visit: Visit, req: Request, route: RecordRoute, command: 'update' | 'delete') {
  const id = await idFrom(route)
  const { organizationId } = await scopeOrRefuse(visit, 'purchasing_suppliers', id)
  const input = command === 'update' ? { ...((await readBody(req)) as object), id } : { id }
  return change(visit, req, { command: `purchasing.suppliers.${command}`, input, kind: 'purchasing.supplier', id, operation: command === 'update' ? 'update' : 'delete', organizationId })
}

export const PUT = (req: Request, route: RecordRoute) => answer(req, (visit) => save(visit, req, route, 'update'))
export const DELETE = (req: Request, route: RecordRoute) => answer(req, (visit) => save(visit, req, route, 'delete'))

export const openApi: OpenApiRouteDoc = {
  tag: 'Purchasing',
  summary: 'One supplier',
  methods: {
    GET: { summary: 'Get a supplier', responses: [documented.one, documented.missing] },
    PUT: { summary: 'Change a supplier', requestBody: { contentType: 'application/json', schema: supplierUpdateSchema.omit({ id: true }) }, responses: [documented.saved, documented.missing, documented.changed, documented.refused] },
    DELETE: { summary: 'Delete a supplier without purchase orders or bills', responses: [documented.saved, documented.missing, documented.refused] },
  },
}
