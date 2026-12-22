import { NextResponse } from 'next/server'
import { z } from 'zod'
import type { EntityManager } from '@mikro-orm/postgresql'
import { SalesOrder, SalesReturn } from '@open-mercato/core/modules/sales/data/entities'
import type { CommandBus } from '@open-mercato/shared/lib/commands'
import { CrudHttpError } from '@open-mercato/shared/lib/crud/errors'
import { runRouteMutationGuards } from '@open-mercato/shared/lib/crud/route-mutation-guard'
import type { OpenApiRouteDoc } from '@open-mercato/shared/lib/openapi'
import { answer, errorSchema, readBody, withUndo, type Visit } from '../../../../lib/http'
import { checkSchema, reopenSchema } from '../../data/validators'
import { listReturnedGoods } from '../../lib/returns'

export const metadata = {
  GET: { requireAuth: true, requireFeatures: ['sales.returns.view'] },
  POST: { requireAuth: true, requireFeatures: ['stock_shipping.returns.check'] },
  DELETE: { requireAuth: true, requireFeatures: ['stock_shipping.returns.check'] },
}

const querySchema = z.object({ orderId: z.uuid() })
const inReach = ({ reach }: Visit) => ({ tenantId: reach.tenantId, deletedAt: null, ...(reach.organizationIds ? { organizationId: { $in: reach.organizationIds } } : {}) })

export async function GET(req: Request) {
  return answer(req, async (visit) => {
    const { orderId } = querySchema.parse(Object.fromEntries(new URL(req.url).searchParams))
    const order = await visit.ctx.container.resolve<EntityManager>('em').fork().findOne(SalesOrder, { id: orderId, ...inReach(visit) }, { fields: ['id', 'organizationId'] })
    if (!order) throw new CrudHttpError(404, { error: visit.translate('stock_shipping.errors.orderNotFound', 'We could not find this order.') })
    return NextResponse.json({ items: await listReturnedGoods(visit.ctx.container, orderId, { tenantId: visit.reach.tenantId, organizationId: order.organizationId }) })
  })
}

async function run(req: Request, command: 'check' | 'reopen', schema: typeof checkSchema | typeof reopenSchema) {
  return answer(req, async (visit) => {
    const { ctx, reach, userId, translate } = visit
    const input = schema.parse(await readBody(req))
    const found = await ctx.container.resolve<EntityManager>('em').fork().findOne(SalesReturn, { id: input.returnId, ...inReach(visit) }, { fields: ['id', 'organizationId'] })
    if (!found) throw new CrudHttpError(404, { error: translate('stock_shipping.errors.returnNotFound', 'We could not find this return.') })
    const guard = await runRouteMutationGuards({
      container: ctx.container,
      req,
      auth: { tenantId: reach.tenantId, organizationId: found.organizationId, userId },
      input: { resourceKind: 'sales.return', resourceId: found.id, operation: 'custom', mutationPayload: input },
    })
    if (!guard.ok) return guard.response
    const saved = await ctx.container.resolve<CommandBus>('commandBus').execute(`stock_shipping.returns.${command}`, {
      input,
      ctx: { ...ctx, selectedOrganizationId: found.organizationId },
    })
    await guard.runAfterSuccess()
    return withUndo(NextResponse.json({ id: found.id }), saved)
  })
}

export const POST = (req: Request) => run(req, 'check', checkSchema)
export const DELETE = (req: Request) => run(req, 'reopen', reopenSchema)

const done = [
  { status: 200, description: 'Saved', schema: z.object({ id: z.uuid() }) },
  { status: 404, description: 'Return not found', schema: errorSchema },
  { status: 422, description: 'Not possible right now', schema: errorSchema },
]
export const openApi: OpenApiRouteDoc = {
  tag: 'Stock',
  summary: 'Goods customers sent back',
  methods: {
    GET: { summary: 'List the returned goods of an order', query: querySchema, responses: [{ status: 200, description: 'Returned goods', schema: z.object({ items: z.array(z.record(z.string(), z.unknown())) }) }] },
    POST: { summary: 'Put checked goods back on the shelf', requestBody: { contentType: 'application/json', schema: checkSchema }, responses: done },
    DELETE: { summary: 'Reopen the check and take the goods off the shelf again', requestBody: { contentType: 'application/json', schema: reopenSchema }, responses: done },
  },
}
