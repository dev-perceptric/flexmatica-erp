import { NextResponse } from 'next/server'
import { z } from 'zod'
import type { EntityManager } from '@mikro-orm/postgresql'
import { SalesInvoice } from '@open-mercato/core/modules/sales/data/entities'
import type { CommandBus } from '@open-mercato/shared/lib/commands'
import { CrudHttpError } from '@open-mercato/shared/lib/crud/errors'
import { enforceCommandOptimisticLockWithGuards } from '@open-mercato/shared/lib/crud/optimistic-lock-command'
import { runRouteMutationGuards } from '@open-mercato/shared/lib/crud/route-mutation-guard'
import type { OpenApiRouteDoc } from '@open-mercato/shared/lib/openapi'
import { readDetails, seal, withDetails } from '../../../lib/details'
import { answer, errorSchema, readBody, withUndo, type Visit } from '../../../../../lib/http'
import { withOrderLock } from '../../../../../lib/orderLock'
import { standingOf } from '../../../lib/links'
import { readInvoice } from '../../../lib/read'

export const metadata = {
  GET: { requireAuth: true, requireFeatures: ['sales.invoices.manage'] },
  PUT: { requireAuth: true, requireFeatures: ['sales.invoices.manage'] },
}

const changeSchema = z.union([
  z.strictObject({ cancel: z.literal(true) }),
  z.strictObject({ dueDate: z.iso.date().optional(), note: z.string().trim().max(2000).optional() }),
])
type Params = { params: { id: string } | Promise<{ id: string }> }

const idFrom = async ({ params }: Params) => z.uuid().parse((await params).id)
const missing = (translate: Visit['translate']) => new CrudHttpError(404, { error: translate('invoicing.errors.notFound', 'We could not find this invoice.') })

export async function GET(req: Request, route: Params) {
  return answer(req, async ({ ctx, reach, translate }) => {
    const found = await readInvoice(ctx.container, reach, await idFrom(route))
    if (!found) throw missing(translate)
    return NextResponse.json(found)
  })
}

export async function PUT(req: Request, route: Params) {
  return answer(req, async ({ ctx, reach, userId, translate }) => {
    const id = await idFrom(route)
    const change = changeSchema.parse(await readBody(req))
    const invoice = await ctx.container.resolve<EntityManager>('em').fork().findOne(SalesInvoice, {
      id,
      tenantId: reach.tenantId,
      deletedAt: null,
      ...(reach.organizationIds ? { organizationId: { $in: reach.organizationIds } } : {}),
    })
    if (!invoice) throw missing(translate)
    const scope = { tenantId: reach.tenantId, organizationId: invoice.organizationId }
    const guard = await runRouteMutationGuards({
      container: ctx.container,
      req,
      auth: { ...scope, userId },
      input: { resourceKind: 'sales.invoice', resourceId: id, operation: 'update', mutationPayload: change },
    })
    if (!guard.ok) return guard.response
    await enforceCommandOptimisticLockWithGuards(ctx.container, { resourceKind: 'sales.invoice', resourceId: id, current: invoice.updatedAt, request: req })
    if (readDetails(invoice.metadata).canceledAt) {
      throw new CrudHttpError(422, { error: translate('invoicing.errors.canceled', 'This invoice is canceled, so it can no longer be changed.') })
    }

    const input = 'cancel' in change
      ? { metadata: withDetails(invoice.metadata, { canceledAt: new Date().toISOString() }) }
      : {
          ...(change.dueDate ? { dueDate: new Date(change.dueDate) } : {}),
          ...(change.note !== undefined ? { metadata: withDetails(invoice.metadata, await seal(ctx.container, scope, { note: change.note })) } : {}),
        }
    const save = () => ctx.container.resolve<CommandBus>('commandBus').execute('sales.invoices.update', {
      input: { id, ...scope, ...input },
      ctx: { ...ctx, selectedOrganizationId: scope.organizationId },
    })
    // Canceling waits for a credit note or a new invoice that someone is making for the same order.
    const orderId = 'cancel' in change ? (await standingOf(ctx.container, id, reach.tenantId))?.orderId : null
    const saved = orderId ? await withOrderLock(ctx.container, `invoicing:${orderId}`, save) : await save()
    await guard.runAfterSuccess()
    return withUndo(NextResponse.json({ id }), saved)
  })
}

export const openApi: OpenApiRouteDoc = {
  tag: 'Invoices',
  summary: 'One invoice',
  methods: {
    GET: {
      summary: 'Get everything printed on an invoice',
      responses: [
        { status: 200, description: 'The invoice', schema: z.object({ invoice: z.record(z.string(), z.unknown()) }) },
        { status: 404, description: 'Invoice not found', schema: errorSchema },
      ],
    },
    PUT: {
      summary: 'Change the due date or note, or cancel the invoice',
      requestBody: { contentType: 'application/json', schema: changeSchema },
      responses: [
        { status: 200, description: 'Saved', schema: z.object({ id: z.uuid() }) },
        { status: 409, description: 'Someone else changed the invoice', schema: errorSchema },
        { status: 422, description: 'The invoice is canceled', schema: errorSchema },
      ],
    },
  },
}
