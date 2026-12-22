import { NextResponse } from 'next/server'
import { z } from 'zod'
import type { CommandBus } from '@open-mercato/shared/lib/commands'
import { CrudHttpError } from '@open-mercato/shared/lib/crud/errors'
import { enforceCommandOptimisticLockWithGuards } from '@open-mercato/shared/lib/crud/optimistic-lock-command'
import { runRouteMutationGuards } from '@open-mercato/shared/lib/crud/route-mutation-guard'
import type { OpenApiRouteDoc } from '@open-mercato/shared/lib/openapi'
import { findCreditNote, readCreditNote } from '../../../lib/creditNotes'
import { withDetails } from '../../../lib/details'
import { answer, errorSchema, readBody, withUndo, type Visit } from '../../../../../lib/http'

export const metadata = {
  GET: { requireAuth: true, requireFeatures: ['sales.invoices.manage'] },
  PUT: { requireAuth: true, requireFeatures: ['sales.invoices.manage'] },
}

const changeSchema = z.strictObject({ cancel: z.literal(true) })
type Params = { params: { id: string } | Promise<{ id: string }> }

const idFrom = async ({ params }: Params) => z.uuid().parse((await params).id)
const missing = (translate: Visit['translate']) => new CrudHttpError(404, { error: translate('invoicing.errors.creditNoteNotFound', 'We could not find this credit note.') })

export async function GET(req: Request, route: Params) {
  return answer(req, async ({ ctx, reach, translate }) => {
    const found = await readCreditNote(ctx.container, reach, await idFrom(route))
    if (!found) throw missing(translate)
    return NextResponse.json(found)
  })
}

export async function PUT(req: Request, route: Params) {
  return answer(req, async ({ ctx, reach, userId, translate }) => {
    const id = await idFrom(route)
    const change = changeSchema.parse(await readBody(req))
    const creditNote = await findCreditNote(ctx.container, reach, id)
    if (!creditNote) throw missing(translate)
    const scope = { tenantId: reach.tenantId, organizationId: creditNote.organizationId }
    const guard = await runRouteMutationGuards({
      container: ctx.container,
      req,
      auth: { ...scope, userId },
      input: { resourceKind: 'sales.credit_memo', resourceId: id, operation: 'update', mutationPayload: change },
    })
    if (!guard.ok) return guard.response
    await enforceCommandOptimisticLockWithGuards(ctx.container, { resourceKind: 'sales.credit_memo', resourceId: id, current: creditNote.updatedAt, request: req })
    const saved = await ctx.container.resolve<CommandBus>('commandBus').execute('sales.credit_memos.update', {
      input: { id, ...scope, metadata: withDetails(creditNote.metadata, { canceledAt: new Date().toISOString() }) },
      ctx: { ...ctx, selectedOrganizationId: scope.organizationId },
    })
    await guard.runAfterSuccess()
    return withUndo(NextResponse.json({ id }), saved)
  })
}

export const openApi: OpenApiRouteDoc = {
  tag: 'Invoices',
  summary: 'One credit note',
  methods: {
    GET: {
      summary: 'Get everything printed on a credit note',
      responses: [
        { status: 200, description: 'The credit note', schema: z.object({ creditNote: z.record(z.string(), z.unknown()) }) },
        { status: 404, description: 'Credit note not found', schema: errorSchema },
      ],
    },
    PUT: {
      summary: 'Cancel the credit note',
      requestBody: { contentType: 'application/json', schema: changeSchema },
      responses: [
        { status: 200, description: 'Canceled', schema: z.object({ id: z.uuid() }) },
        { status: 409, description: 'Someone else changed the credit note', schema: errorSchema },
        { status: 422, description: 'The credit note is already canceled', schema: errorSchema },
      ],
    },
  },
}
