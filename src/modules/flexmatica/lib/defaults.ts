import type { EntityManager } from '@mikro-orm/postgresql'
import { getModules } from '@open-mercato/shared/lib/modules/registry'
import type { InitSetupContext } from '@open-mercato/shared/modules/setup'
import type { Resolver, Scope } from '../../../lib/commandScope'

/** Order statuses, tax rates, price kinds, units and currencies come from these modules. */
const MODULES = ['currencies', 'catalog', 'customers', 'sales']

const HAS_DEFAULTS = `select exists (select 1 from dictionary_entries e join dictionaries d on d.id = e.dictionary_id
  where d.key = 'sales.order_status' and d.deleted_at is null and d.tenant_id = ? and d.organization_id = ?) as found`

export async function hasDefaults(em: EntityManager, { tenantId, organizationId }: Scope): Promise<boolean> {
  const [row] = await em.execute<Array<{ found: boolean }>>(HAS_DEFAULTS, [tenantId, organizationId])
  return row.found
}

/**
 * Gives a company the lists that every company needs. Open Mercato only does this for the first company, and without
 * them an order can't be confirmed. It does nothing for a company that has them, so a status someone removed stays away.
 */
export async function addDefaults(container: InitSetupContext['container'], { tenantId, organizationId }: Scope): Promise<void> {
  const root = (container as Resolver).resolve<EntityManager>('em')
  await root.fork().transactional(async (turn) => {
    // Two people who open the setup page at the same moment take turns.
    await turn.execute('select pg_advisory_xact_lock(hashtextextended(?, 0))', [`flexmatica:defaults:${organizationId}`])
    if (await hasDefaults(turn, { tenantId, organizationId })) return
    const modules = getModules()
    for (const id of MODULES) {
      await modules.find((entry) => entry.id === id)?.setup?.seedDefaults?.({ em: root.fork(), container, tenantId, organizationId })
    }
  })
}
