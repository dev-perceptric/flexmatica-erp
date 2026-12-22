import type { EntityManager } from '@mikro-orm/postgresql'
import type { Visit } from '../../../lib/http'
import type { Scope } from '../../../lib/commandScope'

/** The page of each customer. A customer is a company or a person, and one that was deleted has no page. */
export async function customerPages({ ctx }: Visit, { tenantId }: Scope, ids: Array<string | null>): Promise<Map<string, string>> {
  const wanted = [...new Set(ids.flatMap((id) => id ?? []))]
  if (!wanted.length) return new Map()
  const rows = await ctx.container.resolve<EntityManager>('em').fork().execute<Array<{ id: string; kind: string }>>(
    `select id, kind from customer_entities where tenant_id = ? and deleted_at is null and id in (${wanted.map(() => '?').join(', ')})`,
    [tenantId, ...wanted],
  )
  return new Map(rows.map(({ id, kind }) => [id, `/backend/customers/${kind === 'person' ? 'people' : 'companies'}-v2/${id}`]))
}
