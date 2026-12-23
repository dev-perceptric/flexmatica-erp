import { NextResponse } from 'next/server'
import { z } from 'zod'
import { resolveOrganizationScopeForRequest } from '@open-mercato/core/modules/directory/utils/organizationScope'
import { getAuthFromRequest, type AuthContext } from '@open-mercato/shared/lib/auth/server'
import type { CommandBus, CommandRuntimeContext } from '@open-mercato/shared/lib/commands'
import { getCommandInterceptorHttpRejection } from '@open-mercato/shared/lib/commands/errors'
import { serializeOperationMetadata } from '@open-mercato/shared/lib/commands/operationMetadata'
import type { CommandExecuteResult } from '@open-mercato/shared/lib/commands/types'
import { CrudHttpError, isCrudHttpError } from '@open-mercato/shared/lib/crud/errors'
import { runRouteMutationGuards } from '@open-mercato/shared/lib/crud/route-mutation-guard'
import { createRequestContainer } from '@open-mercato/shared/lib/di/container'
import { resolveTranslations } from '@open-mercato/shared/lib/i18n/server'
import { createLogger } from '@open-mercato/shared/lib/logger'
import { personOf } from './commandScope'

const logger = createLogger('app-api')

export type Translate = Awaited<ReturnType<typeof resolveTranslations>>['translate']
/** The companies a signed-in user may see right now. `organizationIds` is undefined for every company of the tenant. */
export type Reach = { tenantId: string; organizationIds: string[] | undefined }
/** `userId` is what permissions are checked with. `personId` is who gets saved with a record. */
export type Visit = { ctx: CommandRuntimeContext; reach: Reach; organizationId: string | null; userId: string; personId: string | null; translate: Translate }

/**
 * The company to work in when none is selected: the user's own, or the first one they may use. A superadmin who looks
 * at another tenant has no company of their own there.
 */
function usualCompany(auth: NonNullable<AuthContext>, allowed: string[] | null | undefined): string | null {
  const isAway = Boolean(auth.actorTenantId) && auth.actorTenantId !== auth.tenantId
  if (auth.orgId && !isAway && (!Array.isArray(allowed) || allowed.includes(auth.orgId))) return auth.orgId
  return allowed?.[0] ?? null
}

async function enter(req: Request): Promise<Visit> {
  const [container, auth, { translate }] = await Promise.all([createRequestContainer(), getAuthFromRequest(req), resolveTranslations()])
  if (!auth?.tenantId) throw new CrudHttpError(401, { error: translate('app.errors.signedOut', 'Please sign in.') })
  const scope = await resolveOrganizationScopeForRequest({ container, auth, request: req })
  // Someone lost access to the company they still have selected. Saving in another one would surprise them.
  if (scope.selectionRejected && req.method !== 'GET') throw new CrudHttpError(403, { error: translate('app.errors.companyGone', 'You can’t work in this company anymore. Choose another one at the top of the page.') })
  const organizationId = scope.selectedId ?? usualCompany(auth, scope.allowedIds)
  // Like the order list: a selected company includes the companies under it, and no limit means every company.
  const organizationIds = scope.filterIds ?? (scope.allowedIds === null ? undefined : organizationId ? [organizationId] : [])
  const ctx: CommandRuntimeContext = {
    container,
    auth,
    organizationScope: scope,
    selectedOrganizationId: organizationId,
    organizationIds: organizationIds ?? null,
    request: req,
  }
  return { ctx, reach: { tenantId: auth.tenantId, organizationIds }, organizationId, userId: auth.sub, personId: personOf(auth), translate }
}

/** Runs a route for a signed-in user and turns every kind of refusal into a clear answer. */
export async function answer(req: Request, work: (visit: Visit) => Promise<Response>): Promise<Response> {
  try {
    return await work(await enter(req))
  } catch (err) {
    if (isCrudHttpError(err)) return NextResponse.json(err.body, { status: err.status })
    const refusal = getCommandInterceptorHttpRejection(err)
    if (refusal) return NextResponse.json(refusal.body, { status: refusal.status })
    const { translate } = await resolveTranslations()
    if (err instanceof z.ZodError) {
      return NextResponse.json({ error: translate('app.errors.invalid', 'Please check the values and try again.'), details: err.issues }, { status: 400 })
    }
    logger.error('Request failed', { path: new URL(req.url).pathname, err })
    return NextResponse.json({ error: translate('app.errors.failed', 'Something went wrong. Please try again.') }, { status: 500 })
  }
}

export const readBody = (req: Request): Promise<unknown> => req.json().catch(() => null)

/** Adds what the app needs to offer "Undo" after a change. */
export function withUndo(response: Response, { logEntry }: Pick<CommandExecuteResult<unknown>, 'logEntry'>): Response {
  if (!logEntry?.undoToken || !logEntry.id || !logEntry.commandId) return response
  response.headers.set('x-om-operation', serializeOperationMetadata({
    id: logEntry.id,
    undoToken: logEntry.undoToken,
    commandId: logEntry.commandId,
    actionLabel: logEntry.actionLabel ?? null,
    resourceKind: logEntry.resourceKind ?? '',
    resourceId: logEntry.resourceId ?? null,
    executedAt: new Date(logEntry.createdAt ?? Date.now()).toISOString(),
  }))
  return response
}

/** The one company a new record belongs to. */
export function companyOf({ reach, organizationId, translate }: Visit): { tenantId: string; organizationId: string } {
  if (!organizationId) throw new CrudHttpError(400, { error: translate('app.errors.chooseCompany', 'Choose a company first.') })
  return { tenantId: reach.tenantId, organizationId }
}

type Change = {
  command: string
  input: unknown
  /** The kind of record this changes, for example `purchasing.order`. */
  kind: string
  /** Null for a new record. */
  id: string | null
  operation: 'create' | 'update' | 'delete' | 'custom'
  /** The company the record belongs to. The command works in that company, whichever one is selected. */
  organizationId: string
}

/** Runs one command for a route. Other modules can refuse it first, and the answer lets the user undo it. */
export async function change({ ctx, reach, userId }: Visit, req: Request, { command, input, kind, id, operation, organizationId }: Change): Promise<Response> {
  const guard = await runRouteMutationGuards({
    container: ctx.container,
    req,
    auth: { tenantId: reach.tenantId, organizationId, userId },
    input: { resourceKind: kind, resourceId: id, operation, mutationPayload: (input ?? {}) as Record<string, unknown> },
  })
  if (!guard.ok) return guard.response
  const saved = await ctx.container.resolve<CommandBus>('commandBus').execute<unknown, { id: string }>(command, {
    input,
    ctx: { ...ctx, selectedOrganizationId: organizationId },
  })
  await guard.runAfterSuccess()
  return withUndo(NextResponse.json({ id: saved.result.id }, { status: id ? 200 : 201 }), saved)
}

export type RecordRoute = { params: { id: string } | Promise<{ id: string }> }
export const idFrom = async ({ params }: RecordRoute): Promise<string> => z.uuid().parse((await params).id)
export const queryOf = (req: Request): Record<string, string> => Object.fromEntries(new URL(req.url).searchParams)

/** For lists: `true` and `false` in the address of the request. */
export const flagSchema = z.enum(['true', 'false']).transform((value) => value === 'true')
export const pagingSchema = {
  page: z.coerce.number().int().min(1).max(100_000).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(50),
  search: z.string().trim().max(191).optional(),
  sortDir: z.enum(['asc', 'desc']).default('desc'),
}

export const errorSchema = z.object({ error: z.string() })
const anyRecord = z.record(z.string(), z.unknown())

/** The answers these routes give, for the API documentation. */
export const documented = {
  list: { status: 200, description: 'One page of records', schema: z.object({ items: z.array(anyRecord), total: z.number(), page: z.number(), pageSize: z.number(), totalPages: z.number() }) },
  one: { status: 200, description: 'The record', schema: anyRecord },
  created: { status: 201, description: 'Created', schema: z.object({ id: z.uuid() }) },
  saved: { status: 200, description: 'Saved', schema: z.object({ id: z.uuid() }) },
  missing: { status: 404, description: 'Not found', schema: errorSchema },
  changed: { status: 409, description: 'Someone else changed it first', schema: errorSchema },
  refused: { status: 422, description: 'Not possible right now', schema: errorSchema },
}
