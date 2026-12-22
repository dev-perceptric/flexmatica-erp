import { NextResponse } from 'next/server'
import { z } from 'zod'
import { resolveOrganizationScopeForRequest } from '@open-mercato/core/modules/directory/utils/organizationScope'
import { getAuthFromRequest } from '@open-mercato/shared/lib/auth/server'
import type { CommandRuntimeContext } from '@open-mercato/shared/lib/commands'
import { getCommandInterceptorHttpRejection } from '@open-mercato/shared/lib/commands/errors'
import { serializeOperationMetadata } from '@open-mercato/shared/lib/commands/operationMetadata'
import type { CommandExecuteResult } from '@open-mercato/shared/lib/commands/types'
import { CrudHttpError, isCrudHttpError } from '@open-mercato/shared/lib/crud/errors'
import { createRequestContainer } from '@open-mercato/shared/lib/di/container'
import { resolveTranslations } from '@open-mercato/shared/lib/i18n/server'
import { createLogger } from '@open-mercato/shared/lib/logger'

const logger = createLogger('app-api')

export type Translate = Awaited<ReturnType<typeof resolveTranslations>>['translate']
/** The companies a signed-in user may see right now. `organizationIds` is undefined for every company of the tenant. */
export type Reach = { tenantId: string; organizationIds: string[] | undefined }
export type Visit = { ctx: CommandRuntimeContext; reach: Reach; organizationId: string | null; userId: string; translate: Translate }

async function enter(req: Request): Promise<Visit> {
  const [container, auth, { translate }] = await Promise.all([createRequestContainer(), getAuthFromRequest(req), resolveTranslations()])
  if (!auth?.tenantId) throw new CrudHttpError(401, { error: translate('app.errors.signedOut', 'Please sign in.') })
  const scope = await resolveOrganizationScopeForRequest({ container, auth, request: req })
  const organizationId = scope.selectedId ?? auth.orgId ?? null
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
  return { ctx, reach: { tenantId: auth.tenantId, organizationIds }, organizationId, userId: auth.sub, translate }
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

export const errorSchema = z.object({ error: z.string() })
