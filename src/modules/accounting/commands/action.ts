import type { EntityManager } from '@mikro-orm/postgresql'
import type { z } from 'zod'
import { registerCommand, type CommandHandler, type CommandRuntimeContext } from '@open-mercato/shared/lib/commands'
import { CrudHttpError } from '@open-mercato/shared/lib/crud/errors'
import { resolveTranslations } from '@open-mercato/shared/lib/i18n/server'
import { personOf, resolverOf, scopeOf, type Resolver, type Scope } from '../../../lib/commandScope'
import type { Translate } from '../../../lib/http'
import { withOrderLock } from '../../../lib/orderLock'
import { booksLock } from '../lib/post'

export type Work = {
  em: EntityManager
  scope: Scope
  userId: string | null
  ctx: Resolver
  /** For the commands of the ledger itself. */
  command: CommandRuntimeContext
  translate: Translate
  refuse: (key: string, fallback: string, params?: Record<string, string | number>, status?: number) => never
}

type Action<I> = {
  id: string
  label: { key: string; fallback: string }
  resourceKind: string
  schema: z.ZodType<I>
  /** Runs before the books are locked, for work that locks them itself. */
  first?: (input: I, work: Work) => Promise<void>
  run: (input: I, work: Work) => Promise<string>
}

/**
 * A change to the books. Nothing in the books is ever erased, so instead of an undo each of them has its own way back:
 * reversing an entry, unlocking a month, or taking a match apart.
 */
export function defineAction<I>({ id, label, resourceKind, schema, first, run }: Action<I>): void {
  const handler: CommandHandler<I, { id: string }> = {
    id,
    isUndoable: false,
    async execute(raw, ctx) {
      const input = schema.parse(raw)
      const scope = scopeOf(ctx)
      const { translate } = await resolveTranslations()
      const resolver = resolverOf(ctx)
      const work = (): Work => ({
        em: resolver.resolve<EntityManager>('em').fork(),
        scope,
        userId: personOf(ctx.auth),
        ctx: resolver,
        command: ctx,
        translate,
        refuse: (key, fallback, params, status = 422) => {
          throw new CrudHttpError(status, { error: translate(key, fallback, params) })
        },
      })
      await first?.(input, work())
      return { id: await withOrderLock(resolver, booksLock(scope), () => run(input, work())) }
    },
    async buildLog({ result, ctx }) {
      const { translate } = await resolveTranslations()
      return { actionLabel: translate(label.key, label.fallback), resourceKind, resourceId: result.id, ...scopeOf(ctx) }
    },
  }
  registerCommand(handler as CommandHandler)
}
