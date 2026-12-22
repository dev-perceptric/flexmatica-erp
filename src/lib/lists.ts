import type { EntityManager } from '@mikro-orm/postgresql'
import type { Resolver } from './commandScope'
import type { Reach } from './http'

export const iso = (value: Date | string | null | undefined): string | null => (value ? new Date(value).toISOString() : null)
export const today = (): string => new Date().toISOString().slice(0, 10)

export type Page<T> = { items: T[]; total: number; page: number; pageSize: number; totalPages: number }

/**
 * Runs a list query limited to the companies the user may see. `sql` needs the columns `tenant_id` and
 * `organization_id`, because the limit is applied here and nowhere else.
 */
export async function readPage<Row>(
  ctx: Resolver,
  reach: Reach,
  query: { from: string; params?: unknown[]; where?: Array<[string, ...unknown[]]>; orderBy: string; page: number; pageSize: number },
): Promise<Page<Row>> {
  const { page, pageSize } = query
  const empty = { items: [], total: 0, page, pageSize, totalPages: 1 }
  if (reach.organizationIds && !reach.organizationIds.length) return empty
  const where: Array<[string, ...unknown[]]> = [
    ['x.tenant_id = ?', reach.tenantId],
    ...(reach.organizationIds ? [[`x.organization_id in (${reach.organizationIds.map(() => '?').join(', ')})`, ...reach.organizationIds] as [string, ...unknown[]]] : []),
    ...(query.where ?? []),
  ]
  const conditions = where.map(([sql]) => sql).join(' and ')
  const params = [...(query.params ?? []), ...where.flatMap(([, ...values]) => values)]
  const em = ctx.resolve<EntityManager>('em').fork()
  const [{ count }] = await em.execute<Array<{ count: string }>>(`select count(*) from (${query.from}) x where ${conditions}`, params)
  const total = Number(count)
  const items = total
    ? await em.execute<Row[]>(`select x.* from (${query.from}) x where ${conditions} order by ${query.orderBy} limit ? offset ?`, [...params, pageSize, (page - 1) * pageSize])
    : []
  return { items, total, page, pageSize, totalPages: Math.max(1, Math.ceil(total / pageSize)) }
}
