import type { EntityManager } from '@mikro-orm/postgresql'
import { SalesInvoice, SalesOrder } from '@open-mercato/core/modules/sales/data/entities'
import type { Resolver } from '../../../lib/commandScope'
import type { Reach } from '../../../lib/http'

/** The company an order or invoice belongs to, when the user may see it. */
export async function companyOfRecord(ctx: Resolver, { tenantId, organizationIds }: Reach, kind: 'order' | 'invoice', id: string): Promise<string | null> {
  const em = ctx.resolve<EntityManager>('em').fork()
  const where = { id, tenantId, deletedAt: null, ...(organizationIds ? { organizationId: { $in: organizationIds } } : {}) }
  const found = kind === 'order'
    ? await em.findOne(SalesOrder, where, { fields: ['id', 'organizationId'] })
    : await em.findOne(SalesInvoice, where, { fields: ['id', 'organizationId'] })
  return found?.organizationId ?? null
}

const DAY = 24 * 60 * 60 * 1000

/** The date on a new document: the day where the user is, or the server's day when that can't be right. */
export function issueDay(today?: string): Date {
  const here = new Date(new Date().toISOString().slice(0, 10))
  const there = today ? new Date(today) : here
  return Math.abs(there.getTime() - here.getTime()) <= DAY ? there : here
}
