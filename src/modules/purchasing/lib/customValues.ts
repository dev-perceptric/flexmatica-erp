import type { EntityManager } from '@mikro-orm/postgresql'
import { loadCustomFieldValues } from '@open-mercato/shared/lib/crud/custom-fields'
import type { Resolver } from '../../../lib/commandScope'
import type { CustomValues } from '../types'

/** The custom fields of a page of records, without the prefix the database helpers add. */
export async function valuesByRecord(ctx: Resolver, tenantId: string, entityId: string, rows: Array<{ id: string; organization_id: string }>): Promise<Map<string, CustomValues>> {
  if (!rows.length) return new Map()
  const values = await loadCustomFieldValues({
    em: ctx.resolve<EntityManager>('em').fork(),
    entityId: entityId as never,
    recordIds: rows.map((row) => row.id),
    tenantIdByRecord: Object.fromEntries(rows.map((row) => [row.id, tenantId])),
    organizationIdByRecord: Object.fromEntries(rows.map((row) => [row.id, row.organization_id])),
    tenantFallbacks: [tenantId],
  })
  return new Map(Object.entries(values).map(([id, entries]) => [
    id,
    Object.fromEntries(Object.entries(entries).map(([key, value]) => [key.replace(/^cf[_:]/, ''), value])),
  ]))
}
