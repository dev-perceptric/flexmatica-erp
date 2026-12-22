import type { EntityManager } from '@mikro-orm/postgresql'
import { User } from '@open-mercato/core/modules/auth/data/entities'
import { findWithDecryption } from '@open-mercato/shared/lib/encryption/find'
import type { Resolver } from './commandScope'

/** Names of users by id. A user without a name shows their email address. */
export async function namesOf(ctx: Resolver, tenantId: string, ids: Array<string | null | undefined>): Promise<Map<string, string>> {
  const wanted = [...new Set(ids.filter((id): id is string => Boolean(id)))]
  if (!wanted.length) return new Map()
  const users = await findWithDecryption(ctx.resolve<EntityManager>('em').fork(), User, { id: { $in: wanted }, tenantId }, {}, { tenantId, organizationId: null })
  return new Map(users.map((user) => [user.id, user.name?.trim() || user.email]))
}
