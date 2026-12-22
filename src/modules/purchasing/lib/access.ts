import type { EntityManager } from '@mikro-orm/postgresql'
import { CrudHttpError } from '@open-mercato/shared/lib/crud/errors'
import { resolverOf, type Scope } from '../../../lib/commandScope'
import type { Kit } from '../../../lib/documentCommands'
import type { Visit } from '../../../lib/http'
import { scopeOfRecord } from './orders'

type Table = Parameters<typeof scopeOfRecord>[2]

/** The company of a record the user may see. Anything else reads as "not found", so nobody learns that it exists. */
export async function scopeOrRefuse({ ctx, reach, translate }: Visit, table: Table, id: string): Promise<Scope> {
  const scope = await scopeOfRecord(resolverOf(ctx), reach, table, id)
  if (!scope) throw new CrudHttpError(404, { error: translate('app.errors.notFound', 'This record no longer exists.') })
  return scope
}

/** Lets a route read with the same functions the commands use. */
export function readKit({ ctx, userId, translate }: Visit, scope: Scope): Kit {
  const resolver = resolverOf(ctx)
  return {
    em: resolver.resolve<EntityManager>('em').fork(),
    scope,
    userId,
    ctx: resolver,
    translate,
    refuse: (key, fallback, params, status = 422) => {
      throw new CrudHttpError(status, { error: translate(key, fallback, params) })
    },
    later: () => undefined,
  }
}
