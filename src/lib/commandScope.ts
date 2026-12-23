import type { CommandRuntimeContext } from '@open-mercato/shared/lib/commands'
import { CrudHttpError } from '@open-mercato/shared/lib/crud/errors'

/** The person behind a request. An API key acts for the person it belongs to, if there is one. */
export function personOf(auth: CommandRuntimeContext['auth']): string | null {
  if (!auth) return null
  return auth.isApiKey ? (typeof auth.userId === 'string' ? auth.userId : null) : auth.sub
}

export type Scope = { tenantId: string; organizationId: string }
export type Resolver = { resolve: <T = unknown>(name: string) => T }

export const resolverOf = (ctx: { container: { resolve: (name: string) => unknown } }): Resolver => ({
  resolve: <T = unknown>(name: string) => ctx.container.resolve(name) as T,
})

/**
 * The company a command works in. It comes from the signed-in user, never from the input. Undo passes the company the
 * change was made in, which must be one the user may still use.
 */
export function scopeOf(ctx: CommandRuntimeContext, organizationId: string | null | undefined = ctx.selectedOrganizationId): Scope {
  const tenantId = ctx.auth?.tenantId
  if (!tenantId || !organizationId) throw new CrudHttpError(400, { error: 'organization_required' })
  const allowed = ctx.organizationScope?.allowedIds
  if (Array.isArray(allowed) && !allowed.includes(organizationId)) throw new CrudHttpError(403, { error: 'forbidden' })
  return { tenantId, organizationId }
}
