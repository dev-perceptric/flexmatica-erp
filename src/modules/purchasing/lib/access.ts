import { CrudHttpError } from '@open-mercato/shared/lib/crud/errors'
import { resolverOf, type Scope } from '../../../lib/commandScope'
import type { Visit } from '../../../lib/http'
import { scopeOfRecord } from './orders'

type Table = Parameters<typeof scopeOfRecord>[2]

/** The company of a record the user may see. Anything else reads as "not found", so nobody learns that it exists. */
export async function scopeOrRefuse({ ctx, reach, translate }: Visit, table: Table, id: string): Promise<Scope> {
  const scope = await scopeOfRecord(resolverOf(ctx), reach, table, id)
  if (!scope) throw new CrudHttpError(404, { error: translate('app.errors.notFound', 'This record no longer exists.') })
  return scope
}
