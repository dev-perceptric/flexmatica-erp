import type { EntityManager } from '@mikro-orm/postgresql'
import type { ModuleConfigService } from '@open-mercato/core/modules/configs/lib/module-config-service'
import type { Resolver } from '../../../lib/commandScope'
import { isPart, type Part } from './parts'

type Scope = { tenantId: string; organizationId: string }
type Saved = { parts?: unknown[]; setupHidden?: boolean; setupOrderId?: string | null }
/** `setupOrderId` is the sale made on the setup page. */
export type Settings = { parts: Part[]; setupHidden: boolean; setupOrderId: string | null }

// The settings service keeps one value per tenant, so each company gets its own name.
const nameOf = (scope: Scope) => `company:${scope.organizationId}`
const serviceOf = (ctx: Resolver) => ctx.resolve<ModuleConfigService>('moduleConfigService')

export async function readSettings(ctx: Resolver, scope: Scope): Promise<Settings> {
  const saved = await serviceOf(ctx).getValue<Saved>('flexmatica', nameOf(scope), { scope })
  return { parts: (saved?.parts ?? []).filter(isPart), setupHidden: saved?.setupHidden === true, setupOrderId: saved?.setupOrderId ?? null }
}

/** All settings are saved as one value, so changes made at the same moment take turns. Otherwise one would undo the other. */
export async function changeSettings(ctx: Resolver, scope: Scope, change: (settings: Settings) => Settings): Promise<Settings> {
  return ctx.resolve<EntityManager>('em').fork().transactional(async (turn) => {
    await turn.execute('select pg_advisory_xact_lock(hashtextextended(?, 0))', [`flexmatica:${scope.tenantId}:${nameOf(scope)}`])
    const settings = change(await readSettings(ctx, scope))
    const saved = await serviceOf(ctx).setValue('flexmatica', nameOf(scope), settings, scope)
    if (!saved) throw new Error('[internal] the settings of the company were not saved')
    return settings
  })
}

/** The menu is kept for half an hour, so a change needs to clear it. */
export async function forgetMenu(ctx: Resolver, { tenantId }: Scope): Promise<void> {
  const cache = ctx.resolve<{ deleteByTags?: (tags: string[]) => Promise<unknown> } | null>('cache')
  await cache?.deleteByTags?.([`nav:sidebar:tenant:${tenantId}`])
}
