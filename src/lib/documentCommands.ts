import { isDeepStrictEqual } from 'node:util'
import type { EntityManager } from '@mikro-orm/postgresql'
import type { z } from 'zod'
import { registerCommand, type CommandHandler, type CommandRuntimeContext } from '@open-mercato/shared/lib/commands'
import { buildCustomFieldResetMap, loadCustomFieldSnapshot, type CustomFieldSnapshot } from '@open-mercato/shared/lib/commands/customFieldSnapshots'
import { setCustomFieldsIfAny } from '@open-mercato/shared/lib/commands/helpers'
import { extractUndoPayload } from '@open-mercato/shared/lib/commands/undo'
import { CrudHttpError } from '@open-mercato/shared/lib/crud/errors'
import { enforceCommandOptimisticLock } from '@open-mercato/shared/lib/crud/optimistic-lock-command'
import type { DataEngine } from '@open-mercato/shared/lib/data/engine'
import { resolveTranslations } from '@open-mercato/shared/lib/i18n/server'
import { createLogger } from '@open-mercato/shared/lib/logger'
import { personOf, resolverOf, scopeOf, type Resolver, type Scope } from './commandScope'
import type { Translate, Visit } from './http'
import { withOrderLock } from './orderLock'

const logger = createLogger('app-commands')

/** What a command gets to work with. Inside `run` and `restore`, `em` is in the transaction that saves the record. */
export type Kit = {
  em: EntityManager
  scope: Scope
  /** Who gets saved with the record. */
  userId: string | null
  /** What permissions are checked with. It differs from `userId` for an API key. */
  accessId: string | null
  ctx: Resolver
  translate: Translate
  /** Stops the command with a clear answer for the user. */
  refuse: (key: string, fallback: string, params?: Record<string, string | number>, status?: number) => never
  /** Work for after the lock is released. It runs whether or not the command succeeds. */
  later: (work: () => Promise<void>) => void
}

/** Lets a route read with the same functions the commands use. */
export function readKit({ ctx, userId, personId, translate }: Visit, scope: Scope): Kit {
  const resolver = resolverOf(ctx)
  return {
    em: resolver.resolve<EntityManager>('em').fork(),
    scope,
    userId: personId,
    accessId: userId,
    ctx: resolver,
    translate,
    refuse: (key, fallback, params, status = 422) => {
      throw new CrudHttpError(status, { error: translate(key, fallback, params) })
    },
    later: () => undefined,
  }
}

/** Null means the record is not there, so a new record has no `before` and a deleted one has no `after`. */
export type DocumentChange<S> = { id: string; before: S | null; after: S | null }

type Snapshot = { id?: string; updatedAt?: string | null; custom?: CustomFieldSnapshot }
type WithCustomFields = { customFields?: Record<string, unknown> }

type Definition<I, S extends Snapshot> = {
  id: string
  label: { key: string; fallback: string }
  resourceKind: string
  schema: z.ZodType<I>
  /** Commands with the same lock run one at a time within a company. */
  lock: string
  /** The record as it is saved now, as plain data. Undo and history are made from it. */
  load: (kit: Kit, id: string) => Promise<S | null>
  /** The record this input changes. Leave it out when the command makes a new one. */
  idOf?: (input: I) => string
  /** For records that start to exist when they are first saved. */
  mayBeMissing?: boolean
  run: (input: I, kit: Kit, before: S | null) => Promise<string>
  /** Puts the record back to `before`. `now` is how it is saved at this moment. */
  restore: (kit: Kit, id: string, before: S | null, now: S | null) => Promise<void>
  /** Undo puts `target` back. This refuses when the record no longer fits what was saved elsewhere since. */
  checkUndo?: (kit: Kit, target: S | null, now: S | null) => Promise<void>
  /** Runs after the change is saved. When it throws, `restore` puts the record back. */
  afterSave?: (kit: Kit, change: DocumentChange<S>) => Promise<void>
  /** The entity whose custom fields the input can fill in under `customFields`. */
  customFieldsOf?: string
  /** Tells other parts of the app what happened. Also called for an undo, with the change it made. */
  announce?: (change: DocumentChange<S>, scope: Scope) => Promise<void>
}

/** The same record, whenever it was last saved. */
const contentOf = (snapshot: unknown): unknown =>
  JSON.parse(JSON.stringify(snapshot ?? null, (key, value) => (key === 'updatedAt' ? undefined : value)))

export const customFieldsOf = (kit: Kit, entityId: string, recordId: string): Promise<CustomFieldSnapshot> =>
  loadCustomFieldSnapshot(kit.em, { entityId, recordId, ...kit.scope })

/**
 * A command that changes one record with everything in it. It gives each of them the same behavior: one change at a
 * time per company, no overwriting of a newer version, history, and an undo that refuses when someone changed the
 * record since.
 */
export function defineDocumentCommand<I, S extends Snapshot>(definition: Definition<I, S>): void {
  const { load, restore, run, idOf, checkUndo, afterSave, announce, resourceKind } = definition

  /** Runs `work` alone within the company, and then whatever was left for later. */
  async function alone<T>(ctx: CommandRuntimeContext, scope: Scope, work: (kit: () => Kit) => Promise<T>): Promise<T> {
    const { translate } = await resolveTranslations()
    const resolver = resolverOf(ctx)
    const leftForLater: Array<() => Promise<void>> = []
    const kit = (): Kit => ({
      em: resolver.resolve<EntityManager>('em').fork(),
      scope,
      userId: personOf(ctx.auth),
      accessId: ctx.auth?.sub ?? null,
      ctx: resolver,
      translate,
      refuse: (key, fallback, params, status = 422) => {
        throw new CrudHttpError(status, { error: translate(key, fallback, params) })
      },
      later: (task) => { leftForLater.push(task) },
    })
    try {
      return await withOrderLock(resolver, `${definition.lock}:${scope.organizationId}`, () => work(kit))
    } finally {
      for (const task of leftForLater) {
        await task().catch((err) => logger.error('Follow-up work failed', { command: definition.id, err }))
      }
    }
  }

  const save = <T>(kit: Kit, work: (inside: Kit) => Promise<T>): Promise<T> =>
    kit.em.transactional((em) => work({ ...kit, em: em as EntityManager }))

  async function setCustomFields(kit: Kit, recordId: string, values: Record<string, unknown>): Promise<void> {
    if (!definition.customFieldsOf) return
    await setCustomFieldsIfAny({ dataEngine: kit.ctx.resolve<DataEngine>('dataEngine'), entityId: definition.customFieldsOf, recordId, ...kit.scope, values })
  }

  async function tell(change: DocumentChange<S>, scope: Scope): Promise<void> {
    await announce?.(change, scope).catch((err) => logger.error('Event was not sent', { command: definition.id, err }))
  }

  const handler: CommandHandler<I, DocumentChange<S>> = {
    id: definition.id,
    async execute(raw, ctx) {
      const input = definition.schema.parse(raw)
      const scope = scopeOf(ctx)
      const change = await alone(ctx, scope, async (kit) => {
        const target = idOf?.(input)
        const before = target ? await load(kit(), target) : null
        if (target && !before && !definition.mayBeMissing) kit().refuse('app.errors.notFound', 'This record no longer exists.', undefined, 404)
        if (target && before) {
          enforceCommandOptimisticLock({ resourceKind, resourceId: target, current: before.updatedAt ?? null, request: ctx.request ?? null })
        }
        const id = await save(kit(), (inside) => run(input, inside, before))
        try {
          await setCustomFields(kit(), id, (input as WithCustomFields).customFields ?? {})
          const result = { id, before, after: await load(kit(), id) }
          await afterSave?.(kit(), result)
          return result
        } catch (error) {
          const now = await load(kit(), id)
          await save(kit(), (inside) => restore(inside, id, before, now))
          await setCustomFields(kit(), id, buildCustomFieldResetMap(before?.custom, now?.custom))
          throw error
        }
      })
      await tell(change, scope)
      return change
    },
    async buildLog({ result, ctx }) {
      const { translate } = await resolveTranslations()
      return {
        actionLabel: translate(definition.label.key, definition.label.fallback),
        resourceKind,
        resourceId: result.id,
        ...scopeOf(ctx),
        snapshotBefore: result.before,
        snapshotAfter: result.after,
        payload: { undo: { before: result.before, after: result.after } },
      }
    },
    async undo({ logEntry, ctx }) {
      const saved = extractUndoPayload<{ before: S | null; after: S | null }>(logEntry)
      const id = logEntry.resourceId
      if (!saved || !id) return
      const scope = scopeOf(ctx, logEntry.organizationId)
      const change = await alone(ctx, scope, async (kit) => {
        const now = await load(kit(), id)
        if (!isDeepStrictEqual(contentOf(now), contentOf(saved.after))) {
          kit().refuse('app.errors.changedSince', 'This was changed again later, so it can no longer be undone.', undefined, 409)
        }
        const before = saved.before ?? null
        await checkUndo?.(kit(), before, now)
        await save(kit(), (inside) => restore(inside, id, before, now))
        try {
          await setCustomFields(kit(), id, buildCustomFieldResetMap(before?.custom, now?.custom))
          await afterSave?.(kit(), { id, before: now, after: before })
        } catch (error) {
          await save(kit(), (inside) => restore(inside, id, now, before))
          await setCustomFields(kit(), id, buildCustomFieldResetMap(now?.custom, before?.custom))
          throw error
        }
        return { id, before: now, after: before }
      })
      await tell(change, scope)
    },
  }
  registerCommand(handler as CommandHandler)
}
